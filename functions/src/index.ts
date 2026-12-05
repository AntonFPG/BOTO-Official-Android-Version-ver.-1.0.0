import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";
import {
  TARGET_DATABASE_ID,
  bindDeviceAfterResetCore,
  resetDeviceBindingCore,
} from "./deviceControlService";

const app = initializeApp();
const databaseId = process.env.BOTO_DATABASE_ID || TARGET_DATABASE_ID;
const db = getFirestore(app, databaseId);

export const resetDeviceBinding = onCall(
  { region: "us-central1", cors: true, invoker: "public" },
  async (request) => {
    return resetDeviceBindingCore(
      db,
      request.auth,
      (request.data ?? {}) as {
        electionId?: unknown;
        voterUid?: unknown;
        reason?: unknown;
      },
    );
  },
);

export const bindDeviceAfterReset = onCall(
  { region: "us-central1", cors: true, invoker: "public" },
  async (request) => {
    return bindDeviceAfterResetCore(
      db,
      request.auth,
      (request.data ?? {}) as {
        electionId?: unknown;
        deviceHash?: unknown;
      },
    );
  },
);
