import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { test } from "node:test";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  MAX_RESETS_PER_MINUTE,
  bindDeviceAfterResetCore,
  resetDeviceBindingCore,
  type CallerAuthContext,
} from "./deviceControlService";

function sha256(val: string): string {
  return crypto.createHash("sha256").update(val).digest("hex");
}

interface StoredDoc {
  data: Record<string, unknown>;
}

class InMemoryDocRef {
  constructor(
    private readonly store: Map<string, StoredDoc>,
    public readonly path: string,
  ) {}

  get id(): string {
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
  constructor(
    private readonly store: Map<string, StoredDoc>,
    private readonly colName: string,
    private readonly filters: Array<{ field: string; value: unknown }> = [],
    private readonly limitCount: number | null = null,
  ) {}

  where(field: string, op: string, value: unknown): InMemoryQuery {
    assert.equal(op, "==");
    return new InMemoryQuery(
      this.store,
      this.colName,
      [...this.filters, { field, value }],
      this.limitCount,
    );
  }

  limit(n: number): InMemoryQuery {
    return new InMemoryQuery(this.store, this.colName, this.filters, n);
  }

  async get() {
    const docs: Array<{
      id: string;
      exists: true;
      ref: InMemoryDocRef;
      data: () => Record<string, unknown>;
    }> = [];
    for (const [docPath, entry] of this.store.entries()) {
      if (!docPath.startsWith(`${this.colName}/`)) continue;
      const matches = this.filters.every((f) => entry.data[f.field] === f.value);
      if (!matches) continue;
      const ref = new InMemoryDocRef(this.store, docPath);
      docs.push({
        id: ref.id,
        exists: true,
        ref,
        data: () => structuredClone(entry.data),
      });
      if (this.limitCount !== null && docs.length >= this.limitCount) break;
    }
    return {
      empty: docs.length === 0,
      docs,
    };
  }
}

class InMemoryFirestore {
  public readonly store = new Map<string, StoredDoc>();

  collection(name: string) {
    return {
      doc: (id: string) => new InMemoryDocRef(this.store, `${name}/${id}`),
      where: (field: string, op: string, value: unknown) =>
        new InMemoryQuery(this.store, name).where(field, op, value),
    };
  }

  async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    const ops: Array<() => void> = [];
    const resolveSentinels = (obj: Record<string, unknown>): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (v && typeof v === "object" && v.constructor?.name === "ServerTimestampTransform") {
          out[k] = Timestamp.now();
        } else {
          out[k] = structuredClone(v);
        }
      }
      return out;
    };

    const tx = {
      get: async (target: InMemoryDocRef | InMemoryQuery) => target.get(),
      set: (ref: InMemoryDocRef, data: Record<string, unknown>) => {
        ops.push(() => {
          this.store.set(ref.path, { data: resolveSentinels(data) });
        });
      },
      update: (ref: InMemoryDocRef, data: Record<string, unknown>) => {
        ops.push(() => {
          const existing = this.store.get(ref.path);
          if (!existing) throw new Error(`Missing doc ${ref.path}`);
          this.store.set(ref.path, {
            data: { ...existing.data, ...resolveSentinels(data) },
          });
        });
      },
      delete: (ref: InMemoryDocRef) => {
        ops.push(() => {
          this.store.delete(ref.path);
        });
      },
    };

    const result = await fn(tx);
    for (const op of ops) op();
    return result;
  }
}

function seedVotedVoter(db: InMemoryFirestore, opts?: { status?: string }) {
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
      votedAt: status === "voted" ? Timestamp.now() : null,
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
        createdAt: Timestamp.now(),
      },
    });
    db.store.set(`device_locks/${electionId}_${deviceHash}`, {
      data: {
        electionId,
        uid: voterUid,
        keyHash,
        deviceHash,
        createdAt: Timestamp.now(),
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

const adminCaller: CallerAuthContext = {
  uid: "admin_uid",
  token: { email: BOOTSTRAPPED_ADMIN_EMAIL, email_verified: true },
};

const voterCaller: CallerAuthContext = {
  uid: "voter_alice",
  token: { email: "alice@example.com", email_verified: true },
};

test("resetDeviceBinding rejects non-admin callers and short reasons", async () => {
  const db = new InMemoryFirestore();
  const { electionId, voterUid } = seedVotedVoter(db);

  await assert.rejects(
    () =>
      resetDeviceBindingCore(db as unknown as Firestore, voterCaller, {
        electionId,
        voterUid,
        reason: "Phone lost during election day",
      }),
    (err: unknown) => (err as { code?: string }).code === "permission-denied",
  );

  await assert.rejects(
    () =>
      resetDeviceBindingCore(db as unknown as Firestore, adminCaller, {
        electionId,
        voterUid,
        reason: "too short",
      }),
    (err: unknown) => (err as { code?: string }).code === "invalid-argument",
  );
});

test("resetDeviceBinding rejects non-voted keys", async () => {
  const db = new InMemoryFirestore();
  const { electionId, voterUid } = seedVotedVoter(db, { status: "scanned" });

  await assert.rejects(
    () =>
      resetDeviceBindingCore(db as unknown as Firestore, adminCaller, {
        electionId,
        voterUid,
        reason: "Voter lost phone before casting",
      }),
    (err: unknown) => (err as { code?: string }).code === "failed-precondition",
  );
});

test("resetDeviceBinding removes lock, marks resetPending, writes single audit log, and is idempotent", async () => {
  const db = new InMemoryFirestore();
  const { electionId, voterUid, keyHash, deviceHash } = seedVotedVoter(db);

  const first = await resetDeviceBindingCore(
    db as unknown as Firestore,
    adminCaller,
    {
      electionId,
      voterUid,
      reason: "Voter replaced broken phone at desk",
    },
  );
  assert.equal(first.status, "reset");
  assert.equal(first.alreadyReset, false);
  assert.equal(first.oldDeviceHashPrefix, deviceHash.slice(0, 8));

  assert.equal(db.store.has(`device_locks/${electionId}_${deviceHash}`), false);
  const keyAfter = db.store.get(`voter_keys/${keyHash}`)!.data;
  assert.equal(keyAfter.status, "voted");
  assert.equal(keyAfter.deviceHash, null);
  assert.equal(keyAfter.resetPending, true);
  assert.equal(keyAfter.receiptCode, "RCPT-12345678");

  const claimAfter = db.store.get(`vote_claims/${electionId}_${voterUid}`)!.data;
  assert.equal(claimAfter.deviceHash, null);
  assert.equal(claimAfter.resetPending, true);

  assert.equal(db.store.has(`ballot_submissions/${electionId}_${voterUid}`), true);

  const logsAfterFirst = Array.from(db.store.keys()).filter((k) =>
    k.startsWith("audit_logs/"),
  );
  assert.equal(logsAfterFirst.length, 1);

  // Second call returns already_reset and creates no duplicate log
  const second = await resetDeviceBindingCore(
    db as unknown as Firestore,
    adminCaller,
    {
      electionId,
      voterUid,
      reason: "Duplicate click from admin console",
    },
  );
  assert.equal(second.status, "already_reset");
  assert.equal(second.alreadyReset, true);
  const logsAfterSecond = Array.from(db.store.keys()).filter((k) =>
    k.startsWith("audit_logs/"),
  );
  assert.equal(logsAfterSecond.length, 1);
});

test("bindDeviceAfterReset binds new device only when resetPending == true and blocks other voter device conflict", async () => {
  const db = new InMemoryFirestore();
  const { electionId, voterUid, keyHash, deviceHash: oldHash } = seedVotedVoter(db);
  const newHash = sha256("device_new_2");

  // Cannot bind while resetPending is false
  await assert.rejects(
    () =>
      bindDeviceAfterResetCore(db as unknown as Firestore, voterCaller, {
        electionId,
        deviceHash: newHash,
      }),
    (err: unknown) => (err as { code?: string }).code === "failed-precondition",
  );

  await resetDeviceBindingCore(db as unknown as Firestore, adminCaller, {
    electionId,
    voterUid,
    reason: "Voter lost phone and requested replacement",
  });

  // Successful rebind on replacement device
  const bound = await bindDeviceAfterResetCore(
    db as unknown as Firestore,
    voterCaller,
    { electionId, deviceHash: newHash },
  );
  assert.equal(bound.status, "bound");
  assert.equal(bound.deviceHashPrefix, newHash.slice(0, 8));

  assert.equal(db.store.has(`device_locks/${electionId}_${newHash}`), true);
  assert.equal(db.store.has(`device_locks/${electionId}_${oldHash}`), false);
  const keyAfter = db.store.get(`voter_keys/${keyHash}`)!.data;
  assert.equal(keyAfter.status, "voted");
  assert.equal(keyAfter.deviceHash, newHash);
  assert.equal(keyAfter.resetPending, false);

  // Calling again from a third device after binding fails
  const thirdHash = sha256("device_third_3");
  await assert.rejects(
    () =>
      bindDeviceAfterResetCore(db as unknown as Firestore, voterCaller, {
        electionId,
        deviceHash: thirdHash,
      }),
    (err: unknown) => (err as { code?: string }).code === "failed-precondition",
  );
});

test("resetDeviceBinding enforces per-admin rate limit via audit_logs", async () => {
  const db = new InMemoryFirestore();
  const { electionId, voterUid } = seedVotedVoter(db);
  const now = 1_700_000_000_000;

  for (let i = 0; i < MAX_RESETS_PER_MINUTE; i++) {
    db.store.set(`audit_logs/seed_${i}`, {
      data: {
        electionId,
        actorType: "admin",
        actorUid: adminCaller.uid,
        eventType: "device_binding_reset",
        details: { timestamp: new Date(now - 5_000).toISOString() },
        createdAt: Timestamp.fromMillis(now - 5_000),
      },
    });
  }

  await assert.rejects(
    () =>
      resetDeviceBindingCore(
        db as unknown as Firestore,
        adminCaller,
        {
          electionId,
          voterUid,
          reason: "Testing rate limit protection threshold",
        },
        () => now,
      ),
    (err: unknown) => (err as { code?: string }).code === "resource-exhausted",
  );
});
