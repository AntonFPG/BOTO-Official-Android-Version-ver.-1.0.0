import { initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, type Auth } from "firebase/auth";
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
} from "firebase/firestore";

const apiKey = import.meta.env.VITE_FIREBASE_API_KEY as string | undefined;
const authDomain =
  (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) ||
  "gen-lang-client-0447630105.firebaseapp.com";
const projectId =
  (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) ||
  "gen-lang-client-0447630105";
const databaseId =
  (import.meta.env.VITE_FIREBASE_DATABASE_ID as string | undefined) ||
  "ai-studio-android-botovote-2084abb3-20b6-4747-a4da-b1065c34ce38";
const appId = import.meta.env.VITE_FIREBASE_APP_ID as string | undefined;

export const BOOTSTRAPPED_ADMIN_EMAIL = "anton.rbx.0922@gmail.com";

export const isFirebaseConfigured = Boolean(
  apiKey && !apiKey.includes("YOUR_") && projectId && databaseId,
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

if (isFirebaseConfigured) {
  app = initializeApp({
    apiKey,
    authDomain,
    projectId,
    ...(appId && !appId.includes("YOUR_") ? { appId } : {}),
  });
  auth = getAuth(app);
  db = getFirestore(app, databaseId);
}

export const googleProvider = new GoogleAuthProvider();
export { auth, db };

export type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;

/**
 * Executes an arbitrary number of Firestore write operations across sequential
 * WriteBatch chunks (default 400 ops/batch, well under Firestore's 500-op cap).
 */
export async function commitChunkedOps(
  database: Firestore,
  ops: BatchOp[],
  chunkSize = 400,
): Promise<void> {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const chunk = writeBatch(database);
    for (const op of ops.slice(i, i + chunkSize)) {
      op(chunk);
    }
    await chunk.commit();
  }
}

/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection (CWE-1236)
 * by prefixing cells beginning with =, +, -, @, tab, or CR with a single quote.
 */
export function sanitizeCsvCell(
  value: string | number | boolean | null | undefined,
): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export interface ResetDeviceBindingResponse {
  ok: boolean;
  status: "reset" | "already_reset";
  alreadyReset: boolean;
  message: string;
  electionId: string;
  voterUid: string;
  oldDeviceHashPrefix: string | null;
  bindingResetAt: string;
}

export async function resetDeviceBindingSpark(payload: {
  electionId: string;
  voterUid: string;
  keyId?: string;
  knownDeviceHash?: string | null;
  reason: string;
}): Promise<ResetDeviceBindingResponse> {
  if (!db || !auth?.currentUser) {
    throw new Error("Please sign in as an administrator before removing a device lock.");
  }

  const adminUid = auth.currentUser.uid;
  const electionId = payload.electionId.trim();
  const voterUid = payload.voterUid.trim();
  const reason = payload.reason.trim();

  if (!electionId || !voterUid) {
    throw new Error("Election ID and voter UID are required.");
  }
  if (reason.length < 10) {
    throw new Error("Audit reason must be at least 10 characters.");
  }

  const claimId = `${electionId}_${voterUid}`;
  const claimRef = doc(db, "vote_claims", claimId);
  const claimSnap = await getDoc(claimRef);
  if (!claimSnap.exists()) {
    throw new Error("No vote claim found for this voter in the selected election.");
  }
  const claimData = claimSnap.data();

  const keyHash = String(claimData.keyHash ?? payload.keyId ?? "").trim();
  if (!keyHash) {
    throw new Error("Voter pass hash is missing from the vote claim.");
  }

  const keyRef = doc(db, "voter_keys", keyHash);
  const keySnap = await getDoc(keyRef);
  if (!keySnap.exists()) {
    throw new Error("Associated voter key record was not found.");
  }
  const keyData = keySnap.data();
  if (keyData.status !== "voted") {
    throw new Error("Device lock can only be removed for voters whose key status is 'voted'.");
  }

  const [locksSnap, holdsSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, "device_locks"),
        where("electionId", "==", electionId),
        where("uid", "==", voterUid),
      ),
    ),
    getDocs(
      query(
        collection(db, "device_holds"),
        where("electionId", "==", electionId),
        where("uid", "==", voterUid),
      ),
    ),
  ]);
  const lockRefsMap = new Map<string, DocumentReference>();
  for (const lockDoc of locksSnap.docs) {
    lockRefsMap.set(lockDoc.id, lockDoc.ref);
  }
  const holdRefsMap = new Map<string, DocumentReference>();
  for (const holdDoc of holdsSnap.docs) {
    holdRefsMap.set(holdDoc.id, holdDoc.ref);
  }

  const candidateHashes = new Set<string>();
  for (const raw of [claimData.deviceHash, keyData.deviceHash, payload.knownDeviceHash]) {
    if (typeof raw === "string" && raw.trim().length === 64) {
      candidateHashes.add(raw.trim());
    }
  }
  for (const h of candidateHashes) {
    const lockId = `${electionId}_${h}`;
    if (!lockRefsMap.has(lockId)) {
      const extraLockRef = doc(db, "device_locks", lockId);
      const extraLockSnap = await getDoc(extraLockRef);
      if (extraLockSnap.exists()) {
        lockRefsMap.set(lockId, extraLockRef);
      }
    }
    if (!holdRefsMap.has(h)) {
      const extraHoldRef = doc(db, "device_holds", h);
      const extraHoldSnap = await getDoc(extraHoldRef);
      if (extraHoldSnap.exists() && extraHoldSnap.data().electionId === electionId) {
        holdRefsMap.set(h, extraHoldRef);
      }
    }
  }

  const alreadyReset =
    claimData.resetPending === true &&
    !claimData.deviceHash &&
    !keyData.deviceHash &&
    lockRefsMap.size === 0 &&
    holdRefsMap.size === 0;

  if (alreadyReset) {
    return {
      ok: true,
      status: "already_reset",
      alreadyReset: true,
      message: "Device binding is already reset — awaiting replacement device.",
      electionId,
      voterUid,
      oldDeviceHashPrefix: null,
      bindingResetAt: toIso(claimData.bindingResetAt ?? keyData.bindingResetAt),
    };
  }

  const oldHashRaw =
    (typeof claimData.deviceHash === "string" && claimData.deviceHash) ||
    (typeof keyData.deviceHash === "string" && keyData.deviceHash) ||
    payload.knownDeviceHash ||
    null;
  const oldDeviceHashPrefix = oldHashRaw ? oldHashRaw.slice(0, 8) : null;

  const batch = writeBatch(db);
  for (const lockRef of lockRefsMap.values()) {
    batch.delete(lockRef);
  }
  for (const holdRef of holdRefsMap.values()) {
    batch.delete(holdRef);
  }
  batch.update(keyRef, {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: serverTimestamp(),
    bindingResetBy: adminUid,
    updatedAt: serverTimestamp(),
  });
  batch.update(claimRef, {
    deviceHash: null,
    resetPending: true,
    bindingResetAt: serverTimestamp(),
    bindingResetBy: adminUid,
  });
  batch.set(doc(collection(db, "audit_logs"), makeId("log")), {
    electionId,
    actorType: "admin",
    actorUid: adminUid,
    eventType: "device_binding_reset",
    details: {
      action: "device_binding_reset",
      adminUid,
      voterUid,
      electionId,
      oldDeviceHashPrefix,
      locksCleared: lockRefsMap.size,
      holdsCleared: holdRefsMap.size,
      reason,
    },
    createdAt: serverTimestamp(),
  });

  await batch.commit();

  return {
    ok: true,
    status: "reset",
    alreadyReset: false,
    message: "Device lock removed. Voter can now sign in on a replacement device.",
    electionId,
    voterUid,
    oldDeviceHashPrefix,
    bindingResetAt: new Date().toISOString(),
  };
}

export function formatFirebaseError(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === "string") return err;
  const fbErr = err as { code?: string; message?: string };
  if (fbErr.code && fbErr.message) {
    return fbErr.message.includes(fbErr.code)
      ? fbErr.message
      : `[${fbErr.code}] ${fbErr.message}`;
  }
  if (fbErr.message) return fbErr.message;
  return fallback;
}

export interface SoftDeleteElectionResponse {
  ok: boolean;
  alreadyDeleted: boolean;
  electionId: string;
  deletedAt: string;
  counts: {
    voterKeys: number;
    ballots: number;
    locksCleared: number;
    holdsCleared: number;
  };
}

export async function softDeleteElectionSpark(payload: {
  electionId: string;
  reason: string;
}): Promise<SoftDeleteElectionResponse> {
  if (!db || !auth?.currentUser) {
    throw new Error("Please sign in as an administrator before deleting an election.");
  }

  const adminUid = auth.currentUser.uid;
  const electionId = payload.electionId.trim();
  const reason = payload.reason.trim();

  if (!electionId) {
    throw new Error("Election ID is required.");
  }
  if (reason.length < 10) {
    throw new Error("Audit reason must be at least 10 characters.");
  }

  const electionRef = doc(db, "elections", electionId);
  const electionSnap = await getDoc(electionRef);
  if (!electionSnap.exists()) {
    throw new Error("Election document was not found.");
  }

  const electionData = electionSnap.data();
  if (electionData.deletedAt) {
    return {
      ok: true,
      alreadyDeleted: true,
      electionId,
      deletedAt: toIso(electionData.deletedAt),
      counts: { voterKeys: 0, ballots: 0, locksCleared: 0, holdsCleared: 0 },
    };
  }

  if (electionData.status === "active") {
    throw new Error("Close polls first before deleting an active election.");
  }

  const [teamsSnap, positionsSnap, candidatesSnap, keysSnap, ballotsSnap, locksSnap, holdsSnap] =
    await Promise.all([
      getDocs(collection(db, "elections", electionId, "teams")),
      getDocs(collection(db, "elections", electionId, "positions")),
      getDocs(collection(db, "elections", electionId, "candidates")),
      getDocs(query(collection(db, "voter_keys"), where("electionId", "==", electionId))),
      getDocs(query(collection(db, "ballot_submissions"), where("electionId", "==", electionId))),
      getDocs(query(collection(db, "device_locks"), where("electionId", "==", electionId))),
      getDocs(query(collection(db, "device_holds"), where("electionId", "==", electionId))),
    ]);

  // Archive subcollections & clear any remaining locks/holds in safe batches (max 450 ops per batch)
  const secondaryOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  for (const d of teamsSnap.docs) {
    secondaryOps.push((b) =>
      b.update(d.ref, { electionStatus: "archived", updatedAt: serverTimestamp() }),
    );
  }
  for (const d of positionsSnap.docs) {
    secondaryOps.push((b) =>
      b.update(d.ref, { electionStatus: "archived", updatedAt: serverTimestamp() }),
    );
  }
  for (const d of candidatesSnap.docs) {
    secondaryOps.push((b) =>
      b.update(d.ref, { electionStatus: "archived", updatedAt: serverTimestamp() }),
    );
  }
  for (const d of locksSnap.docs) {
    secondaryOps.push((b) => b.delete(d.ref));
  }
  for (const d of holdsSnap.docs) {
    secondaryOps.push((b) => b.delete(d.ref));
  }

  await commitChunkedOps(db, secondaryOps, 400);

  // Atomically mark election soft-deleted and write permanent audit summary
  const finalBatch = writeBatch(db);
  finalBatch.update(electionRef, {
    status: "archived",
    deletedAt: serverTimestamp(),
    deletedBy: adminUid,
    deleteReason: reason,
    updatedAt: serverTimestamp(),
  });
  finalBatch.set(doc(collection(db, "audit_logs"), makeId("log")), {
    electionId,
    actorType: "admin",
    actorUid: adminUid,
    eventType: "ELECTION_SOFT_DELETED",
    details: {
      action: "election_soft_deleted",
      electionId,
      title: String(electionData.title ?? ""),
      previousStatus: String(electionData.status ?? ""),
      voterKeysCount: keysSnap.size,
      ballotsCount: ballotsSnap.size,
      locksCleared: locksSnap.size,
      holdsCleared: holdsSnap.size,
      reason,
      adminUid,
    },
    createdAt: serverTimestamp(),
  });
  await finalBatch.commit();

  return {
    ok: true,
    alreadyDeleted: false,
    electionId,
    deletedAt: new Date().toISOString(),
    counts: {
      voterKeys: keysSnap.size,
      ballots: ballotsSnap.size,
      locksCleared: locksSnap.size,
      holdsCleared: holdsSnap.size,
    },
  };
}

export async function clearAllDeviceLocksSpark(payload: {
  electionId: string;
  reason: string;
}): Promise<{ count: number }> {
  if (!db || !auth?.currentUser) {
    throw new Error("Please sign in as an administrator.");
  }
  const adminUid = auth.currentUser.uid;
  const electionId = payload.electionId.trim();
  const reason = payload.reason.trim();
  if (!electionId) throw new Error("Election ID is required.");
  if (reason.length < 10) throw new Error("Audit reason must be at least 10 characters.");

  const [locksSnap, holdsSnap, keysSnap, claimsSnap] = await Promise.all([
    getDocs(query(collection(db, "device_locks"), where("electionId", "==", electionId))),
    getDocs(query(collection(db, "device_holds"), where("electionId", "==", electionId))),
    getDocs(
      query(
        collection(db, "voter_keys"),
        where("electionId", "==", electionId),
        where("status", "==", "voted"),
      ),
    ),
    getDocs(query(collection(db, "vote_claims"), where("electionId", "==", electionId))),
  ]);

  const existingClaimIds = new Set(claimsSnap.docs.map((d) => d.id));
  const ops: BatchOp[] = [];
  for (const lockDoc of locksSnap.docs) {
    ops.push((b) => b.delete(lockDoc.ref));
  }
  for (const holdDoc of holdsSnap.docs) {
    ops.push((b) => b.delete(holdDoc.ref));
  }

  let votersReset = 0;
  for (const keyDoc of keysSnap.docs) {
    const keyData = keyDoc.data();
    const alreadyCleared = !keyData.deviceHash && keyData.resetPending === true;
    if (alreadyCleared) continue;

    const uid = typeof keyData.scannedByUid === "string" ? keyData.scannedByUid : null;
    const claimId = uid ? `${electionId}_${uid}` : null;
    const hasClaim = Boolean(claimId && existingClaimIds.has(claimId));

    if (uid && !hasClaim) {
      continue;
    }

    ops.push((b) =>
      b.update(keyDoc.ref, {
        deviceHash: null,
        resetPending: true,
        bindingResetAt: serverTimestamp(),
        bindingResetBy: adminUid,
        updatedAt: serverTimestamp(),
      }),
    );
    if (claimId && hasClaim) {
      const claimRef = doc(db, "vote_claims", claimId);
      ops.push((b) =>
        b.update(claimRef, {
          deviceHash: null,
          resetPending: true,
          bindingResetAt: serverTimestamp(),
          bindingResetBy: adminUid,
        }),
      );
    }
    votersReset += 1;
  }

  const auditRef = doc(collection(db, "audit_logs"), makeId("log"));
  ops.push((b) =>
    b.set(auditRef, {
      electionId,
      actorType: "admin",
      actorUid: adminUid,
      eventType: "all_device_locks_cleared",
      details: {
        action: "all_device_locks_cleared",
        electionId,
        adminUid,
        locksCleared: locksSnap.size,
        holdsCleared: holdsSnap.size,
        votersReset,
        reason,
      },
      createdAt: serverTimestamp(),
    }),
  );

  await commitChunkedOps(db, ops, 400);
  return { count: Math.max(locksSnap.size, holdsSnap.size, votersReset) };
}

export interface WipeInventory {
  elections: number;
  subcollectionDocs: number;
  voterKeys: number;
  ballots: number;
  voteClaims: number;
  deviceLocks: number;
  deviceHolds: number;
  auditLogs: number;
  totalDocs: number;
}

/**
 * Scans all election-related Firestore collections so an admin can review exact
 * document counts before running a permanent fresh-start wipe. Never reads or
 * modifies the `admins` collection.
 */
export async function inspectWipeInventorySpark(): Promise<WipeInventory> {
  if (!db || !auth?.currentUser) {
    throw new Error("Please sign in as an administrator before inspecting database records.");
  }
  const database = db;
  const [electionsSnap, keysSnap, ballotsSnap, claimsSnap, locksSnap, holdsSnap, logsSnap] =
    await Promise.all([
      getDocs(collection(database, "elections")),
      getDocs(collection(database, "voter_keys")),
      getDocs(collection(database, "ballot_submissions")),
      getDocs(collection(database, "vote_claims")),
      getDocs(collection(database, "device_locks")),
      getDocs(collection(database, "device_holds")),
      getDocs(collection(database, "audit_logs")),
    ]);

  let subcollectionDocs = 0;
  for (const elDoc of electionsSnap.docs) {
    const [teamsSnap, positionsSnap, candidatesSnap] = await Promise.all([
      getDocs(collection(database, "elections", elDoc.id, "teams")),
      getDocs(collection(database, "elections", elDoc.id, "positions")),
      getDocs(collection(database, "elections", elDoc.id, "candidates")),
    ]);
    subcollectionDocs += teamsSnap.size + positionsSnap.size + candidatesSnap.size;
  }

  const totalDocs =
    electionsSnap.size +
    subcollectionDocs +
    keysSnap.size +
    ballotsSnap.size +
    claimsSnap.size +
    locksSnap.size +
    holdsSnap.size +
    logsSnap.size;

  return {
    elections: electionsSnap.size,
    subcollectionDocs,
    voterKeys: keysSnap.size,
    ballots: ballotsSnap.size,
    voteClaims: claimsSnap.size,
    deviceLocks: locksSnap.size,
    deviceHolds: holdsSnap.size,
    auditLogs: logsSnap.size,
    totalDocs,
  };
}

/**
 * Permanently deletes all election data (subcollections first, then dependent
 * top-level collections, then parent elections) in sequential 400-op batches.
 * Preserves the `admins` collection untouched.
 */
export async function wipeAllElectionDataSpark(
  onProgress?: (stage: string) => void,
): Promise<WipeInventory> {
  if (!db || !auth?.currentUser) {
    throw new Error("Please sign in as an administrator before wiping election data.");
  }
  const database = db;

  onProgress?.("Scanning elections and subcollections…");
  const electionsSnap = await getDocs(collection(database, "elections"));

  const subOps: BatchOp[] = [];
  for (const elDoc of electionsSnap.docs) {
    const [teamsSnap, positionsSnap, candidatesSnap] = await Promise.all([
      getDocs(collection(database, "elections", elDoc.id, "teams")),
      getDocs(collection(database, "elections", elDoc.id, "positions")),
      getDocs(collection(database, "elections", elDoc.id, "candidates")),
    ]);
    for (const d of candidatesSnap.docs) subOps.push((b) => b.delete(d.ref));
    for (const d of positionsSnap.docs) subOps.push((b) => b.delete(d.ref));
    for (const d of teamsSnap.docs) subOps.push((b) => b.delete(d.ref));
  }

  if (subOps.length > 0) {
    onProgress?.(`Clearing ${subOps.length} teams, positions, and candidates…`);
    await commitChunkedOps(database, subOps, 400);
  }

  onProgress?.("Clearing voter keys, ballots, and vote claims…");
  const [keysSnap, ballotsSnap, claimsSnap] = await Promise.all([
    getDocs(collection(database, "voter_keys")),
    getDocs(collection(database, "ballot_submissions")),
    getDocs(collection(database, "vote_claims")),
  ]);
  const votingOps: BatchOp[] = [
    ...keysSnap.docs.map((d): BatchOp => (b) => b.delete(d.ref)),
    ...ballotsSnap.docs.map((d): BatchOp => (b) => b.delete(d.ref)),
    ...claimsSnap.docs.map((d): BatchOp => (b) => b.delete(d.ref)),
  ];
  if (votingOps.length > 0) {
    await commitChunkedOps(database, votingOps, 400);
  }

  onProgress?.("Clearing device locks, device holds, and audit logs…");
  const [locksSnap, holdsSnap, logsSnap] = await Promise.all([
    getDocs(collection(database, "device_locks")),
    getDocs(collection(database, "device_holds")),
    getDocs(collection(database, "audit_logs")),
  ]);
  const telemetryOps: BatchOp[] = [
    ...locksSnap.docs.map((d): BatchOp => (b) => b.delete(d.ref)),
    ...holdsSnap.docs.map((d): BatchOp => (b) => b.delete(d.ref)),
    ...logsSnap.docs.map((d): BatchOp => (b) => b.delete(d.ref)),
  ];
  if (telemetryOps.length > 0) {
    await commitChunkedOps(database, telemetryOps, 400);
  }

  if (electionsSnap.docs.length > 0) {
    onProgress?.(`Removing ${electionsSnap.size} election document${electionsSnap.size === 1 ? "" : "s"}…`);
    const electionOps: BatchOp[] = electionsSnap.docs.map((d) => (b) => b.delete(d.ref));
    await commitChunkedOps(database, electionOps, 400);
  }

  const totalDocs =
    electionsSnap.size +
    subOps.length +
    keysSnap.size +
    ballotsSnap.size +
    claimsSnap.size +
    locksSnap.size +
    holdsSnap.size +
    logsSnap.size;

  return {
    elections: electionsSnap.size,
    subcollectionDocs: subOps.length,
    voterKeys: keysSnap.size,
    ballots: ballotsSnap.size,
    voteClaims: claimsSnap.size,
    deviceLocks: locksSnap.size,
    deviceHolds: holdsSnap.size,
    auditLogs: logsSnap.size,
    totalDocs,
  };
}

export function toIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === "string") {
    return val;
  }
  return new Date().toISOString();
}

export function makeId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generatePlaintextVoterKey(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => KEY_ALPHABET[b % KEY_ALPHABET.length]).join("");
  return `BOTO-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

/**
 * Masks an email address for display while keeping only the first 6 characters
 * visible in plain text and obscuring the remainder. Never mutates raw values.
 */
export function maskEmail(
  email: string | null | undefined,
  visibleChars = 6,
): string {
  const trimmed = (email ?? "").trim();
  if (!trimmed) return "—";
  const shown = trimmed.slice(0, visibleChars);
  const hiddenLen = Math.max(4, Math.min(8, trimmed.length - shown.length));
  return `${shown}${"•".repeat(hiddenLen)}`;
}

/**
 * Masks a voter key (or stored key prefix) for display, obscuring the trailing
 * 4 characters/digits without altering the underlying key hash or prefix.
 */
export function maskVoterKey(keyOrPrefix: string | null | undefined): string {
  const trimmed = (keyOrPrefix ?? "").trim();
  if (!trimmed) return "—";
  if (trimmed.length > 10) {
    return `${trimmed.slice(0, -4)}••••`;
  }
  return `${trimmed}••••`;
}

export async function checkIsAdmin(
  uid: string,
  email: string | null,
  emailVerified: boolean,
): Promise<boolean> {
  if (email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL && emailVerified) {
    return true;
  }
  if (!db) return false;
  try {
    const snap = await getDoc(doc(db, "admins", uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function logAdminEvent(
  electionId: string,
  eventType: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  if (!db || !auth?.currentUser) return;
  try {
    const logId = makeId("log");
    await setDoc(doc(collection(db, "audit_logs"), logId), {
      electionId,
      actorType: "admin",
      actorUid: auth.currentUser.uid,
      eventType,
      details,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Audit logging never crashes an already-committed admin operation
  }
}
