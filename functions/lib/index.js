"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.bindDeviceAfterReset = exports.resetDeviceBinding = void 0;
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const deviceControlService_1 = require("./deviceControlService");
const app = (0, app_1.initializeApp)();
const databaseId = process.env.BOTO_DATABASE_ID || deviceControlService_1.TARGET_DATABASE_ID;
const db = (0, firestore_1.getFirestore)(app, databaseId);
exports.resetDeviceBinding = (0, https_1.onCall)({ region: "us-central1", cors: true, invoker: "public" }, async (request) => {
    return (0, deviceControlService_1.resetDeviceBindingCore)(db, request.auth, (request.data ?? {}));
});
exports.bindDeviceAfterReset = (0, https_1.onCall)({ region: "us-central1", cors: true, invoker: "public" }, async (request) => {
    return (0, deviceControlService_1.bindDeviceAfterResetCore)(db, request.auth, (request.data ?? {}));
});
//# sourceMappingURL=index.js.map