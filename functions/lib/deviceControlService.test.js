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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const crypto = __importStar(require("node:crypto"));
const node_test_1 = require("node:test");
const firestore_1 = require("firebase-admin/firestore");
const deviceControlService_1 = require("./deviceControlService");
function sha256(val) {
    return crypto.createHash("sha256").update(val).digest("hex");
}
class InMemoryDocRef {
    store;
    path;
    constructor(store, path) {
        this.store = store;
        this.path = path;
    }
    get id() {
        const parts = this.path.split("/");
        return parts[parts.length - 1];
    }
    async get() {
        const entry = this.store.get(this.path);
        return {
            exists: Boolean(entry),
            id: this.id,
            ref: this,
            data: () => (entry ? structuredClone(entry.data) : undefined),
        };
    }
}
class InMemoryQuery {
    store;
    colName;
    filters;
    limitCount;
    constructor(store, colName, filters = [], limitCount = null) {
        this.store = store;
        this.colName = colName;
        this.filters = filters;
        this.limitCount = limitCount;
    }
    where(field, op, value) {
        strict_1.default.equal(op, "==");
        return new InMemoryQuery(this.store, this.colName, [...this.filters, { field, value }], this.limitCount);
    }
    limit(n) {
        return new InMemoryQuery(this.store, this.colName, this.filters, n);
    }
    async get() {
        const docs = [];
        for (const [docPath, entry] of this.store.entries()) {
            if (!docPath.startsWith(`${this.colName}/`))
                continue;
            const matches = this.filters.every((f) => entry.data[f.field] === f.value);
            if (!matches)
                continue;
            const ref = new InMemoryDocRef(this.store, docPath);
            docs.push({
                id: ref.id,
                exists: true,
                ref,
                data: () => structuredClone(entry.data),
            });
            if (this.limitCount !== null && docs.length >= this.limitCount)
                break;
        }
        return {
            empty: docs.length === 0,
            docs,
        };
    }
}
class InMemoryFirestore {
    store = new Map();
    collection(name) {
        return {
            doc: (id) => new InMemoryDocRef(this.store, `${name}/${id}`),
            where: (field, op, value) => new InMemoryQuery(this.store, name).where(field, op, value),
        };
    }
    async runTransaction(fn) {
        const ops = [];
        const resolveSentinels = (obj) => {
            const out = {};
            for (const [k, v] of Object.entries(obj)) {
                if (v && typeof v === "object" && v.constructor?.name === "ServerTimestampTransform") {
                    out[k] = firestore_1.Timestamp.now();
                }
                else {
                    out[k] = structuredClone(v);
                }
            }
            return out;
        };
        const tx = {
            get: async (target) => target.get(),
            set: (ref, data) => {
                ops.push(() => {
                    this.store.set(ref.path, { data: resolveSentinels(data) });
                });
            },
            update: (ref, data) => {
                ops.push(() => {
                    const existing = this.store.get(ref.path);
                    if (!existing)
                        throw new Error(`Missing doc ${ref.path}`);
                    this.store.set(ref.path, {
                        data: { ...existing.data, ...resolveSentinels(data) },
                    });
                });
            },
            delete: (ref) => {
                ops.push(() => {
                    this.store.delete(ref.path);
                });
            },
        };
        const result = await fn(tx);
        for (const op of ops)
            op();
        return result;
    }
}
function seedVotedVoter(db, opts) {
    const electionId = "elec_1";
    const voterUid = "voter_alice";
    const keyHash = sha256("BOTO-AAAA-BBBB-CCCC");
    const deviceHash = sha256("device_old_1");
    const status = opts?.status ?? "voted";
    db.store.set(`voter_keys/${keyHash}`, {
        data: {
            electionId,
            keyPrefix: "BOTO-AAAA",
            labelOrGroup: "STEM",
            status,
            scannedByUid: voterUid,
            receiptCode: status === "voted" ? "RCPT-12345678" : null,
            votedAt: status === "voted" ? firestore_1.Timestamp.now() : null,
            deviceHash,
        },
    });
    if (status === "voted") {
        db.store.set(`vote_claims/${electionId}_${voterUid}`, {
            data: {
                electionId,
                uid: voterUid,
                keyHash,
                deviceHash,
                createdAt: firestore_1.Timestamp.now(),
            },
        });
        db.store.set(`device_locks/${electionId}_${deviceHash}`, {
            data: {
                electionId,
                uid: voterUid,
                keyHash,
                deviceHash,
                createdAt: firestore_1.Timestamp.now(),
            },
        });
        db.store.set(`ballot_submissions/${electionId}_${voterUid}`, {
            data: {
                electionId,
                entries: [{ positionId: "pos_1", abstain: false, rankedCandidateIds: ["cand_1"] }],
            },
        });
    }
    return { electionId, voterUid, keyHash, deviceHash };
}
const adminCaller = {
    uid: "admin_uid",
    token: { email: deviceControlService_1.BOOTSTRAPPED_ADMIN_EMAIL, email_verified: true },
};
const voterCaller = {
    uid: "voter_alice",
    token: { email: "alice@example.com", email_verified: true },
};
(0, node_test_1.test)("resetDeviceBinding rejects non-admin callers and short reasons", async () => {
    const db = new InMemoryFirestore();
    const { electionId, voterUid } = seedVotedVoter(db);
    await strict_1.default.rejects(() => (0, deviceControlService_1.resetDeviceBindingCore)(db, voterCaller, {
        electionId,
        voterUid,
        reason: "Phone lost during election day",
    }), (err) => err.code === "permission-denied");
    await strict_1.default.rejects(() => (0, deviceControlService_1.resetDeviceBindingCore)(db, adminCaller, {
        electionId,
        voterUid,
        reason: "too short",
    }), (err) => err.code === "invalid-argument");
});
(0, node_test_1.test)("resetDeviceBinding rejects non-voted keys", async () => {
    const db = new InMemoryFirestore();
    const { electionId, voterUid } = seedVotedVoter(db, { status: "scanned" });
    await strict_1.default.rejects(() => (0, deviceControlService_1.resetDeviceBindingCore)(db, adminCaller, {
        electionId,
        voterUid,
        reason: "Voter lost phone before casting",
    }), (err) => err.code === "failed-precondition");
});
(0, node_test_1.test)("resetDeviceBinding removes lock, marks resetPending, writes single audit log, and is idempotent", async () => {
    const db = new InMemoryFirestore();
    const { electionId, voterUid, keyHash, deviceHash } = seedVotedVoter(db);
    const first = await (0, deviceControlService_1.resetDeviceBindingCore)(db, adminCaller, {
        electionId,
        voterUid,
        reason: "Voter replaced broken phone at desk",
    });
    strict_1.default.equal(first.status, "reset");
    strict_1.default.equal(first.alreadyReset, false);
    strict_1.default.equal(first.oldDeviceHashPrefix, deviceHash.slice(0, 8));
    strict_1.default.equal(db.store.has(`device_locks/${electionId}_${deviceHash}`), false);
    const keyAfter = db.store.get(`voter_keys/${keyHash}`).data;
    strict_1.default.equal(keyAfter.status, "voted");
    strict_1.default.equal(keyAfter.deviceHash, null);
    strict_1.default.equal(keyAfter.resetPending, true);
    strict_1.default.equal(keyAfter.receiptCode, "RCPT-12345678");
    const claimAfter = db.store.get(`vote_claims/${electionId}_${voterUid}`).data;
    strict_1.default.equal(claimAfter.deviceHash, null);
    strict_1.default.equal(claimAfter.resetPending, true);
    strict_1.default.equal(db.store.has(`ballot_submissions/${electionId}_${voterUid}`), true);
    const logsAfterFirst = Array.from(db.store.keys()).filter((k) => k.startsWith("audit_logs/"));
    strict_1.default.equal(logsAfterFirst.length, 1);
    // Second call returns already_reset and creates no duplicate log
    const second = await (0, deviceControlService_1.resetDeviceBindingCore)(db, adminCaller, {
        electionId,
        voterUid,
        reason: "Duplicate click from admin console",
    });
    strict_1.default.equal(second.status, "already_reset");
    strict_1.default.equal(second.alreadyReset, true);
    const logsAfterSecond = Array.from(db.store.keys()).filter((k) => k.startsWith("audit_logs/"));
    strict_1.default.equal(logsAfterSecond.length, 1);
});
(0, node_test_1.test)("bindDeviceAfterReset binds new device only when resetPending == true and blocks other voter device conflict", async () => {
    const db = new InMemoryFirestore();
    const { electionId, voterUid, keyHash, deviceHash: oldHash } = seedVotedVoter(db);
    const newHash = sha256("device_new_2");
    // Cannot bind while resetPending is false
    await strict_1.default.rejects(() => (0, deviceControlService_1.bindDeviceAfterResetCore)(db, voterCaller, {
        electionId,
        deviceHash: newHash,
    }), (err) => err.code === "failed-precondition");
    await (0, deviceControlService_1.resetDeviceBindingCore)(db, adminCaller, {
        electionId,
        voterUid,
        reason: "Voter lost phone and requested replacement",
    });
    // Successful rebind on replacement device
    const bound = await (0, deviceControlService_1.bindDeviceAfterResetCore)(db, voterCaller, { electionId, deviceHash: newHash });
    strict_1.default.equal(bound.status, "bound");
    strict_1.default.equal(bound.deviceHashPrefix, newHash.slice(0, 8));
    strict_1.default.equal(db.store.has(`device_locks/${electionId}_${newHash}`), true);
    strict_1.default.equal(db.store.has(`device_locks/${electionId}_${oldHash}`), false);
    const keyAfter = db.store.get(`voter_keys/${keyHash}`).data;
    strict_1.default.equal(keyAfter.status, "voted");
    strict_1.default.equal(keyAfter.deviceHash, newHash);
    strict_1.default.equal(keyAfter.resetPending, false);
    // Calling again from a third device after binding fails
    const thirdHash = sha256("device_third_3");
    await strict_1.default.rejects(() => (0, deviceControlService_1.bindDeviceAfterResetCore)(db, voterCaller, {
        electionId,
        deviceHash: thirdHash,
    }), (err) => err.code === "failed-precondition");
});
(0, node_test_1.test)("resetDeviceBinding enforces per-admin rate limit via audit_logs", async () => {
    const db = new InMemoryFirestore();
    const { electionId, voterUid } = seedVotedVoter(db);
    const now = 1_700_000_000_000;
    for (let i = 0; i < deviceControlService_1.MAX_RESETS_PER_MINUTE; i++) {
        db.store.set(`audit_logs/seed_${i}`, {
            data: {
                electionId,
                actorType: "admin",
                actorUid: adminCaller.uid,
                eventType: "device_binding_reset",
                details: { timestamp: new Date(now - 5_000).toISOString() },
                createdAt: firestore_1.Timestamp.fromMillis(now - 5_000),
            },
        });
    }
    await strict_1.default.rejects(() => (0, deviceControlService_1.resetDeviceBindingCore)(db, adminCaller, {
        electionId,
        voterUid,
        reason: "Testing rate limit protection threshold",
    }, () => now), (err) => err.code === "resource-exhausted");
});
//# sourceMappingURL=deviceControlService.test.js.map