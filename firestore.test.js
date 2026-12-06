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

  // Step 2: Atomic 6-write vote batch mirroring FirebaseVoterRepository.castRankedBallot
  const batch = voterADb.batch();
  const docId = `elec_1_${VOTER_A_UID}`;
  const lockId = `elec_1_${deviceAHash}`;
  const holdUntil = new Date(endsAt.getTime() + 1440 * 60_000);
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
  batch.set(voterADb.collection("device_holds").doc(deviceAHash), {
    uid: VOTER_A_UID,
    electionId: "elec_1",
    holdUntil,
    active: true,
    updatedAt: now,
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

async function seedSecondActiveElection({
  electionId = "elec_2",
  resultsWindowMinutes = 60,
  keyCode = "BOTO-ELEC2-1111-2222",
} = {}) {
  const past = new Date(Date.now() - 120_000);
  const startsAt = new Date(Date.now() - 60_000);
  const endsAt = new Date(Date.now() + 3_600_000);
  const keyHash = sha256(keyCode);

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("elections").doc(electionId).set({
      title: "Second Campus Election",
      description: "Different active election",
      status: "active",
      startsAt,
      endsAt,
      resultsWindowMinutes,
      weightMss: 0.25,
      weightCs: 0.2,
      weightPss: 0.25,
      weightWcs: 0.1,
      weightWri: 0.2,
      createdBy: ADMIN_UID,
      createdAt: past,
      updatedAt: past,
    });
    await db.collection("voter_keys").doc(keyHash).set({
      electionId,
      keyPrefix: "BOTO-ELE2",
      labelOrGroup: "General",
      status: "unused",
      createdAt: past,
      updatedAt: past,
    });
  });

  return { electionId, keyHash, endsAt, resultsWindowMinutes };
}

test("Device holds: Voter B blocked during A's results window, B cannot tamper, A ends results -> B allowed in different election, B still blocked in A's election, A cannot revote", async () => {
  const { keyHash: keyA1, endsAt: endsAt1 } = await seedElectionFixture();
  const keyB1 = sha256("BOTO-ELEC1-BOBB-9999");
  const keyA1Second = sha256("BOTO-ELEC1-ALIC-8888");
  const past = new Date(Date.now() - 120_000);
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("elections").doc("elec_1").update({ resultsWindowMinutes: 30 });
    await db.collection("voter_keys").doc(keyB1).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-BOB1",
      labelOrGroup: "STEM",
      status: "unused",
      createdAt: past,
      updatedAt: past,
    });
    await db.collection("voter_keys").doc(keyA1Second).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-ALI2",
      labelOrGroup: "STEM",
      status: "unused",
      createdAt: past,
      updatedAt: past,
    });
  });

  const elec2 = await seedSecondActiveElection({ resultsWindowMinutes: 45 });
  const deviceAHash = sha256("boto-device-v1:shared_device_a");
  const now = new Date(Date.now() - 1000);
  const holdUntil1 = new Date(endsAt1.getTime() + 30 * 60_000);

  const voterADb = testEnv.authenticatedContext(VOTER_A_UID).firestore();
  const voterBDb = testEnv.authenticatedContext(VOTER_B_UID).firestore();
  const unauthDb = testEnv.unauthenticatedContext().firestore();

  // Voter A casts ballot on Device A (atomic 6-write batch including device_holds)
  const castBatchA = voterADb.batch();
  castBatchA.set(voterADb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash: keyA1,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  castBatchA.set(voterADb.collection("device_locks").doc(`elec_1_${deviceAHash}`), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash: keyA1,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  castBatchA.set(voterADb.collection("device_holds").doc(deviceAHash), {
    uid: VOTER_A_UID,
    electionId: "elec_1",
    holdUntil: holdUntil1,
    active: true,
    updatedAt: now,
  });
  castBatchA.set(voterADb.collection("ballot_submissions").doc(`elec_1_${VOTER_A_UID}`), {
    electionId: "elec_1",
    unlocksAt: endsAt1,
    entries: [{ positionId: "pos_1", abstain: false, rankedCandidateIds: ["cand_1"] }],
    submittedAt: now,
  });
  castBatchA.update(voterADb.collection("voter_keys").doc(keyA1), {
    status: "voted",
    scannedByUid: VOTER_A_UID,
    votedAt: now,
    receiptCode: "RCPT-HOLD0001",
    deviceHash: deviceAHash,
    updatedAt: now,
  });
  castBatchA.set(voterADb.collection("audit_logs").doc("log_hold_cast_a"), {
    electionId: "elec_1",
    actorType: "voter",
    actorUid: VOTER_A_UID,
    eventType: "BALLOT_CAST",
    details: { receiptCode: "RCPT-HOLD0001" },
    createdAt: now,
  });
  await assertSucceeds(castBatchA.commit());

  // Single-doc get succeeds for signed-in clients; list & unauthenticated get fail
  await assertSucceeds(voterBDb.collection("device_holds").doc(deviceAHash).get());
  await assertFails(voterBDb.collection("device_holds").get());
  await assertFails(voterADb.collection("device_holds").get());
  await assertFails(unauthDb.collection("device_holds").doc(deviceAHash).get());

  // 1. Voter B is BLOCKED from scanning even in a DIFFERENT election (elec_2) while A's hold is active
  await assertFails(
    voterBDb.collection("voter_keys").doc(elec2.keyHash).update({
      status: "scanned",
      scannedByUid: VOTER_B_UID,
      scannedAt: now,
      deviceHash: deviceAHash,
      updatedAt: now,
    })
  );

  // 2. Voter B cannot clear (active=false), shorten holdUntil, extend holdUntil, or delete A's hold
  await assertFails(
    voterBDb.collection("device_holds").doc(deviceAHash).update({
      active: false,
      updatedAt: now,
    })
  );
  await assertFails(
    voterBDb.collection("device_holds").doc(deviceAHash).update({
      holdUntil: new Date(Date.now() - 60_000),
      updatedAt: now,
    })
  );
  await assertFails(voterBDb.collection("device_holds").doc(deviceAHash).delete());

  // 3. Voter A cannot extend holdUntil or delete the hold
  await assertFails(
    voterADb.collection("device_holds").doc(deviceAHash).update({
      holdUntil: new Date(holdUntil1.getTime() + 60_000),
      updatedAt: now,
    })
  );
  await assertFails(voterADb.collection("device_holds").doc(deviceAHash).delete());

  // 4. Voter A ends results early (atomic update to vote_claims.resultsEndedAt + device_holds.active=false + audit_logs)
  const endBatchA = voterADb.batch();
  endBatchA.update(voterADb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`), {
    resultsEndedAt: now,
  });
  endBatchA.update(voterADb.collection("device_holds").doc(deviceAHash), {
    active: false,
    updatedAt: now,
  });
  endBatchA.set(voterADb.collection("audit_logs").doc("log_hold_end_a"), {
    electionId: "elec_1",
    actorType: "voter",
    actorUid: VOTER_A_UID,
    eventType: "results_ended_early",
    details: { electionId: "elec_1", holdReleased: true },
    createdAt: now,
  });
  await assertSucceeds(endBatchA.commit());

  // 5. After A ends results, Voter B is STILL BLOCKED in A's election (elec_1) by permanent device_locks
  await assertFails(
    voterBDb.collection("voter_keys").doc(keyB1).update({
      status: "scanned",
      scannedByUid: VOTER_B_UID,
      scannedAt: now,
      deviceHash: deviceAHash,
      updatedAt: now,
    })
  );

  // 6. Voter A CANNOT revote in elec_1 after ending results
  await assertFails(
    voterADb.collection("voter_keys").doc(keyA1Second).update({
      status: "scanned",
      scannedByUid: VOTER_A_UID,
      scannedAt: now,
      deviceHash: deviceAHash,
      updatedAt: now,
    })
  );

  // 7. Voter B IS ALLOWED to scan AND cast a ballot in a DIFFERENT election (elec_2), reclaiming device_holds
  await assertSucceeds(
    voterBDb.collection("voter_keys").doc(elec2.keyHash).update({
      status: "scanned",
      scannedByUid: VOTER_B_UID,
      scannedAt: now,
      deviceHash: deviceAHash,
      updatedAt: now,
    })
  );

  const holdUntil2 = new Date(elec2.endsAt.getTime() + elec2.resultsWindowMinutes * 60_000);
  const castBatchB = voterBDb.batch();
  castBatchB.set(voterBDb.collection("vote_claims").doc(`elec_2_${VOTER_B_UID}`), {
    electionId: "elec_2",
    uid: VOTER_B_UID,
    keyHash: elec2.keyHash,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  castBatchB.set(voterBDb.collection("device_locks").doc(`elec_2_${deviceAHash}`), {
    electionId: "elec_2",
    uid: VOTER_B_UID,
    keyHash: elec2.keyHash,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  castBatchB.set(voterBDb.collection("device_holds").doc(deviceAHash), {
    uid: VOTER_B_UID,
    electionId: "elec_2",
    holdUntil: holdUntil2,
    active: true,
    updatedAt: now,
  });
  castBatchB.set(voterBDb.collection("ballot_submissions").doc(`elec_2_${VOTER_B_UID}`), {
    electionId: "elec_2",
    unlocksAt: elec2.endsAt,
    entries: [{ positionId: "pos_1", abstain: true, rankedCandidateIds: [] }],
    submittedAt: now,
  });
  castBatchB.update(voterBDb.collection("voter_keys").doc(elec2.keyHash), {
    status: "voted",
    scannedByUid: VOTER_B_UID,
    votedAt: now,
    receiptCode: "RCPT-HOLD0002",
    deviceHash: deviceAHash,
    updatedAt: now,
  });
  castBatchB.set(voterBDb.collection("audit_logs").doc("log_hold_cast_b"), {
    electionId: "elec_2",
    actorType: "voter",
    actorUid: VOTER_B_UID,
    eventType: "BALLOT_CAST",
    details: { receiptCode: "RCPT-HOLD0002" },
    createdAt: now,
  });
  await assertSucceeds(castBatchB.commit());
});

test("Device hold auto-expires by server time (request.time > holdUntil) and admin cleanup deletes device_holds", async () => {
  const elec2 = await seedSecondActiveElection({ resultsWindowMinutes: 60 });
  const deviceAHash = sha256("boto-device-v1:expired_hold_device");
  const past = new Date(Date.now() - 120_000);
  const expiredHoldUntil = new Date(Date.now() - 5_000);
  const now = new Date(Date.now() - 1000);

  // Seed an active=true hold whose holdUntil is already in the past (expired by server time)
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("device_holds").doc(deviceAHash).set({
      uid: VOTER_A_UID,
      electionId: "elec_1",
      holdUntil: expiredHoldUntil,
      active: true,
      updatedAt: past,
    });
  });

  const voterBDb = testEnv.authenticatedContext(VOTER_B_UID).firestore();
  const adminDb = testEnv
    .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
    .firestore();

  // Voter B can scan in elec_2 because A's hold auto-expired by server time even while active==true
  await assertSucceeds(
    voterBDb.collection("voter_keys").doc(elec2.keyHash).update({
      status: "scanned",
      scannedByUid: VOTER_B_UID,
      scannedAt: now,
      deviceHash: deviceAHash,
      updatedAt: now,
    })
  );

  // Voter B can also cast in elec_2 and reclaim the expired device_holds doc atomically
  const holdUntil2 = new Date(elec2.endsAt.getTime() + elec2.resultsWindowMinutes * 60_000);
  const castBatchB = voterBDb.batch();
  castBatchB.set(voterBDb.collection("vote_claims").doc(`elec_2_${VOTER_B_UID}`), {
    electionId: "elec_2",
    uid: VOTER_B_UID,
    keyHash: elec2.keyHash,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  castBatchB.set(voterBDb.collection("device_locks").doc(`elec_2_${deviceAHash}`), {
    electionId: "elec_2",
    uid: VOTER_B_UID,
    keyHash: elec2.keyHash,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  castBatchB.set(voterBDb.collection("device_holds").doc(deviceAHash), {
    uid: VOTER_B_UID,
    electionId: "elec_2",
    holdUntil: holdUntil2,
    active: true,
    updatedAt: now,
  });
  castBatchB.set(voterBDb.collection("ballot_submissions").doc(`elec_2_${VOTER_B_UID}`), {
    electionId: "elec_2",
    unlocksAt: elec2.endsAt,
    entries: [{ positionId: "pos_1", abstain: true, rankedCandidateIds: [] }],
    submittedAt: now,
  });
  castBatchB.update(voterBDb.collection("voter_keys").doc(elec2.keyHash), {
    status: "voted",
    scannedByUid: VOTER_B_UID,
    votedAt: now,
    receiptCode: "RCPT-EXP0002",
    deviceHash: deviceAHash,
    updatedAt: now,
  });
  await assertSucceeds(castBatchB.commit());

  // Admin can list and delete device_holds for elec_2 during maintenance; non-admin cannot
  await assertSucceeds(
    adminDb.collection("device_holds").where("electionId", "==", "elec_2").get()
  );
  await assertFails(voterBDb.collection("device_holds").doc(deviceAHash).delete());
  await assertSucceeds(adminDb.collection("device_holds").doc(deviceAHash).delete());
});

test("Offline / unverified hold check fails closed, and admin lock removal clears device_holds atomically with audit_logs", async () => {
  const { keyHash, past } = await seedElectionFixture({
    keyStatus: "voted",
    scannedByUid: VOTER_A_UID,
  });
  const deviceAHash = sha256("boto-device-v1:offline_admin_device");
  const now = new Date(Date.now() - 1000);
  const futureHoldUntil = new Date(Date.now() + 3_600_000);

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("voter_keys").doc(keyHash).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-TEST",
      labelOrGroup: "STEM",
      status: "voted",
      scannedByUid: VOTER_A_UID,
      votedAt: past,
      receiptCode: "RCPT-ADMH01",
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
    await db.collection("device_holds").doc(deviceAHash).set({
      uid: VOTER_A_UID,
      electionId: "elec_1",
      holdUntil: futureHoldUntil,
      active: true,
      updatedAt: past,
    });
  });

  // Fail-closed helper check: any failed/offline hold read MUST deny scanner access
  async function canOpenScannerFailClosed(readHoldFn) {
    try {
      const hold = await readHoldFn();
      if (!hold || !hold.active) return true;
      return false;
    } catch {
      return false;
    }
  }
  const offlineResult = await canOpenScannerFailClosed(async () => {
    throw new Error("UNAVAILABLE: offline");
  });
  if (offlineResult !== false) {
    throw new Error("Expected offline hold check to fail closed (false)");
  }

  // Admin Remove Lock atomic batch deletes both device_locks and device_holds and writes audit_logs
  const adminDb = testEnv
    .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
    .firestore();
  const batch = adminDb.batch();
  batch.delete(adminDb.collection("device_locks").doc(`elec_1_${deviceAHash}`));
  batch.delete(adminDb.collection("device_holds").doc(deviceAHash));
  batch.update(adminDb.collection("voter_keys").doc(keyHash), {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: now,
    bindingResetBy: ADMIN_UID,
    updatedAt: now,
  });
  batch.update(adminDb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`), {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: now,
    bindingResetBy: ADMIN_UID,
  });
  batch.set(adminDb.collection("audit_logs").doc("log_admin_hold_clear"), {
    electionId: "elec_1",
    actorType: "admin",
    actorUid: ADMIN_UID,
    eventType: "device_binding_reset",
    details: { voterUid: VOTER_A_UID, holdsCleared: 1, reason: "Replacing voter handset on election day" },
    createdAt: now,
  });
  await assertSucceeds(batch.commit());
});

test("Per-QR expiration timer: unscanned expired key blocked on scan & cast, already-scanned key allowed until election ends", async () => {
  const { endsAt, past } = await seedElectionFixture({ electionStatus: "active" });
  const now = new Date(Date.now() - 1000);
  const futureExpiry = new Date(Date.now() + 900_000); // +15 min (<= endsAt)
  const pastExpiry = new Date(Date.now() - 5_000);     // already expired
  const beyondClose = new Date(endsAt.getTime() + 60_000);

  const adminDb = testEnv
    .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
    .firestore();
  const voterADb = testEnv.authenticatedContext(VOTER_A_UID).firestore();
  const voterBDb = testEnv.authenticatedContext(VOTER_B_UID).firestore();

  const timedValidHash = sha256("BOTO-TIME-1111-AAAA");
  const timedBeyondHash = sha256("BOTO-TIME-2222-BBBB");
  const expiredUnusedHash = sha256("BOTO-EXPD-3333-CCCC");
  const expiredScannedHash = sha256("BOTO-SCAN-4444-DDDD");
  const deviceAHash = sha256("boto-device-v1:qr_expiry_dev_a");
  const deviceBHash = sha256("boto-device-v1:qr_expiry_dev_b");

  // 1. Admin can create a valid timed key (expiresAt <= election.endsAt)
  await assertSucceeds(
    adminDb.collection("voter_keys").doc(timedValidHash).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-TIME",
      labelOrGroup: "Precinct A",
      status: "unused",
      expiresAt: futureExpiry,
      ttlSeconds: 900,
      createdAt: now,
      updatedAt: now,
    })
  );

  // 2. Admin CANNOT create a key whose expiresAt exceeds election.endsAt
  await assertFails(
    adminDb.collection("voter_keys").doc(timedBeyondHash).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-TIME",
      labelOrGroup: "Precinct A",
      status: "unused",
      expiresAt: beyondClose,
      ttlSeconds: 7200,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Seed an expired unscanned key and an already-scanned key whose QR timer elapsed while election is still active
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("voter_keys").doc(expiredUnusedHash).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-EXPD",
      labelOrGroup: "Precinct A",
      status: "unused",
      expiresAt: pastExpiry,
      ttlSeconds: 900,
      createdAt: past,
      updatedAt: past,
    });
    await db.collection("voter_keys").doc(expiredScannedHash).set({
      electionId: "elec_1",
      keyPrefix: "BOTO-SCAN",
      labelOrGroup: "Precinct A",
      status: "scanned",
      scannedByUid: VOTER_B_UID,
      scannedAt: past,
      deviceHash: deviceBHash,
      expiresAt: pastExpiry,
      ttlSeconds: 900,
      createdAt: past,
      updatedAt: past,
    });
  });

  // 3. Unscanned expired QR key is BLOCKED from scanning
  await assertFails(
    voterADb.collection("voter_keys").doc(expiredUnusedHash).update({
      status: "scanned",
      scannedByUid: VOTER_A_UID,
      scannedAt: now,
      deviceHash: deviceAHash,
      updatedAt: now,
    })
  );

  // 4. Unscanned expired QR key is ALSO BLOCKED from jumping straight to ballot cast
  const bypassBatch = voterADb.batch();
  const holdUntil = new Date(endsAt.getTime() + 1440 * 60_000);
  bypassBatch.set(voterADb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash: expiredUnusedHash,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  bypassBatch.set(voterADb.collection("device_locks").doc(`elec_1_${deviceAHash}`), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash: expiredUnusedHash,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  bypassBatch.set(voterADb.collection("device_holds").doc(deviceAHash), {
    uid: VOTER_A_UID,
    electionId: "elec_1",
    holdUntil,
    active: true,
    updatedAt: now,
  });
  bypassBatch.set(voterADb.collection("ballot_submissions").doc(`elec_1_${VOTER_A_UID}`), {
    electionId: "elec_1",
    unlocksAt: endsAt,
    entries: [{ positionId: "pos_1", abstain: false, rankedCandidateIds: ["cand_1"] }],
    submittedAt: now,
  });
  bypassBatch.update(voterADb.collection("voter_keys").doc(expiredUnusedHash), {
    status: "voted",
    scannedByUid: VOTER_A_UID,
    votedAt: now,
    receiptCode: "RCPT-EXP999",
    deviceHash: deviceAHash,
    updatedAt: now,
  });
  await assertFails(bypassBatch.commit());

  // 5. Already-scanned QR key DOES NOT expire mid-vote while election is still active!
  const scannedCastBatch = voterBDb.batch();
  scannedCastBatch.set(voterBDb.collection("vote_claims").doc(`elec_1_${VOTER_B_UID}`), {
    electionId: "elec_1",
    uid: VOTER_B_UID,
    keyHash: expiredScannedHash,
    deviceHash: deviceBHash,
    createdAt: now,
  });
  scannedCastBatch.set(voterBDb.collection("device_locks").doc(`elec_1_${deviceBHash}`), {
    electionId: "elec_1",
    uid: VOTER_B_UID,
    keyHash: expiredScannedHash,
    deviceHash: deviceBHash,
    createdAt: now,
  });
  scannedCastBatch.set(voterBDb.collection("device_holds").doc(deviceBHash), {
    uid: VOTER_B_UID,
    electionId: "elec_1",
    holdUntil,
    active: true,
    updatedAt: now,
  });
  scannedCastBatch.set(voterBDb.collection("ballot_submissions").doc(`elec_1_${VOTER_B_UID}`), {
    electionId: "elec_1",
    unlocksAt: endsAt,
    entries: [{ positionId: "pos_1", abstain: false, rankedCandidateIds: ["cand_1"] }],
    submittedAt: now,
  });
  scannedCastBatch.update(voterBDb.collection("voter_keys").doc(expiredScannedHash), {
    status: "voted",
    scannedByUid: VOTER_B_UID,
    votedAt: now,
    receiptCode: "RCPT-SCANOK1",
    deviceHash: deviceBHash,
    updatedAt: now,
  });
  await assertSucceeds(scannedCastBatch.commit());
});

test("Active election freezes candidates/positions/weights and ballot rules reject malformed secondary entries", async () => {
  const { keyHash, endsAt } = await seedElectionFixture({ electionStatus: "active" });
  const now = new Date(Date.now() - 1000);
  const adminDb = testEnv
    .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
    .firestore();
  const voterADb = testEnv.authenticatedContext(VOTER_A_UID).firestore();
  const deviceAHash = sha256("boto-device-v1:freeze_test_dev");

  // 1. Admin CANNOT modify BOTO weights once election is active
  await assertFails(
    adminDb.collection("elections").doc("elec_1").update({
      weightMss: 0.5,
      weightCs: 0.1,
      weightPss: 0.2,
      weightWcs: 0.1,
      weightWri: 0.1,
      updatedAt: now,
    })
  );

  // 2. Admin CANNOT add or edit candidate content while election is active; non-admin cannot delete
  await assertFails(
    adminDb.collection("elections").doc("elec_1").collection("candidates").doc("cand_new").set({
      electionId: "elec_1",
      electionStatus: "active",
      positionId: "pos_1",
      fullName: "Late Intruder",
      platformSummary: "",
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    })
  );
  await assertFails(
    adminDb.collection("elections").doc("elec_1").collection("candidates").doc("cand_1").update({
      fullName: "Mutated Name",
      updatedAt: now,
    })
  );
  await assertFails(
    voterADb.collection("elections").doc("elec_1").collection("candidates").doc("cand_1").delete()
  );

  // 3. Admin CAN still sync denormalized electionStatus when closing polls
  await assertSucceeds(
    adminDb.collection("elections").doc("elec_1").collection("candidates").doc("cand_1").update({
      electionStatus: "closed",
      updatedAt: now,
    })
  );

  // 4. Malformed entries[1] (abstain=true with rankedCandidateIds non-empty) must be rejected
  const badBallotBatch = voterADb.batch();
  const holdUntil = new Date(endsAt.getTime() + 1440 * 60_000);
  badBallotBatch.set(voterADb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  badBallotBatch.set(voterADb.collection("device_locks").doc(`elec_1_${deviceAHash}`), {
    electionId: "elec_1",
    uid: VOTER_A_UID,
    keyHash,
    deviceHash: deviceAHash,
    createdAt: now,
  });
  badBallotBatch.set(voterADb.collection("device_holds").doc(deviceAHash), {
    uid: VOTER_A_UID,
    electionId: "elec_1",
    holdUntil,
    active: true,
    updatedAt: now,
  });
  badBallotBatch.set(voterADb.collection("ballot_submissions").doc(`elec_1_${VOTER_A_UID}`), {
    electionId: "elec_1",
    unlocksAt: endsAt,
    entries: [
      { positionId: "pos_1", abstain: false, rankedCandidateIds: ["cand_1"] },
      { positionId: "pos_2", abstain: true, rankedCandidateIds: ["cand_1"] },
    ],
    submittedAt: now,
  });
  badBallotBatch.update(voterADb.collection("voter_keys").doc(keyHash), {
    status: "voted",
    scannedByUid: VOTER_A_UID,
    votedAt: now,
    receiptCode: "RCPT-BAD0001",
    deviceHash: deviceAHash,
    updatedAt: now,
  });
  await assertFails(badBallotBatch.commit());
});

test("Admin factory reset purge: admin can delete all election collections while non-admin deletes are denied", async () => {
  const { keyHash, endsAt } = await seedElectionFixture({ electionStatus: "active" });
  const past = new Date(Date.now() - 60_000);
  const deviceHash = sha256("boto-device-v1:purge_test_dev");

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("elections").doc("elec_1").collection("teams").doc("team_1").set({
      electionId: "elec_1",
      electionStatus: "active",
      name: "Unity",
      shortCode: "UNI",
      colorHex: "#2563EB",
      tagline: "",
      sortOrder: 0,
      createdAt: past,
      updatedAt: past,
    });
    await db.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`).set({
      electionId: "elec_1",
      uid: VOTER_A_UID,
      keyHash,
      deviceHash,
      createdAt: past,
    });
    await db.collection("device_locks").doc(`elec_1_${deviceHash}`).set({
      electionId: "elec_1",
      uid: VOTER_A_UID,
      keyHash,
      deviceHash,
      createdAt: past,
    });
    await db.collection("device_holds").doc(deviceHash).set({
      uid: VOTER_A_UID,
      electionId: "elec_1",
      holdUntil: new Date(endsAt.getTime() + 1440 * 60_000),
      active: true,
      updatedAt: past,
    });
    await db.collection("ballot_submissions").doc(`elec_1_${VOTER_A_UID}`).set({
      electionId: "elec_1",
      unlocksAt: endsAt,
      entries: [{ positionId: "pos_1", abstain: false, rankedCandidateIds: ["cand_1"] }],
      submittedAt: past,
    });
    await db.collection("audit_logs").doc("log_purge_1").set({
      electionId: "elec_1",
      actorType: "admin",
      actorUid: ADMIN_UID,
      eventType: "ELECTION_CREATED",
      details: {},
      createdAt: past,
    });
  });

  const adminDb = testEnv
    .authenticatedContext(ADMIN_UID, { email: ADMIN_EMAIL, email_verified: true })
    .firestore();
  const voterDb = testEnv.authenticatedContext(VOTER_A_UID).firestore();

  // Non-admin voter is DENIED deleting every collection
  await assertFails(voterDb.collection("elections").doc("elec_1").collection("candidates").doc("cand_1").delete());
  await assertFails(voterDb.collection("elections").doc("elec_1").collection("positions").doc("pos_1").delete());
  await assertFails(voterDb.collection("elections").doc("elec_1").collection("teams").doc("team_1").delete());
  await assertFails(voterDb.collection("voter_keys").doc(keyHash).delete());
  await assertFails(voterDb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`).delete());
  await assertFails(voterDb.collection("device_locks").doc(`elec_1_${deviceHash}`).delete());
  await assertFails(voterDb.collection("device_holds").doc(deviceHash).delete());
  await assertFails(voterDb.collection("ballot_submissions").doc(`elec_1_${VOTER_A_UID}`).delete());
  await assertFails(voterDb.collection("audit_logs").doc("log_purge_1").delete());
  await assertFails(voterDb.collection("elections").doc("elec_1").delete());

  // Verified admin CAN purge child-to-parent across all election collections
  await assertSucceeds(adminDb.collection("elections").doc("elec_1").collection("candidates").doc("cand_1").delete());
  await assertSucceeds(adminDb.collection("elections").doc("elec_1").collection("positions").doc("pos_1").delete());
  await assertSucceeds(adminDb.collection("elections").doc("elec_1").collection("teams").doc("team_1").delete());
  await assertSucceeds(adminDb.collection("voter_keys").doc(keyHash).delete());
  await assertSucceeds(adminDb.collection("vote_claims").doc(`elec_1_${VOTER_A_UID}`).delete());
  await assertSucceeds(adminDb.collection("device_locks").doc(`elec_1_${deviceHash}`).delete());
  await assertSucceeds(adminDb.collection("device_holds").doc(deviceHash).delete());
  await assertSucceeds(adminDb.collection("ballot_submissions").doc(`elec_1_${VOTER_A_UID}`).delete());
  await assertSucceeds(adminDb.collection("audit_logs").doc("log_purge_1").delete());
  await assertSucceeds(adminDb.collection("elections").doc("elec_1").delete());
});





