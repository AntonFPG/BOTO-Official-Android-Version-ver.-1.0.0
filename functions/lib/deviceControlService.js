"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_RESET_REASON_LENGTH = exports.MIN_RESET_REASON_LENGTH = exports.RATE_LIMIT_WINDOW_MS = exports.MAX_RESETS_PER_MINUTE = exports.TARGET_DATABASE_ID = exports.BOOTSTRAPPED_ADMIN_EMAIL = void 0;
exports.isValidEntityId = isValidEntityId;
exports.isValidDeviceHashHex = isValidDeviceHashHex;
exports.truncateDeviceHash = truncateDeviceHash;
exports.toIsoOrNull = toIsoOrNull;
exports.toMillisOrNull = toMillisOrNull;
exports.assertAdminCaller = assertAdminCaller;
exports.resetDeviceBindingCore = resetDeviceBindingCore;
exports.bindDeviceAfterResetCore = bindDeviceAfterResetCore;
const crypto = __importStar(require("node:crypto"));
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
exports.BOOTSTRAPPED_ADMIN_EMAIL = "anton.rbx.0922@gmail.com";
exports.TARGET_DATABASE_ID = "ai-studio-android-botovote-2084abb3-20b6-4747-a4da-b1065c34ce38";
exports.MAX_RESETS_PER_MINUTE = 20;
exports.RATE_LIMIT_WINDOW_MS = 60_000;
exports.MIN_RESET_REASON_LENGTH = 10;
exports.MAX_RESET_REASON_LENGTH = 500;
function isValidEntityId(id) {
    return (typeof id === "string" &&
        id.length >= 1 &&
        id.length <= 128 &&
        /^[a-zA-Z0-9_-]+$/.test(id));
}
function isValidDeviceHashHex(hash) {
    return (typeof hash === "string" &&
        hash.length === 64 &&
        /^[a-f0-9]+$/.test(hash));
}
function truncateDeviceHash(hash) {
    if (typeof hash !== "string" || hash.trim().length === 0)
        return null;
    return hash.trim().slice(0, 8);
}
function toIsoOrNull(val) {
    if (!val)
        return null;
    if (val instanceof firestore_1.Timestamp)
        return val.toDate().toISOString();
    if (typeof val.toDate === "function") {
        return val.toDate().toISOString();
    }
    if (val instanceof Date)
        return val.toISOString();
    if (typeof val === "string")
        return val;
    return null;
}
function toMillisOrNull(val) {
    if (!val)
        return null;
    if (val instanceof firestore_1.Timestamp)
        return val.toMillis();
    if (typeof val.toMillis === "function") {
        return val.toMillis();
    }
    if (typeof val.toDate === "function") {
        return val.toDate().getTime();
    }
    if (val instanceof Date)
        return val.getTime();
    if (typeof val === "string") {
        const parsed = Date.parse(val);
        return Number.isNaN(parsed) ? null : parsed;
    }
    if (typeof val === "number")
        return val;
    return null;
}
async function assertAdminCaller(db, auth) {
    if (!auth?.uid) {
        throw new https_1.HttpsError("unauthenticated", "Authentication required to access admin device controls.");
    }
    const token = auth.token ?? {};
    const email = typeof token.email === "string" ? token.email : null;
    const emailVerified = token.email_verified === true;
    if (token.admin === true) {
        return { uid: auth.uid, email };
    }
    if (email &&
        email.toLowerCase() === exports.BOOTSTRAPPED_ADMIN_EMAIL &&
        emailVerified) {
        return { uid: auth.uid, email };
    }
    const adminDoc = await db.collection("admins").doc(auth.uid).get();
    if (adminDoc.exists) {
        return { uid: auth.uid, email };
    }
    throw new https_1.HttpsError("permission-denied", "Administrator privileges required to manage device locks.");
}
async function resetDeviceBindingCore(db, caller, input, nowMsProvider = () => Date.now()) {
    const admin = await assertAdminCaller(db, caller);
    const electionId = input?.electionId;
    const voterUid = input?.voterUid;
    const rawReason = input?.reason;
    if (!isValidEntityId(electionId)) {
        throw new https_1.HttpsError("invalid-argument", "A valid electionId is required.");
    }
    if (typeof voterUid !== "string" ||
        voterUid.trim().length < 1 ||
        voterUid.trim().length > 128) {
        throw new https_1.HttpsError("invalid-argument", "A valid voterUid is required.");
    }
    if (typeof rawReason !== "string") {
        throw new https_1.HttpsError("invalid-argument", "A reason (minimum 10 characters) is required.");
    }
    const trimmedReason = rawReason.trim();
    if (trimmedReason.length < exports.MIN_RESET_REASON_LENGTH) {
        throw new https_1.HttpsError("invalid-argument", `Reason must be at least ${exports.MIN_RESET_REASON_LENGTH} characters.`);
    }
    if (trimmedReason.length > exports.MAX_RESET_REASON_LENGTH) {
        throw new https_1.HttpsError("invalid-argument", `Reason must be ${exports.MAX_RESET_REASON_LENGTH} characters or fewer.`);
    }
    const targetUid = voterUid.trim();
    const claimId = `${electionId}_${targetUid}`;
    const claimRef = db.collection("vote_claims").doc(claimId);
    const locksQuery = db
        .collection("device_locks")
        .where("uid", "==", targetUid)
        .limit(10);
    const recentResetsQuery = db
        .collection("audit_logs")
        .where("eventType", "==", "device_binding_reset");
    return db.runTransaction(async (tx) => {
        const [claimSnap, locksSnap, recentResetsSnap] = await Promise.all([
            tx.get(claimRef),
            tx.get(locksQuery),
            tx.get(recentResetsQuery),
        ]);
        if (!claimSnap.exists) {
            throw new https_1.HttpsError("failed-precondition", "Only voters whose key status is 'voted' can have their device lock removed.");
        }
        const claimData = claimSnap.data() ?? {};
        const claimKeyHash = typeof claimData.keyHash === "string" && claimData.keyHash.length > 0
            ? claimData.keyHash
            : null;
        let votedKeyDoc = null;
        if (claimKeyHash) {
            const candidateKeySnap = await tx.get(db.collection("voter_keys").doc(claimKeyHash));
            if (candidateKeySnap.exists) {
                votedKeyDoc = candidateKeySnap;
            }
        }
        if (!votedKeyDoc) {
            const fallbackKeysSnap = await tx.get(db
                .collection("voter_keys")
                .where("scannedByUid", "==", targetUid)
                .limit(10));
            votedKeyDoc =
                fallbackKeysSnap.docs.find((d) => d.data().electionId === electionId && d.data().status === "voted") ?? null;
        }
        if (!votedKeyDoc) {
            throw new https_1.HttpsError("failed-precondition", "Voter key record not found for this election.");
        }
        const keyData = votedKeyDoc.data() ?? {};
        if (keyData.status !== "voted") {
            throw new https_1.HttpsError("failed-precondition", "Only voters whose key status is 'voted' can have their device lock removed.");
        }
        const electionLocks = locksSnap.docs.filter((d) => d.data().electionId === electionId);
        const keyHashFromKey = typeof keyData.deviceHash === "string" ? keyData.deviceHash : null;
        const hashFromClaim = typeof claimData.deviceHash === "string" ? claimData.deviceHash : null;
        const hashFromLockDoc = electionLocks
            .map((d) => d.data().deviceHash)
            .find((h) => typeof h === "string" && h.length > 0) ?? null;
        const oldDeviceHash = keyHashFromKey || hashFromClaim || hashFromLockDoc;
        // Also probe deterministic lock doc ID if oldDeviceHash is known
        let directLockSnap = null;
        if (isValidDeviceHashHex(oldDeviceHash)) {
            const directLockRef = db
                .collection("device_locks")
                .doc(`${electionId}_${oldDeviceHash}`);
            directLockSnap = await tx.get(directLockRef);
        }
        const hasAnyLockDoc = electionLocks.length > 0 || Boolean(directLockSnap && directLockSnap.exists);
        const alreadyCleared = !hasAnyLockDoc &&
            keyData.deviceHash == null &&
            claimData.deviceHash == null &&
            (keyData.resetPending === true ||
                claimData.resetPending === true ||
                claimData.bindingResetAt != null ||
                keyData.bindingResetAt != null);
        if (alreadyCleared) {
            const existingResetIso = toIsoOrNull(claimData.bindingResetAt) ??
                toIsoOrNull(keyData.bindingResetAt) ??
                new Date(nowMsProvider()).toISOString();
            return {
                ok: true,
                status: "already_reset",
                alreadyReset: true,
                message: "Already reset — awaiting new device.",
                electionId,
                voterUid: targetUid,
                oldDeviceHashPrefix: null,
                bindingResetAt: existingResetIso,
            };
        }
        // Enforce per-admin sliding window rate limit using existing audit_logs (no extra collection)
        const nowMs = nowMsProvider();
        const cutoffMs = nowMs - exports.RATE_LIMIT_WINDOW_MS;
        const recentByAdminCount = recentResetsSnap.docs.filter((docSnap) => {
            const d = docSnap.data();
            if (d.actorUid !== admin.uid)
                return false;
            const logMs = toMillisOrNull(d.createdAt) ?? toMillisOrNull(d.details?.timestamp);
            return logMs !== null && logMs > cutoffMs;
        }).length;
        if (recentByAdminCount >= exports.MAX_RESETS_PER_MINUTE) {
            throw new https_1.HttpsError("resource-exhausted", `Rate limit exceeded: maximum ${exports.MAX_RESETS_PER_MINUTE} device lock removals per minute.`);
        }
        const nowIso = new Date(nowMs).toISOString();
        const oldDeviceHashPrefix = truncateDeviceHash(oldDeviceHash);
        // 1. Delete /device_locks/{electionId}_{oldDeviceHash} and any matching lock docs
        const deletedLockPaths = new Set();
        if (directLockSnap?.exists) {
            deletedLockPaths.add(directLockSnap.ref.path);
            tx.delete(directLockSnap.ref);
        }
        for (const lockDoc of electionLocks) {
            if (!deletedLockPaths.has(lockDoc.ref.path)) {
                deletedLockPaths.add(lockDoc.ref.path);
                tx.delete(lockDoc.ref);
            }
        }
        // 2. Clear deviceHash and mark resetPending on voter_keys while leaving status="voted", receiptCode, votedAt intact
        tx.update(votedKeyDoc.ref, {
            deviceHash: null,
            resetPending: true,
            bindingResetAt: firestore_1.FieldValue.serverTimestamp(),
            bindingResetBy: admin.uid,
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        // 3. Clear deviceHash and mark resetPending on vote_claims while keeping the immutable claim intact
        tx.update(claimRef, {
            deviceHash: null,
            resetPending: true,
            bindingResetAt: firestore_1.FieldValue.serverTimestamp(),
            bindingResetBy: admin.uid,
        });
        // 4. Write audit log entry via existing audit_logs schema
        const logId = `log_${crypto.randomBytes(10).toString("hex")}`;
        tx.set(db.collection("audit_logs").doc(logId), {
            electionId,
            actorType: "admin",
            actorUid: admin.uid,
            eventType: "device_binding_reset",
            details: {
                action: "device_binding_reset",
                adminUid: admin.uid,
                voterUid: targetUid,
                electionId,
                oldDeviceHashPrefix,
                reason: trimmedReason,
                timestamp: nowIso,
            },
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
        return {
            ok: true,
            status: "reset",
            alreadyReset: false,
            message: "Device lock removed. Ballot and voted status remain intact.",
            electionId,
            voterUid: targetUid,
            oldDeviceHashPrefix,
            bindingResetAt: nowIso,
        };
    });
}
async function bindDeviceAfterResetCore(db, caller, input, nowMsProvider = () => Date.now()) {
    if (!caller?.uid) {
        throw new https_1.HttpsError("unauthenticated", "Sign in before binding a replacement device.");
    }
    const electionId = input?.electionId;
    const deviceHash = input?.deviceHash;
    if (!isValidEntityId(electionId)) {
        throw new https_1.HttpsError("invalid-argument", "A valid electionId is required.");
    }
    if (!isValidDeviceHashHex(deviceHash)) {
        throw new https_1.HttpsError("invalid-argument", "A valid 64-character SHA-256 deviceHash is required.");
    }
    const voterUid = caller.uid;
    const claimId = `${electionId}_${voterUid}`;
    const claimRef = db.collection("vote_claims").doc(claimId);
    const targetLockRef = db
        .collection("device_locks")
        .doc(`${electionId}_${deviceHash}`);
    const existingUserLocksQuery = db
        .collection("device_locks")
        .where("uid", "==", voterUid)
        .limit(10);
    return db.runTransaction(async (tx) => {
        const [claimSnap, targetLockSnap, existingUserLocksSnap] = await Promise.all([
            tx.get(claimRef),
            tx.get(targetLockRef),
            tx.get(existingUserLocksQuery),
        ]);
        if (!claimSnap.exists) {
            throw new https_1.HttpsError("failed-precondition", "No voted record found for this account in this election.");
        }
        const claimData = claimSnap.data() ?? {};
        const claimKeyHash = typeof claimData.keyHash === "string" && claimData.keyHash.length > 0
            ? claimData.keyHash
            : null;
        let votedKeyDoc = null;
        if (claimKeyHash) {
            const candidateKeySnap = await tx.get(db.collection("voter_keys").doc(claimKeyHash));
            if (candidateKeySnap.exists) {
                votedKeyDoc = candidateKeySnap;
            }
        }
        if (!votedKeyDoc) {
            const fallbackKeysSnap = await tx.get(db
                .collection("voter_keys")
                .where("scannedByUid", "==", voterUid)
                .limit(10));
            votedKeyDoc =
                fallbackKeysSnap.docs.find((d) => d.data().electionId === electionId && d.data().status === "voted") ?? null;
        }
        if (!votedKeyDoc) {
            throw new https_1.HttpsError("failed-precondition", "No voted record found for this account in this election.");
        }
        const keyData = votedKeyDoc.data() ?? {};
        if (keyData.status !== "voted") {
            throw new https_1.HttpsError("failed-precondition", "Device rebinding is only allowed for voted accounts.");
        }
        const prefix = truncateDeviceHash(deviceHash) ?? deviceHash.slice(0, 8);
        // Check if the target device is already locked to a different voter in this election
        if (targetLockSnap.exists && targetLockSnap.data()?.uid !== voterUid) {
            throw new https_1.HttpsError("already-exists", "This device has already been used to record a ballot by another voter in this election.");
        }
        const isResetPending = keyData.resetPending === true || claimData.resetPending === true;
        // Idempotent if already rebound to this exact device
        if (!isResetPending &&
            targetLockSnap.exists &&
            targetLockSnap.data()?.uid === voterUid &&
            keyData.deviceHash === deviceHash &&
            claimData.deviceHash === deviceHash) {
            return {
                ok: true,
                status: "already_bound",
                electionId,
                voterUid,
                deviceHashPrefix: prefix,
                message: "Replacement device is already bound to this ballot receipt.",
            };
        }
        if (!isResetPending) {
            throw new https_1.HttpsError("failed-precondition", "This voter has already voted on another device and does not have an active reset.");
        }
        // Safety guard: reject if another lock already exists for this voter on a different device in this election
        const conflictingUserLock = existingUserLocksSnap.docs.find((d) => d.data().electionId === electionId && d.id !== targetLockRef.id);
        if (conflictingUserLock) {
            throw new https_1.HttpsError("failed-precondition", "This voter is already bound to another device.");
        }
        const nowIso = new Date(nowMsProvider()).toISOString();
        // 1. Recreate /device_locks/{electionId}_{newDeviceHash}
        tx.set(targetLockRef, {
            electionId,
            uid: voterUid,
            keyHash: votedKeyDoc.id,
            deviceHash,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
        // 2. Bind new deviceHash and clear resetPending without touching status/receipt/ballot
        tx.update(votedKeyDoc.ref, {
            deviceHash,
            resetPending: false,
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        });
        tx.update(claimRef, {
            deviceHash,
            resetPending: false,
        });
        // 3. Audit log entry for replacement device binding
        const logId = `log_${crypto.randomBytes(10).toString("hex")}`;
        tx.set(db.collection("audit_logs").doc(logId), {
            electionId,
            actorType: "voter",
            actorUid: voterUid,
            eventType: "device_rebound_after_reset",
            details: {
                action: "device_rebound_after_reset",
                electionId,
                voterUid,
                newDeviceHashPrefix: prefix,
                timestamp: nowIso,
            },
            createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
        return {
            ok: true,
            status: "bound",
            electionId,
            voterUid,
            deviceHashPrefix: prefix,
            message: "Replacement device bound to your voted ballot receipt.",
        };
    });
}
//# sourceMappingURL=deviceControlService.js.map