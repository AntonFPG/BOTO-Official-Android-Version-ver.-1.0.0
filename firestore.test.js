const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");
const crypto = require("node:crypto");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ADMIN_UID = "admin_001";
const ADMIN_EMAIL = "anton.rbx.0922@gmail.com";
const VOTER_A_UID = "voter_alice";
const VOTER_B_UID = "voter_bob";

const [emulatorHost, emulatorPortStr] = (
  process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085"
).split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

function sha256(val) {
  return crypto.createHash("sha256").update(val).digest("hex");
}

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

async function seedElectionFixture({
  electionStatus = "active",
  startsAt = new Date(Date.now() - 60_000),
  endsAt = new Date(Date.now() + 3_600_000),
  keyCode = "BOTO-TEST-1111-2222",
  keyStatus = "unused",
  scannedByUid = null,
} = {}) {
  const keyHash = sha256(keyCode);
  const past = new Date(Date.now() - 120_000);

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("elections").doc("elec_1").set({
      title: "2026 Student Election",
      description: "Official campus poll",
      status: electionStatus,
      startsAt,
      endsAt,
      weightMss: 0.25,
      weightCs: 0.2,
      weightPss: 0.25,
      weightWcs: 0.1,
      weightWri: 0.2,
      createdBy: ADMIN_UID,
      createdAt: past,
      updatedAt: past,
    });
    await db
      .collection("elections")
      .doc("elec_1")
      .collection("teams")
      .doc("team_1")
      .set({
        electionId: "elec_1",
        electionStatus,
        name: "Unity Slate",
        shortCode: "UNI",
        colorHex: "#1E3A8A",
        tagline: "Forward",
        sortOrder: 0,
        createdAt: past,
        updatedAt: past,
      });
    await db
      .collection("elections")
      .doc("elec_1")
      .collection("positions")
      .doc("pos_1")
      .set({
        electionId: "elec_1",
        electionStatus,
        title: "President",
        description: "",
        maxWinners: 1,
        sortOrder: 0,
        createdAt: past,
        updatedAt: past,
      });
    await db
      .collection("elections")
      .doc("elec_1")
      .collection("candidates")
      .doc("cand_1")
      .set({
        electionId: "elec_1",
        electionStatus,
        positionId: "pos_1",
        teamId: "team_1",
        fullName: "Maria Santos",
        platformSummary: "Transparency",
        sortOrder: 0,
        createdAt: past,
        updatedAt: past,
      });
    const keyPayload = {
      electionId: "elec_1",
      keyPrefix: "BOTO-TEST",
      labelOrGroup: "STEM",
      status: keyStatus,
      createdAt: past,
      updatedAt: past,
    };
    if (scannedByUid) {
      keyPayload.scannedByUid = scannedByUid;
      keyPayload.scannedAt = past;
    }
    await db.collection("voter_keys").doc(keyHash).set(keyPayload);
  });

  return { keyHash, endsAt, past };
}

test("Unauthenticated client is denied across all collections", async () => {
  await seedElectionFixture();
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  await assertFails(unauthDb.collection("elections").doc("elec_1").get());
  await assertFails(unauthDb.collection("elections").get());
  await assertFails(unauthDb.collection("ballot_submissions").get());
  await assertFails(unauthDb.collection("audit_logs").get());
});

test("Bootstrapped verified admin can create elections, teams, positions, candidates, and voter keys; unverified email spoof is rejected", async () => {
  const verifiedAdminDb = testEnv
    .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
    .firestore();
  const spoofAdminDb = testEnv
    .authenticatedContext("spoof_uid", { email: ADMIN_EMAIL, email_verified: false })
    .firestore();

  const now = new Date(Date.now() - 1000);
  const ends = new Date(Date.now() + 86_400_000);

  const electionPayload = {
    title: "Council 2026",
    description: "",
    status: "draft",
    startsAt: now,
    endsAt: ends,
    weightMss: 0.25,
    weightCs: 0.2,
    weightPss: 0.25,
    weightWcs: 0.1,
    weightWri: 0.2,
    createdBy: "spoof_uid",
    createdAt: now,
    updatedAt: now,
  };

  await assertFails(
    spoofAdminDb.collection("elections").doc("elec_spoof").set(electionPayload)
  );

  await assertSucceeds(
    verifiedAdminDb
      .collection("elections")
      .doc("elec_admin")
      .set({ ...electionPayload, createdBy: ADMIN_UID })
  );

  // Ghost / shadow field rejection
  await assertFails(
    verifiedAdminDb
      .collection("elections")
      .doc("elec_shadow")
      .set({ ...electionPayload, createdBy: ADMIN_UID, isVerified: true })
  );

  const keyHash = sha256("BOTO-ABCD-1234-5678");
  await assertSucceeds(
    verifiedAdminDb.collection("voter_keys").doc(keyHash).set({
      electionId: "elec_admin",
      keyPrefix: "BOTO-ABCD",
      labelOrGroup: "General",
      status: "unused",
      createdAt: now,
      updatedAt: now,
    })
  );
});

test("Voter cannot list all voter_keys, but can get exact keyHash and query own scannedByUid", async () => {
  const { keyHash } = await seedElectionFixture();
  const voterDb = testEnv.authenticatedContext(VOTER_A_UID).firestore();

  // Direct single-doc get with 256-bit keyHash succeeds
  await assertSucceeds(voterDb.collection("voter_keys").doc(keyHash).get());

  // Unfiltered list must fail
  await assertFails(voterDb.collection("voter_keys").get());

  // Scoped query matching Kotlin findClaimedSession succeeds
  await assertSucceeds(
    voterDb.collection("voter_keys").where("scannedByUid", "==", VOTER_A_UID).limit(1).get()
  );

  // Reading another user's scannedByUid query must fail
  await assertFails(
    voterDb.collection("voter_keys").where("scannedByUid", "==", VOTER_B_UID).get()
  );
});

test("Voter can read active ballot subcollections with Kotlin filters, but draft subcollections are hidden", async () => {
  await seedElectionFixture({ electionStatus: "active" });
  const voterDb = testEnv.authenticatedContext(VOTER_A_UID).firestore();

  await assertSucceeds(
    voterDb
      .collection("elections")
      .doc("elec_1")
      .collection("positions")
      .where("electionId", "==", "elec_1")
      .where("electionStatus", "in", ["active", "closed"])
      .get()
  );

  // Unfiltered subcollection query must fail
  await assertFails(
    voterDb.collection("elections").doc("elec_1").collection("positions").get()
  );

  // Draft election: single-doc get succeeds for status check, but list & subcollections are denied
  await seedElectionFixture({ electionStatus: "draft" });
  await assertSucceeds(voterDb.collection("elections").doc("elec_1").get());
  await assertFails(
    voterDb.collection("elections").where("status", "==", "draft").get()
  );
  await assertFails(
    voterDb
      .collection("elections")
      .doc("elec_1")
      .collection("positions")
      .doc("pos_1")
      .get()
  );
  await assertFails(
    voterDb
      .collection("elections")
      .doc("elec_1")
      .collection("positions")
      .where("electionId", "==", "elec_1")
      .where("electionStatus", "==", "draft")
      .get()
  );
});

test("Voter completes atomic 5-write castRankedBallot batch and server blocks duplicate votes, same-device account switch, and cross-device reuse", async () => {
  const { keyHash, endsAt } = await seedElectionFixture();
  const keyHash2 = sha256("BOTO-TEST-3333-4444");
  const past = new Date(Date.now() - 120_000);
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().collection("voter_keys").doc(keyHash2).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-TEST",
      labelOrGroup: "STEM",
      status: "unused",
      createdAt: past,
      updatedAt: past,
    });
  });

  const voterADb = testEnv.authenticatedContext(VOTER_A_UID).firestore();
  const voterBDb = testEnv.authenticatedContext(VOTER_B_UID).firestore();
  const now = new Date(Date.now() - 1000);
  const deviceAHash = sha256("boto-device-v1:device_a_android_id");
  const deviceBHash = sha256("boto-device-v1:device_b_android_id");

  // Step 0: checking own non-existent vote_claim before voting must succeed cleanly (exists == false)
  // while checking another user's vote_claim doc must fail
  await assertSucceeds(voterADb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`).get());
  await assertFails(voterADb.collection("vote_claims").doc(`elec_1_${VOTER_B_UID}`).get());

  // Step 1: scan claim (unused -> scanned) on Device A
  await assertSucceeds(
    voterADb.collection("voter_keys").doc(keyHash).update({
      status: "scanned",
      scannedByUid: VOTER_A_UID,
      scannedAt: now,
      deviceHash: deviceAHash,
      updatedAt: now,
    })
  );

  // Step 2: Atomic 5-write vote batch mirroring FirebaseVoterRepository.castRankedBallot
  const batch = voterADb.batch();
  const docId = `elec_1_${VOTER_A_UID}`;
  const lockId = `elec_1_${deviceAHash}`;
  batch.set(voterADb.collection("vote_claims").doc(docId), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  batch.set(voterADb.collection("device_locks").doc(lockId), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  batch.set(voterADb.collection("ballot_submissions").doc(docId), {
    electionId: "elec_1",
    unlocksAt: endsAt,
    entries: [{ positionId: "pos_1", abstain: false, rankedCandidateIds: ["cand_1"] }],
    submittedAt: now,
  });
  batch.update(voterADb.collection("voter_keys").doc(keyHash), {
    status: "voted",
    scannedByUid: VOTER_A_UID,
    votedAt: now,
    receiptCode: "RCPT-TEST1234",
    deviceHash: deviceAHash,
    updatedAt: now,
  });
  batch.set(voterADb.collection("audit_logs").doc("log_test_1"), {
    electionId: "elec_1",
    actorType: "voter",
    actorUid: VOTER_A_UID,
    eventType: "BALLOT_CAST",
    details: { receiptCode: "RCPT-TEST1234", deviceHashPrefix: deviceAHash.slice(0, 12) },
    createdAt: now,
  });
  await assertSucceeds(batch.commit());

  // Standalone ballot creation without vote_claim + device_lock must fail
  await assertFails(
    voterBDb.collection("ballot_submissions").doc(`elec_1_${VOTER_B_UID}`).set({
      electionId: "elec_1",
      unlocksAt: endsAt,
      entries: [{ positionId: "pos_1", abstain: true, rankedCandidateIds: [] }],
      submittedAt: now,
    })
  );

  // Voter B on the SAME device (Device A) must be blocked from even scanning a fresh unused key
  await assertFails(
    voterBDb.collection("voter_keys").doc(keyHash2).update({
      status: "scanned",
      scannedByUid: VOTER_B_UID,
      scannedAt: now,
      deviceHash: deviceAHash,
      updatedAt: now,
    })
  );

  // Voter B on the SAME device (Device A) must be blocked from casting a ballot in an atomic batch
  const sameDeviceBatch = voterBDb.batch();
  const docIdB = `elec_1_${VOTER_B_UID}`;
  sameDeviceBatch.set(voterBDb.collection("vote_claims").doc(docIdB), {
    electionId: "elec_1",
    uid: VOTER_B_UID,
    keyHash: keyHash2,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  sameDeviceBatch.set(voterBDb.collection("device_locks").doc(lockId), {
    electionId: "elec_1",
    uid: VOTER_B_UID,
    keyHash: keyHash2,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  sameDeviceBatch.set(voterBDb.collection("ballot_submissions").doc(docIdB), {
    electionId: "elec_1",
    unlocksAt: endsAt,
    entries: [{ positionId: "pos_1", abstain: true, rankedCandidateIds: [] }],
    submittedAt: now,
  });
  sameDeviceBatch.update(voterBDb.collection("voter_keys").doc(keyHash2), {
    status: "voted",
    scannedByUid: VOTER_B_UID,
    votedAt: now,
    receiptCode: "RCPT-FAIL0001",
    deviceHash: deviceAHash,
    updatedAt: now,
  });
  await assertFails(sameDeviceBatch.commit());

  // Voter A on a DIFFERENT device (Device B) must be blocked from scanning another key or voting again
  await assertFails(
    voterADb.collection("voter_keys").doc(keyHash2).update({
      status: "scanned",
      scannedByUid: VOTER_A_UID,
      scannedAt: now,
      deviceHash: deviceBHash,
      updatedAt: now,
    })
  );
  const dupBatch = voterADb.batch();
  dupBatch.set(voterADb.collection("vote_claims").doc(docId), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash: keyHash2,
    deviceHash: deviceBHash,
    createdAt: now,
  });
  dupBatch.set(voterADb.collection("device_locks").doc(`elec_1_${deviceBHash}`), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash: keyHash2,
    deviceHash: deviceBHash,
    createdAt: now,
  });
  dupBatch.set(voterADb.collection("ballot_submissions").doc(docId), {
    electionId: "elec_1",
    unlocksAt: endsAt,
    entries: [{ positionId: "pos_1", abstain: true, rankedCandidateIds: [] }],
    submittedAt: now,
  });
  dupBatch.update(voterADb.collection("voter_keys").doc(keyHash2), {
    status: "voted",
    scannedByUid: VOTER_A_UID,
    votedAt: now,
    receiptCode: "RCPT-FAIL0002",
    deviceHash: deviceBHash,
    updatedAt: now,
  });
  await assertFails(dupBatch.commit());

  // Device lock doc cannot be modified or deleted by voter or admin
  await assertFails(voterADb.collection("device_locks").doc(lockId).delete());
  await assertFails(voterBDb.collection("device_locks").doc(lockId).update({ uid: VOTER_B_UID }));
  // Unfiltered device_locks list must fail for non-admin
  await assertFails(voterBDb.collection("device_locks").get());
  // Scoped device_locks get by exact lockId succeeds
  await assertSucceeds(voterBDb.collection("device_locks").doc(lockId).get());
});

test("Ballot submissions are strictly unreadable before unlocksAt and readable via filtered query after unlocksAt", async () => {
  const futureEnds = new Date(Date.now() + 3_600_000);
  const pastUnlock = new Date(Date.now() - 5_000);
  const pastSubmit = new Date(Date.now() - 10_000);

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("ballot_submissions").doc("elec_locked_u1").set({
      electionId: "elec_locked",
      unlocksAt: futureEnds,
      entries: [{ positionId: "pos_1", abstain: false, rankedCandidateIds: ["cand_1"] }],
      submittedAt: pastSubmit,
    });
    await db.collection("ballot_submissions").doc("elec_open_u1").set({
      electionId: "elec_open",
      unlocksAt: pastUnlock,
      entries: [{ positionId: "pos_1", abstain: false, rankedCandidateIds: ["cand_1"] }],
      submittedAt: pastSubmit,
    });
  });

  const voterDb = testEnv.authenticatedContext(VOTER_A_UID).firestore();

  // Unfiltered or future-bounded query on locked election ballots must be rejected
  await assertFails(
    voterDb
      .collection("ballot_submissions")
      .where("electionId", "==", "elec_locked")
      .get()
  );
  await assertFails(
    voterDb
      .collection("ballot_submissions")
      .where("electionId", "==", "elec_locked")
      .where("unlocksAt", "<=", new Date(Date.now() + 7_200_000))
      .get()
  );
  await assertFails(voterDb.collection("ballot_submissions").doc("elec_locked_u1").get());

  // Unlocked election ballots readable with Kotlin-mirrored unlocksAt filter
  await assertSucceeds(
    voterDb
      .collection("ballot_submissions")
      .where("electionId", "==", "elec_open")
      .where("unlocksAt", "<=", new Date(Date.now() - 2000))
      .get()
  );
});

test("Device lock reset & rebind invariants: non-admin rejected, admin batch reset works, voted voter cannot vote twice after reset, voter batch rebind works once, old device blocked", async () => {
  const { keyHash, endsAt, past } = await seedElectionFixture({
    keyStatus: "voted",
    scannedByUid: VOTER_A_UID,
  });
  const keyHashUnused = sha256("BOTO-TEST-5555-6666");
  const keyHash2 = sha256("BOTO-TEST-7777-8888");
  const deviceAHash = sha256("boto-device-v1:device_a_android_id");
  const deviceBHash = sha256("boto-device-v1:device_b_android_id");
  const now = new Date(Date.now() - 1000);

  // Seed a voted voter with an active device lock on Device A, plus unused keys
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("voter_keys").doc(keyHash).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-TEST",
      labelOrGroup: "STEM",
      status: "voted",
      scannedByUid: VOTER_A_UID,
      votedAt: past,
      receiptCode: "RCPT-RESET01",
      deviceHash: deviceAHash,
      createdAt: past,
      updatedAt: past,
    });
    await db.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`).set({
      electionId: "elec_1",
      uid: VOTER_A_UID,
      keyHash,
      deviceHash: deviceAHash,
      createdAt: past,
    });
    await db.collection("device_locks").doc(`elec_1_${deviceAHash}`).set({
      electionId: "elec_1",
      uid: VOTER_A_UID,
      keyHash,
      deviceHash: deviceAHash,
      createdAt: past,
    });
    await db.collection("ballot_submissions").doc(`elec_1_${VOTER_A_UID}`).set({
      electionId: "elec_1",
      unlocksAt: endsAt,
      entries: [{ positionId: "pos_1", abstain: false, rankedCandidateIds: ["cand_1"] }],
      submittedAt: past,
    });
    await db.collection("voter_keys").doc(keyHashUnused).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-UNUS",
      labelOrGroup: "STEM",
      status: "unused",
      createdAt: past,
      updatedAt: past,
    });
    await db.collection("voter_keys").doc(keyHash2).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-SECD",
      labelOrGroup: "STEM",
      status: "unused",
      createdAt: past,
      updatedAt: past,
    });
  });

  const adminDb = testEnv
    .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
    .firestore();
  const voterADb = testEnv.authenticatedContext(VOTER_A_UID).firestore();
  const voterBDb = testEnv.authenticatedContext(VOTER_B_UID).firestore();

  // 1. Non-admin cannot delete device_locks, list election device_locks, or reset a voter
  await assertFails(voterBDb.collection("device_locks").where("electionId", "==", "elec_1").get());
  await assertSucceeds(adminDb.collection("device_locks").where("electionId", "==", "elec_1").get());
  await assertFails(voterADb.collection("device_locks").doc(`elec_1_${deviceAHash}`).delete());
  // Admin can delete device lock directly to support cleanup and fresh starts
  await assertSucceeds(adminDb.collection("device_locks").doc(`elec_1_${deviceAHash}`).delete());

  // Admin cannot reset a non-voted key
  await assertFails(
    adminDb.collection("voter_keys").doc(keyHashUnused).update({
      deviceHash: null,
      resetPending: true,
      bindingResetAt: now,
      bindingResetBy: ADMIN_UID,
      updatedAt: now,
    })
  );

  // 2. Admin performs atomic 4-write Spark reset batch
  const adminResetBatch = adminDb.batch();
  adminResetBatch.delete(adminDb.collection("device_locks").doc(`elec_1_${deviceAHash}`));
  adminResetBatch.update(adminDb.collection("voter_keys").doc(keyHash), {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: now,
    bindingResetBy: ADMIN_UID,
    updatedAt: now,
  });
  adminResetBatch.update(adminDb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`), {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: now,
    bindingResetBy: ADMIN_UID,
  });
  adminResetBatch.set(adminDb.collection("audit_logs").doc("log_reset_1"), {
    electionId: "elec_1",
    actorType: "admin",
    actorUid: ADMIN_UID,
    eventType: "device_binding_reset",
    details: {
      voterUid: VOTER_A_UID,
      oldDeviceHashPrefix: deviceAHash.slice(0, 8),
      reason: "Phone lost during election day",
    },
    createdAt: now,
  });
  await assertSucceeds(adminResetBatch.commit());

  // 3. While resetPending == true, voted voter STILL cannot scan another unused key or vote again
  await assertFails(
    voterADb.collection("voter_keys").doc(keyHash2).update({
      status: "scanned",
      scannedByUid: VOTER_A_UID,
      scannedAt: now,
      deviceHash: deviceBHash,
      updatedAt: now,
    })
  );
  const dupVoteBatch = voterADb.batch();
  dupVoteBatch.set(voterADb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash: keyHash2,
    deviceHash: deviceBHash,
    createdAt: now,
  });
  dupVoteBatch.set(voterADb.collection("device_locks").doc(`elec_1_${deviceBHash}`), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash: keyHash2,
    deviceHash: deviceBHash,
    createdAt: now,
  });
  dupVoteBatch.set(voterADb.collection("ballot_submissions").doc(`elec_1_${VOTER_A_UID}`), {
    electionId: "elec_1",
    unlocksAt: endsAt,
    entries: [{ positionId: "pos_1", abstain: true, rankedCandidateIds: [] }],
    submittedAt: now,
  });
  dupVoteBatch.update(voterADb.collection("voter_keys").doc(keyHash2), {
    status: "voted",
    scannedByUid: VOTER_A_UID,
    votedAt: now,
    receiptCode: "RCPT-DUP99",
    deviceHash: deviceBHash,
    updatedAt: now,
  });
  await assertFails(dupVoteBatch.commit());

  // 4. Voter A atomically binds replacement Device B via Spark rules
  const rebindBatch = voterADb.batch();
  rebindBatch.set(voterADb.collection("device_locks").doc(`elec_1_${deviceBHash}`), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash,
    deviceHash: deviceBHash,
    createdAt: now,
  });
  rebindBatch.update(voterADb.collection("voter_keys").doc(keyHash), {
    deviceHash: deviceBHash,
    resetPending: false,
    updatedAt: now,
  });
  rebindBatch.update(voterADb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`), {
    deviceHash: deviceBHash,
    resetPending: false,
  });
  rebindBatch.set(voterADb.collection("audit_logs").doc("log_rebind_1"), {
    electionId: "elec_1",
    actorType: "voter",
    actorUid: VOTER_A_UID,
    eventType: "device_rebound_after_reset",
    details: { newDeviceHashPrefix: deviceBHash.slice(0, 8) },
    createdAt: now,
  });
  await assertSucceeds(rebindBatch.commit());

  // 5. Voter B on Device B is now blocked; Voter A on old Device A is rejected from new key/claim
  await assertFails(
    voterBDb.collection("voter_keys").doc(keyHashUnused).update({
      status: "scanned",
      scannedByUid: VOTER_B_UID,
      scannedAt: now,
      deviceHash: deviceBHash,
      updatedAt: now,
    })
  );
  await assertFails(
    voterADb.collection("voter_keys").doc(keyHashUnused).update({
      status: "scanned",
      scannedByUid: VOTER_A_UID,
      scannedAt: now,
      deviceHash: deviceAHash,
      updatedAt: now,
    })
  );
});

test("Closed election device lock reset: admin can remove lock (including self-voted admin) on closed election, non-admin cannot", async () => {
  const past = new Date(Date.now() - 120_000);
  const closedEnds = new Date(Date.now() - 30_000);
  const now = new Date(Date.now() - 1000);
  const { keyHash } = await seedElectionFixture({
    electionStatus: "closed",
    startsAt: past,
    endsAt: closedEnds,
    keyStatus: "voted",
    scannedByUid: ADMIN_UID,
  });

  const deviceAdminHash = sha256("boto-device-v1:admin_self_device");
  const deviceVoterHash = sha256("boto-device-v1:voter_closed_device");
  const voterKeyHash = sha256("BOTO-CLSD-1111-2222");

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    // Admin self-voted record without resetPending field (reproduces missing-field eval bug)
    await db.collection("voter_keys").doc(keyHash).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-TEST",
      labelOrGroup: "STEM",
      status: "voted",
      scannedByUid: ADMIN_UID,
      votedAt: past,
      receiptCode: "RCPT-ADM001",
      deviceHash: deviceAdminHash,
      createdAt: past,
      updatedAt: past,
    });
    await db.collection("vote_claims").doc(`elec_1_${ADMIN_UID}`).set({
      electionId: "elec_1",
      uid: ADMIN_UID,
      keyHash,
      deviceHash: deviceAdminHash,
      createdAt: past,
    });
    await db.collection("device_locks").doc(`elec_1_${deviceAdminHash}`).set({
      electionId: "elec_1",
      uid: ADMIN_UID,
      keyHash,
      deviceHash: deviceAdminHash,
      createdAt: past,
    });

    // Regular voter on the same closed election
    await db.collection("voter_keys").doc(voterKeyHash).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-CLSD",
      labelOrGroup: "STEM",
      status: "voted",
      scannedByUid: VOTER_A_UID,
      votedAt: past,
      receiptCode: "RCPT-VTR001",
      deviceHash: deviceVoterHash,
      createdAt: past,
      updatedAt: past,
    });
    await db.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`).set({
      electionId: "elec_1",
      uid: VOTER_A_UID,
      keyHash: voterKeyHash,
      deviceHash: deviceVoterHash,
      createdAt: past,
    });
    await db.collection("device_locks").doc(`elec_1_${deviceVoterHash}`).set({
      electionId: "elec_1",
      uid: VOTER_A_UID,
      keyHash: voterKeyHash,
      deviceHash: deviceVoterHash,
      createdAt: past,
    });
  });

  const adminDb = testEnv
    .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
    .firestore();
  const voterADb = testEnv.authenticatedContext(VOTER_A_UID).firestore();

  // Non-admin cannot reset or delete a lock on a closed election
  const nonAdminBatch = voterADb.batch();
  nonAdminBatch.delete(voterADb.collection("device_locks").doc(`elec_1_${deviceVoterHash}`));
  nonAdminBatch.update(voterADb.collection("voter_keys").doc(voterKeyHash), {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: now,
    bindingResetBy: VOTER_A_UID,
    updatedAt: now,
  });
  nonAdminBatch.update(voterADb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`), {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: now,
    bindingResetBy: VOTER_A_UID,
  });
  await assertFails(nonAdminBatch.commit());

  // Admin can reset a regular voter's lock on a closed election
  const adminResetVoterBatch = adminDb.batch();
  adminResetVoterBatch.delete(adminDb.collection("device_locks").doc(`elec_1_${deviceVoterHash}`));
  adminResetVoterBatch.update(adminDb.collection("voter_keys").doc(voterKeyHash), {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: now,
    bindingResetBy: ADMIN_UID,
    updatedAt: now,
  });
  adminResetVoterBatch.update(adminDb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`), {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: now,
    bindingResetBy: ADMIN_UID,
  });
  adminResetVoterBatch.set(adminDb.collection("audit_logs").doc("log_closed_reset_1"), {
    electionId: "elec_1",
    actorType: "admin",
    actorUid: ADMIN_UID,
    eventType: "device_binding_reset",
    details: { voterUid: VOTER_A_UID, reason: "Post-close receipt check on new device" },
    createdAt: now,
  });
  await assertSucceeds(adminResetVoterBatch.commit());

  // Admin can also reset their own test voter lock on a closed election
  const adminSelfResetBatch = adminDb.batch();
  adminSelfResetBatch.delete(adminDb.collection("device_locks").doc(`elec_1_${deviceAdminHash}`));
  adminSelfResetBatch.update(adminDb.collection("voter_keys").doc(keyHash), {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: now,
    bindingResetBy: ADMIN_UID,
    updatedAt: now,
  });
  adminSelfResetBatch.update(adminDb.collection("vote_claims").doc(`elec_1_${ADMIN_UID}`), {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: now,
    bindingResetBy: ADMIN_UID,
  });
  adminSelfResetBatch.set(adminDb.collection("audit_logs").doc("log_closed_reset_2"), {
    electionId: "elec_1",
    actorType: "admin",
    actorUid: ADMIN_UID,
    eventType: "device_binding_reset",
    details: { voterUid: ADMIN_UID, reason: "Admin clearing test device binding after close" },
    createdAt: now,
  });
  await assertSucceeds(adminSelfResetBatch.commit());
});

test("Election soft-delete and resultsWindowMinutes rules: active election blocked, closed election soft-deleted once, non-admin rejected", async () => {
  const now = new Date(Date.now() - 1000);
  await seedElectionFixture({ electionStatus: "active" });

  const adminDb = testEnv
    .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
    .firestore();
  const voterDb = testEnv.authenticatedContext(VOTER_A_UID).firestore();

  // Admin can update resultsWindowMinutes; non-admin cannot
  await assertFails(
    voterDb.collection("elections").doc("elec_1").update({
      resultsWindowMinutes: 120,
      updatedAt: now,
    })
  );
  await assertSucceeds(
    adminDb.collection("elections").doc("elec_1").update({
      resultsWindowMinutes: 120,
      updatedAt: now,
    })
  );

  // Active election cannot be soft-deleted while still open
  await assertFails(
    adminDb.collection("elections").doc("elec_1").update({
      status: "archived",
      deletedAt: now,
      deletedBy: ADMIN_UID,
      deleteReason: "Attempting delete while still active",
      updatedAt: now,
    })
  );

  // Close election first
  await assertSucceeds(
    adminDb.collection("elections").doc("elec_1").update({
      status: "closed",
      endsAt: now,
      updatedAt: now,
    })
  );

  // Short reason (<10 chars) rejected
  await assertFails(
    adminDb.collection("elections").doc("elec_1").update({
      status: "archived",
      deletedAt: now,
      deletedBy: ADMIN_UID,
      deleteReason: "too short",
      updatedAt: now,
    })
  );

  // Non-admin cannot soft-delete closed election
  await assertFails(
    voterDb.collection("elections").doc("elec_1").update({
      status: "archived",
      deletedAt: now,
      deletedBy: VOTER_A_UID,
      deleteReason: "Unauthorized deletion attempt",
      updatedAt: now,
    })
  );

  // Admin can soft-delete closed election
  await assertSucceeds(
    adminDb.collection("elections").doc("elec_1").update({
      status: "archived",
      deletedAt: now,
      deletedBy: ADMIN_UID,
      deleteReason: "Completed staging test election cleanup",
      updatedAt: now,
    })
  );

  // Once soft-deleted, election cannot be modified or un-deleted
  await assertFails(
    adminDb.collection("elections").doc("elec_1").update({
      deletedAt: null,
      status: "closed",
      updatedAt: now,
    })
  );
});


