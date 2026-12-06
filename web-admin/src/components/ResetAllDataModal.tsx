import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  formatFirebaseError,
  inspectWipeInventorySpark,
  wipeAllElectionDataSpark,
  type WipeInventory,
} from "../lib/firebase";

const CONFIRM_PHRASE = "WIPE ALL DATA";

interface ResetAllDataModalProps {
  onClose: () => void;
  onWiped: () => Promise<void> | void;
}

export const ResetAllDataModal: React.FC<ResetAllDataModalProps> = ({
  onClose,
  onWiped,
}) => {
  const [inventory, setInventory] = useState<WipeInventory | null>(null);
  const [loadingInventory, setLoadingInventory] = useState(true);
  const [acknowledged, setAcknowledged] = useState(false);
  const [confirmInput, setConfirmInput] = useState("");
  const [wiping, setWiping] = useState(false);
  const [progressStage, setProgressStage] = useState<string>("");
  const [completedSummary, setCompletedSummary] = useState<WipeInventory | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadInventory = useCallback(async () => {
    setLoadingInventory(true);
    setError(null);
    try {
      const counts = await inspectWipeInventorySpark();
      setInventory(counts);
    } catch (err) {
      setError(formatFirebaseError(err, "Unable to scan Firestore collections."));
    } finally {
      setLoadingInventory(false);
    }
  }, []);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !wiping) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, wiping]);

  const canConfirmWipe =
    !loadingInventory &&
    !wiping &&
    !completedSummary &&
    Boolean(inventory && inventory.totalDocs > 0) &&
    acknowledged &&
    confirmInput.trim() === CONFIRM_PHRASE;

  const handleWipe = async () => {
    if (!canConfirmWipe) return;
    setWiping(true);
    setError(null);
    setProgressStage("Starting database reset…");
    try {
      const summary = await wipeAllElectionDataSpark((stage) => {
        setProgressStage(stage);
      });
      setCompletedSummary(summary);
      setInventory({
        elections: 0,
        subcollectionDocs: 0,
        voterKeys: 0,
        ballots: 0,
        voteClaims: 0,
        deviceLocks: 0,
        deviceHolds: 0,
        auditLogs: 0,
        totalDocs: 0,
      });
      await onWiped();
    } catch (err) {
      setError(
        formatFirebaseError(
          err,
          "Wipe stopped partway due to an error. You can safely retry to finish clearing remaining records.",
        ),
      );
      await loadInventory();
    } finally {
      setWiping(false);
      setProgressStage("");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-all-data-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !wiping) onClose();
      }}
    >
      <div className="boto-surface flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200/60 px-7 py-5 dark:border-white/[0.06]">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-500/12 text-red-600 dark:bg-red-500/15 dark:text-red-400">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="reset-all-data-title"
                className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50"
              >
                Reset All Election Data
              </h2>
              <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                Permanent fresh start for elections, QR passes, ballots, locks, and logs
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={wiping}
            className="rounded-lg p-2 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-40 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
            aria-label="Close reset data modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-7 py-6">
          {completedSummary ? (
            <div className="space-y-5">
              <div className="rounded-2xl bg-emerald-500/10 p-5 dark:bg-emerald-500/12">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <h3 className="text-sm font-semibold text-emerald-950 dark:text-emerald-200">
                      Fresh Start Complete
                    </h3>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-emerald-800 dark:text-emerald-300">
                      Permanently deleted{" "}
                      <span className="font-mono font-bold tabular-nums">
                        {completedSummary.totalDocs}
                      </span>{" "}
                      documents across all election collections. Your admin accounts were preserved, and Android voter devices are now unlocked for your next election.
                    </p>
                  </div>
                </div>
              </div>

              <InventoryGrid inventory={completedSummary} label="Deleted Records Summary" />
            </div>
          ) : (
            <>
              <div className="flex items-start gap-3 rounded-xl bg-emerald-500/10 px-4 py-3 text-[13px] leading-relaxed text-emerald-900 dark:bg-emerald-500/12 dark:text-emerald-200">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  <span className="font-semibold">Admin accounts are preserved.</span>{" "}
                  Your authorized commissioner access stays intact after the reset.
                </span>
              </div>

              {error && (
                <div className="flex items-start justify-between gap-3 rounded-xl bg-red-500/10 px-4 py-3 text-[13px] text-red-800 dark:bg-red-500/15 dark:text-red-200">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                    <span>{error}</span>
                  </div>
                  {!wiping && (
                    <button
                      type="button"
                      onClick={loadInventory}
                      className="boto-inset-raised shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold text-red-700 transition hover:bg-red-500/15 dark:text-red-300"
                    >
                      Rescan
                    </button>
                  )}
                </div>
              )}

              {loadingInventory ? (
                <div className="boto-inset flex items-center justify-center gap-2.5 rounded-2xl py-12 text-sm text-zinc-500 dark:text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scanning current Firestore records…
                </div>
              ) : inventory && inventory.totalDocs === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl bg-emerald-500/[0.08] py-12 text-center dark:bg-emerald-500/10">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600 dark:text-emerald-400" />
                  <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Database is already clean
                  </p>
                  <p className="mt-1.5 max-w-sm text-[13px] text-zinc-500 dark:text-zinc-400">
                    There are 0 elections, voter passes, ballots, device locks, or audit logs to remove.
                  </p>
                </div>
              ) : inventory ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
                      Records Queued for Permanent Deletion ({inventory.totalDocs})
                    </p>
                    <button
                      type="button"
                      onClick={loadInventory}
                      disabled={wiping}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Refresh
                    </button>
                  </div>

                  <InventoryGrid inventory={inventory} />

                  <div className="rounded-xl bg-red-500/10 p-4 text-[13px] leading-relaxed text-red-900 dark:bg-red-500/12 dark:text-red-200">
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                      Irreversible Action
                    </div>
                    <p className="mt-1.5">
                      This permanently erases active, draft, closed, and archived elections along with all QR keys, ballots, vote claims, device locks, holds, and audit logs. Export any CSV reports you need before continuing.
                    </p>
                  </div>

                  <label className="boto-inset flex cursor-pointer items-start gap-3 rounded-xl p-4 text-[13px] leading-relaxed text-zinc-700 dark:text-zinc-300">
                    <input
                      type="checkbox"
                      checked={acknowledged}
                      onChange={(e) => setAcknowledged(e.target.checked)}
                      disabled={wiping}
                      className="mt-0.5 h-4 w-4 rounded border-zinc-300 accent-red-600 dark:border-zinc-600"
                    />
                    <span>
                      I understand this permanently deletes all election data and cannot be undone.
                    </span>
                  </label>

                  <div>
                    <label
                      htmlFor="wipe-confirm-input"
                      className="block text-[13px] font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Type{" "}
                      <span className="rounded-md bg-red-500/15 px-1.5 py-0.5 font-mono text-xs font-bold text-red-700 dark:bg-red-500/20 dark:text-red-300">
                        {CONFIRM_PHRASE}
                      </span>{" "}
                      to confirm
                    </label>
                    <input
                      id="wipe-confirm-input"
                      type="text"
                      value={confirmInput}
                      onChange={(e) => setConfirmInput(e.target.value)}
                      disabled={wiping}
                      placeholder={CONFIRM_PHRASE}
                      autoComplete="off"
                      className="mt-2 h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 font-mono text-sm focus:border-red-600 focus:outline-none disabled:opacity-50 dark:border-white/[0.11] dark:focus:border-red-400"
                    />
                  </div>
                </>
              ) : null}

              {wiping && (
                <div className="flex items-center gap-3 rounded-xl bg-amber-500/12 px-4 py-3.5 text-[13px] font-medium text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span>{progressStage || "Deleting records in batches…"}</span>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-zinc-200/60 px-7 py-4 dark:border-white/[0.06]">
          {completedSummary ? (
            <button
              type="button"
              onClick={onClose}
              className="boto-btn-primary h-10 rounded-xl px-4 text-xs font-semibold"
            >
              Done — Start Fresh
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={wiping}
                className="boto-inset h-10 rounded-xl px-4 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-200/70 disabled:opacity-40 dark:text-zinc-200 dark:hover:bg-white/[0.08]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleWipe}
                disabled={!canConfirmWipe}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-red-600 dark:hover:bg-red-500"
              >
                {wiping ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Wiping Data…
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    Permanently Wipe All Data
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const InventoryGrid: React.FC<{ inventory: WipeInventory; label?: string }> = ({
  inventory,
  label,
}) => {
  const rows: Array<[string, number]> = [
    ["Elections", inventory.elections],
    ["Teams / Positions / Candidates", inventory.subcollectionDocs],
    ["Voter Keys & QR Passes", inventory.voterKeys],
    ["Ballot Submissions", inventory.ballots],
    ["Vote Claims", inventory.voteClaims],
    ["Device Locks", inventory.deviceLocks],
    ["Device Holds", inventory.deviceHolds],
    ["Audit Logs", inventory.auditLogs],
  ];

  return (
    <div className="space-y-2.5">
      {label && (
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
          {label}
        </p>
      )}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {rows.map(([name, count]) => (
          <div
            key={name}
            className="boto-inset flex items-center justify-between gap-2 rounded-xl px-4 py-3"
          >
            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              {name}
            </span>
            <span className="font-mono text-sm font-bold text-zinc-950 tabular-nums dark:text-zinc-100">
              {count}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
