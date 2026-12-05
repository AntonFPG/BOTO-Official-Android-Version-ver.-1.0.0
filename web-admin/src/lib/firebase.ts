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

  const locksSnap = await getDocs(
    query(
      collection(db, "device_locks"),
      where("electionId", "==", electionId),
      where("uid", "==", voterUid),
    ),
  );
  const lockRefsMap = new Map<string, DocumentReference>();
  for (const lockDoc of locksSnap.docs) {
    lockRefsMap.set(lockDoc.id, lockDoc.ref);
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
  }

  const alreadyReset =
    claimData.resetPending === true &&
    !claimData.deviceHash &&
    !keyData.deviceHash &&
    lockRefsMap.size === 0;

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

  const locksSnap = await getDocs(
    query(collection(db, "device_locks"), where("electionId", "==", electionId))
  );

  const keysSnap = await getDocs(
    query(
      collection(db, "voter_keys"),
      where("electionId", "==", electionId),
      where("status", "==", "voted")
    )
  );

  const batch = writeBatch(db);
  for (const lockDoc of locksSnap.docs) {
    batch.delete(lockDoc.ref);
  }

  for (const keyDoc of keysSnap.docs) {
    const keyData = keyDoc.data();
    batch.update(keyDoc.ref, {
      deviceHash: null,
      resetPending: true,
      bindingResetAt: serverTimestamp(),
      bindingResetBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    if (keyData.scannedByUid) {
      const claimRef = doc(db, "vote_claims", `${electionId}_${keyData.scannedByUid}`);
      batch.update(claimRef, {
        deviceHash: null,
        resetPending: true,
        bindingResetAt: serverTimestamp(),
        bindingResetBy: adminUid,
      });
    }
  }

  batch.set(doc(collection(db, "audit_logs"), makeId("log")), {
    electionId,
    actorType: "admin",
    actorUid: adminUid,
    eventType: "all_device_locks_cleared",
    details: {
      action: "all_device_locks_cleared",
      electionId,
      adminUid,
      locksCleared: locksSnap.size,
      votersReset: keysSnap.size,
      reason,
    },
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  return { count: locksSnap.size };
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
