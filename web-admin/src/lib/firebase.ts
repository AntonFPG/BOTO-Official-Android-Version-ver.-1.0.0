import { initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, type Auth } from "firebase/auth";
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import { getFunctions, httpsCallable, type Functions } from "firebase/functions";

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
let functions: Functions | null = null;

if (isFirebaseConfigured) {
  app = initializeApp({
    apiKey,
    authDomain,
    projectId,
    ...(appId && !appId.includes("YOUR_") ? { appId } : {}),
  });
  auth = getAuth(app);
  db = getFirestore(app, databaseId);
  functions = getFunctions(app, "us-central1");
}

export const googleProvider = new GoogleAuthProvider();
export { auth, db, functions };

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

export async function callResetDeviceBinding(payload: {
  electionId: string;
  voterUid: string;
  reason: string;
}): Promise<ResetDeviceBindingResponse> {
  if (!functions) {
    throw new Error("Firebase Functions is not configured.");
  }
  const fn = httpsCallable<typeof payload, ResetDeviceBindingResponse>(
    functions,
    "resetDeviceBinding",
  );
  const result = await fn(payload);
  return result.data;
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
