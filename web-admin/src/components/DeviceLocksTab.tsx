import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  Search,
  Smartphone,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import {
  clearAllDeviceLocksSpark,
  formatFirebaseError,
  maskEmail,
  maskVoterKey,
  resetDeviceBindingSpark,
} from "../lib/firebase";
import type {
  DeviceLockRecord,
  Election,
  VoterKeyRecord,
} from "../types/election";

interface DeviceLocksTabProps {
  elections: Election[];
  election: Election | null;
  onSelectElection: (electionId: string) => void;
  voterKeys: VoterKeyRecord[];
  deviceLocks: DeviceLockRecord[];
  loading: boolean;
  loadError: string | null;
  onRefresh: () => Promise<void> | void;
}

type LockFilterStatus = "all" | "locked" | "reset";

interface DeviceLockRow {
  voterUid: string;
  keyId: string;
  keyPrefix: string;
  labelOrGroup: string;
  voterName: string | null;
  voterEmail: string | null;
  keyStatus: "voted";
  rawDeviceHash: string | null;
  deviceHashPrefix: string | null;
  lockStatus: "locked" | "reset";
  lockedAt: string | null;
  lastResetAt: string | null;
}

export const DeviceLocksTab: React.FC<DeviceLocksTabProps> = ({
  elections,
  election,
  onSelectElection,
  voterKeys,
  deviceLocks,
  loading,
  loadError,
  onRefresh,
}) => {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<LockFilterStatus>("all");
  const [optimisticResets, setOptimisticResets] = useState<
    Record<string, { resetAt: string }>
  >({});

  const [selectedRow, setSelectedRow] = useState<DeviceLockRow | null>(null);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [showClearAllModal, setShowClearAllModal] = useState(false);
  const [clearAllReason, setClearAllReason] = useState("");
  const [clearingAll, setClearingAll] = useState(false);
  const [clearAllError, setClearAllError] = useState<string | null>(null);

  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    setOptimisticResets({});
    setSelectedRow(null);
    setReason("");
    setModalError(null);
    setShowClearAllModal(false);
    setClearAllReason("");
    setClearAllError(null);
  }, [election?.id]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!selectedRow && !showClearAllModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (selectedRow && !submitting) {
        setSelectedRow(null);
        setReason("");
        setModalError(null);
      }
      if (showClearAllModal && !clearingAll) {
        setShowClearAllModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedRow, submitting, showClearAllModal, clearingAll]);

  const rows = useMemo<DeviceLockRow[]>(() => {
    if (!election) return [];

    const lockByUid = new Map<string, DeviceLockRecord>();
    for (const lock of deviceLocks) {
      if (lock.uid) {
        lockByUid.set(lock.uid, lock);
      }
    }

    const result: DeviceLockRow[] = [];
    for (const key of voterKeys) {
      if (key.status !== "voted" || !key.scanned_by_uid) continue;

      const uid = key.scanned_by_uid;
      const lock = lockByUid.get(uid);
      const optimistic = optimisticResets[`${election.id}:${uid}`];

      const rawHash = lock?.device_hash || key.device_hash;
      const isReset =
        Boolean(optimistic) ||
        (key.reset_pending && !lock && !key.device_hash) ||
        (!lock && !key.device_hash && Boolean(key.binding_reset_at));

      if (!rawHash && !isReset) continue;

      result.push({
        voterUid: uid,
        keyId: key.id,
        keyPrefix: key.key_prefix,
        labelOrGroup: key.label_or_group,
        voterName: key.voter_name,
        voterEmail: key.voter_email,
        keyStatus: "voted",
        rawDeviceHash: isReset || !rawHash ? null : rawHash,
        deviceHashPrefix: isReset || !rawHash ? null : rawHash.slice(0, 8),
        lockStatus: isReset ? "reset" : "locked",
        lockedAt: lock?.created_at ?? key.voted_at,
        lastResetAt: optimistic?.resetAt ?? key.binding_reset_at,
      });
    }

    return result.sort((a, b) => {
      if (a.lockStatus !== b.lockStatus) {
        return a.lockStatus === "locked" ? -1 : 1;
      }
      return (b.lockedAt ?? "").localeCompare(a.lockedAt ?? "");
    });
  }, [election, voterKeys, deviceLocks, optimisticResets]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== "all" && row.lockStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        maskVoterKey(row.keyPrefix).toLowerCase().includes(q) ||
        row.keyPrefix.toLowerCase().includes(q) ||
        (row.voterEmail ? maskEmail(row.voterEmail).toLowerCase().includes(q) : false) ||
        row.voterUid.toLowerCase().includes(q) ||
        row.labelOrGroup.toLowerCase().includes(q) ||
        (row.deviceHashPrefix ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter]);

  const lockedCount = rows.filter((r) => r.lockStatus === "locked").length;
  const resetCount = rows.filter((r) => r.lockStatus === "reset").length;

  if (!election) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-[#111114] dark:text-zinc-400">
        Select or create an election first to view and manage voter device locks.
      </div>
    );
  }

  const openConfirmModal = (row: DeviceLockRow) => {
    setSelectedRow(row);
    setReason("");
    setModalError(null);
  };

  const closeConfirmModal = () => {
    if (submitting) return;
    setSelectedRow(null);
    setReason("");
    setModalError(null);
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRow || !election || submitting) return;

    const trimmed = reason.trim();
    if (trimmed.length < 10) {
      setModalError("Please enter a reason of at least 10 characters.");
      return;
    }

    setSubmitting(true);
    setModalError(null);
    try {
      const res = await resetDeviceBindingSpark({
        electionId: election.id,
        voterUid: selectedRow.voterUid,
        keyId: selectedRow.keyId,
        knownDeviceHash: selectedRow.rawDeviceHash,
        reason: trimmed,
      });
      setOptimisticResets((prev) => ({
        ...prev,
        [`${election.id}:${selectedRow.voterUid}`]: {
          resetAt: res.bindingResetAt || new Date().toISOString(),
        },
      }));
      setSelectedRow(null);
      setReason("");
      setToast({
        type: "success",
        message: res.alreadyReset
          ? "Device lock was already removed — awaiting new device."
          : "Device lock removed. Voter can now sign in on a replacement device to view their receipt.",
      });
      await onRefresh();
    } catch (err) {
      const realError = formatFirebaseError(err, "Failed to remove device lock.");
      setModalError(realError);
      setToast({
        type: "error",
        message: realError,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmClearAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!election || clearingAll) return;
    const trimmed = clearAllReason.trim();
    if (trimmed.length < 10) {
      setClearAllError("Please enter a reason of at least 10 characters.");
      return;
    }
    setClearingAll(true);
    setClearAllError(null);
    try {
      const res = await clearAllDeviceLocksSpark({
        electionId: election.id,
        reason: trimmed,
      });
      setShowClearAllModal(false);
      setClearAllReason("");
      setToast({
        type: "success",
        message: `Cleared ${res.count} device lock(s). All voted voters can now sign in on replacement devices.`,
      });
      await onRefresh();
    } catch (err) {
      const realError = formatFirebaseError(err, "Failed to clear all device locks.");
      setClearAllError(realError);
      setToast({
        type: "error",
        message: realError,
      });
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="space-y-6">
      {toast && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
            toast.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200"
              : "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-200"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {toast.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            )}
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {loadError && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>{loadError}</span>
        </div>
      )}

      <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-[#111114]">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                <Smartphone className="h-4 w-4" />
              </div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                Device Locks ({rows.length})
              </h3>
            </div>
            <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              Voted voters bound to a device in{" "}
              <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                {election.title}
              </span>
              . Removing a lock preserves their ballot and receipt while allowing sign-in on a replacement device.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 font-mono font-semibold text-amber-800 tabular-nums dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-300">
              <Lock className="h-3.5 w-3.5" /> {lockedCount} Locked
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-100 px-3 py-1 font-mono font-semibold text-zinc-700 tabular-nums dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
              <Unlock className="h-3.5 w-3.5" /> {resetCount} Awaiting New Device
            </span>
            {lockedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowClearAllModal(true);
                  setClearAllReason("");
                  setClearAllError(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 font-semibold text-red-700 hover:bg-red-100 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear All Device Locks
              </button>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            {elections.length > 0 && (
              <select
                value={election.id}
                onChange={(e) => onSelectElection(e.target.value)}
                aria-label="Filter device locks by election"
                className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-800 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-300"
              >
                {elections.map((el) => (
                  <option key={el.id} value={el.id}>
                    {el.title} ({el.status})
                  </option>
                ))}
              </select>
            )}

            <div className="relative min-w-[220px] flex-1 sm:flex-initial">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search voter key, email, UID, group..."
                className="w-full rounded-xl border border-zinc-300 py-2 pl-9 pr-3 text-xs focus:border-zinc-900 focus:outline-none sm:w-64 dark:border-zinc-700 dark:focus:border-zinc-300"
              />
            </div>
          </div>

          <div className="flex flex-wrap rounded-xl border border-zinc-200 bg-zinc-100/70 p-1 dark:border-zinc-800 dark:bg-zinc-900">
            {(
              [
                ["all", "All"],
                ["locked", "Locked"],
                ["reset", "Reset - awaiting new device"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setStatusFilter(value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === value
                    ? "boto-pill-active"
                    : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          {loading ? (
            <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Loading device locks...
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <th className="py-2.5 pr-4">Voter Key</th>
                  <th className="py-2.5 pr-4">Key Status</th>
                  <th className="py-2.5 pr-4">Device Hash</th>
                  <th className="py-2.5 pr-4">Lock Status</th>
                  <th className="py-2.5 pr-4">Locked At</th>
                  <th className="py-2.5 pr-4">Last Reset</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/80">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm text-zinc-400 dark:text-zinc-500">
                      {rows.length === 0
                        ? "No voted voters with device locks found for this election."
                        : "No device lock records match your current filters."}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr
                      key={`${row.voterUid}-${row.keyId}`}
                      className="transition hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                    >
                      <td className="py-3 pr-4">
                        <div className="font-mono font-semibold text-zinc-950 tabular-nums dark:text-zinc-50">
                          {maskVoterKey(row.keyPrefix)}
                        </div>
                        <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                          {row.voterEmail ? (
                            <>
                              <span className="font-mono">{maskEmail(row.voterEmail)}</span>
                              {" · "}
                            </>
                          ) : null}
                          <span>{row.labelOrGroup}</span>
                          {" · "}
                          <span className="font-mono">{row.voterUid.slice(0, 10)}…</span>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <span className="inline-block rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold capitalize text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300">
                          {row.keyStatus}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                        {row.deviceHashPrefix ? (
                          <span className="rounded-md border border-zinc-200 bg-zinc-100 px-2 py-1 font-semibold text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                            {row.deviceHashPrefix}
                          </span>
                        ) : (
                          <span className="text-zinc-400 dark:text-zinc-500">Cleared</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {row.lockStatus === "locked" ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-300">
                            <Lock className="h-3 w-3" /> Locked
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                            <Unlock className="h-3 w-3" /> Reset - awaiting new device
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-zinc-500 whitespace-nowrap dark:text-zinc-400">
                        {row.lockedAt ? new Date(row.lockedAt).toLocaleString() : "—"}
                      </td>
                      <td className="py-3 pr-4 text-xs text-zinc-500 whitespace-nowrap dark:text-zinc-400">
                        {row.lastResetAt ? new Date(row.lastResetAt).toLocaleString() : "—"}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        {row.lockStatus === "locked" ? (
                          <button
                            type="button"
                            onClick={() => openConfirmModal(row)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
                          >
                            <Unlock className="h-3.5 w-3.5" /> Remove Lock
                          </button>
                        ) : (
                          <span className="text-xs font-medium text-zinc-400 dark:text-zinc-500">
                            Awaiting sign-in
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {selectedRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-lock-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeConfirmModal();
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#111114]">
            <div className="flex items-center justify-between border-b border-zinc-200/80 px-6 py-4 dark:border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl border border-red-200 bg-red-50 p-2 text-red-600 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-400">
                  <Unlock className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="remove-lock-title"
                    className="text-base font-bold text-zinc-950 dark:text-zinc-50"
                  >
                    Remove Device Lock
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Re-enable replacement device access
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeConfirmModal}
                disabled={submitting}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-50 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                aria-label="Close dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmReset} className="space-y-4 p-6">
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
                <strong>Important:</strong> Ballot and voted status stay intact. Only the device binding is removed.
              </div>

              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/70">
                <div className="flex justify-between gap-3">
                  <span className="text-zinc-500 dark:text-zinc-400">Voter Key</span>
                  <span className="text-right font-mono font-semibold text-zinc-950 tabular-nums dark:text-zinc-100">
                    {maskVoterKey(selectedRow.keyPrefix)}
                  </span>
                </div>
                {selectedRow.voterEmail && (
                  <div className="flex justify-between gap-3">
                    <span className="text-zinc-500 dark:text-zinc-400">Email</span>
                    <span className="text-right font-mono text-zinc-700 dark:text-zinc-300">
                      {maskEmail(selectedRow.voterEmail)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span className="text-zinc-500 dark:text-zinc-400">Group</span>
                  <span className="text-right font-medium text-zinc-800 dark:text-zinc-200">
                    {selectedRow.labelOrGroup}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-zinc-500 dark:text-zinc-400">Election</span>
                  <span className="text-right font-semibold text-zinc-800 dark:text-zinc-200">
                    {election.title}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-zinc-500 dark:text-zinc-400">Device Hash</span>
                  <span className="font-mono font-semibold text-zinc-950 dark:text-zinc-100">
                    {selectedRow.deviceHashPrefix ?? "—"}
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reset-reason"
                  className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300"
                >
                  Audit Reason <span className="text-red-600 dark:text-red-400">*</span> (min 10 characters)
                </label>
                <textarea
                  id="reset-reason"
                  rows={3}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={submitting}
                  placeholder="e.g., Voter replaced lost phone at precinct help desk after ID check"
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-100 dark:focus:border-zinc-300"
                />
                <div className="mt-1 flex justify-between text-[11px] text-zinc-400 dark:text-zinc-500">
                  <span>Recorded permanently in audit_logs</span>
                  <span className="font-mono tabular-nums">{reason.trim().length}/10 min chars</span>
                </div>
              </div>

              {modalError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
                  {modalError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeConfirmModal}
                  disabled={submitting}
                  className="rounded-xl border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || reason.trim().length < 10}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  {submitting ? "Removing Lock..." : "Confirm Remove Lock"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showClearAllModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-all-locks-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !clearingAll) {
              setShowClearAllModal(false);
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#111114]">
            <div className="flex items-center justify-between border-b border-zinc-200/80 px-6 py-4 dark:border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl border border-red-200 bg-red-50 p-2 text-red-600 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-400">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="clear-all-locks-title"
                    className="text-base font-bold text-zinc-950 dark:text-zinc-50"
                  >
                    Clear All Device Locks
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Reset all {lockedCount} locked voters in this election
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!clearingAll) setShowClearAllModal(false);
                }}
                disabled={clearingAll}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-50 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                aria-label="Close dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmClearAll} className="space-y-4 p-6">
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
                <strong>Warning:</strong> This will remove all device locks ({lockedCount}) in{" "}
                <span className="font-semibold">{election.title}</span>. All voted voters will be able to sign in on replacement devices. Their recorded ballots, rankings, and receipts remain completely intact.
              </div>

              <div>
                <label
                  htmlFor="clear-all-reason"
                  className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300"
                >
                  Audit Reason <span className="text-red-600 dark:text-red-400">*</span> (min 10 characters)
                </label>
                <textarea
                  id="clear-all-reason"
                  rows={3}
                  required
                  value={clearAllReason}
                  onChange={(e) => setClearAllReason(e.target.value)}
                  disabled={clearingAll}
                  placeholder="e.g., Administrator resetting test locks for a fresh staging verification"
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-100 dark:focus:border-zinc-300"
                />
                <div className="mt-1 flex justify-between text-[11px] text-zinc-400 dark:text-zinc-500">
                  <span>Recorded permanently in audit_logs</span>
                  <span className="font-mono tabular-nums">{clearAllReason.trim().length}/10 min chars</span>
                </div>
              </div>

              {clearAllError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
                  {clearAllError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowClearAllModal(false)}
                  disabled={clearingAll}
                  className="rounded-xl border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={clearingAll || clearAllReason.trim().length < 10}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {clearingAll ? "Clearing Locks..." : `Clear All (${lockedCount}) Locks`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
