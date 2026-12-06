import React, { useCallback, useEffect, useMemo, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import {
  AlertTriangle,
  Archive,
  Calendar,
  Eye,
  History,
  RefreshCw,
  Search,
  Trash2,
  Vote,
  X,
} from "lucide-react";
import { db, formatFirebaseError } from "../lib/firebase";
import type { Election } from "../types/election";

interface ElectionHistoryModalProps {
  elections: Election[];
  selectedElectionId: string;
  onSelectElection: (electionId: string) => void;
  onOpenResetModal?: () => void;
  onClose: () => void;
}

export function isHistoricalElection(el: Election): boolean {
  return (
    Boolean(el.deleted_at) ||
    el.status === "closed" ||
    el.status === "archived" ||
    new Date(el.ends_at).getTime() <= Date.now()
  );
}

function getHistoryStatus(el: Election): {
  label: "Deleted" | "Closed" | "Ended" | "Archived";
  badgeClass: string;
} {
  if (el.deleted_at) {
    return {
      label: "Deleted",
      badgeClass:
        "bg-red-500/12 text-red-700 dark:bg-red-500/15 dark:text-red-300",
    };
  }
  if (el.status === "closed") {
    return {
      label: "Closed",
      badgeClass:
        "bg-zinc-500/12 text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-300",
    };
  }
  if (el.status === "archived") {
    return {
      label: "Archived",
      badgeClass:
        "bg-amber-500/12 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
    };
  }
  return {
    label: "Ended",
    badgeClass:
      "bg-zinc-500/12 text-zinc-700 dark:bg-white/[0.08] dark:text-zinc-300",
  };
}

export const ElectionHistoryModal: React.FC<ElectionHistoryModalProps> = ({
  elections,
  selectedElectionId,
  onSelectElection,
  onOpenResetModal,
  onClose,
}) => {
  const [search, setSearch] = useState("");
  const [voteCounts, setVoteCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const historyElections = useMemo(() => {
    return elections
      .filter(isHistoricalElection)
      .sort((a, b) => {
        const aKey = a.deleted_at || a.ends_at || a.created_at;
        const bKey = b.deleted_at || b.ends_at || b.created_at;
        return bKey.localeCompare(aKey);
      });
  }, [elections]);

  const loadVoteCounts = useCallback(async () => {
    if (!db) {
      setLoading(false);
      return;
    }
    if (historyElections.length === 0) {
      setVoteCounts({});
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const database = db;
      const entries = await Promise.all(
        historyElections.map(async (el) => {
          const snap = await getDocs(
            query(
              collection(database, "ballot_submissions"),
              where("electionId", "==", el.id),
            ),
          );
          return [el.id, snap.size] as const;
        }),
      );
      setVoteCounts(Object.fromEntries(entries));
    } catch (err) {
      setError(
        formatFirebaseError(
          err,
          "Unable to load vote totals for past elections.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [historyElections]);

  useEffect(() => {
    loadVoteCounts();
  }, [loadVoteCounts]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return historyElections;
    return historyElections.filter((el) => {
      const statusLabel = getHistoryStatus(el).label.toLowerCase();
      return (
        el.title.toLowerCase().includes(q) ||
        statusLabel.includes(q) ||
        (el.delete_reason ?? "").toLowerCase().includes(q)
      );
    });
  }, [historyElections, search]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="election-history-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="boto-surface flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200/60 px-7 py-5 dark:border-white/[0.06]">
          <div className="flex items-center gap-3.5">
            <div className="boto-inset flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-700 dark:text-zinc-200">
              <History className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="election-history-title"
                className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50"
              >
                Election History ({historyElections.length})
              </h2>
              <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                Read-only archive of past, closed, and soft-deleted elections. Select any election to inspect its records.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
            aria-label="Close election history"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/60 px-7 py-3.5 dark:border-white/[0.06]">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title or status..."
              className="h-10 w-full rounded-xl border border-zinc-300/90 pl-9.5 pr-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
            />
          </div>

          <button
            type="button"
            onClick={loadVoteCounts}
            disabled={loading}
            className="boto-inset inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-200/70 disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-white/[0.08]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-7 py-5">
          {error && (
            <div className="mb-5 flex items-center justify-between gap-3 rounded-xl bg-red-500/10 px-4 py-3 text-[13px] text-red-800 dark:bg-red-500/15 dark:text-red-200">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={loadVoteCounts}
                className="boto-inset-raised rounded-lg px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-500/15 dark:text-red-300"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-sm text-zinc-500 dark:text-zinc-400">
              <RefreshCw className="mb-3 h-5 w-5 animate-spin text-zinc-900 dark:text-zinc-100" />
              Loading election history...
            </div>
          ) : filtered.length === 0 ? (
            <div className="boto-inset flex flex-col items-center justify-center rounded-2xl py-16 text-center">
              <Archive className="h-8 w-8 text-zinc-300 dark:text-zinc-600" />
              <p className="mt-3 text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                {historyElections.length === 0
                  ? "No past or closed elections yet"
                  : "No archived elections match your search"}
              </p>
              <p className="mt-1.5 max-w-sm text-[13px] text-zinc-500 dark:text-zinc-400">
                {historyElections.length === 0
                  ? "Elections appear here once polls close, their schedule ends, or they are soft-deleted."
                  : "Try clearing the search filter to view all past elections."}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-zinc-200/70 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:border-white/[0.07] dark:text-zinc-400">
                      <th className="py-3 pr-4">Election</th>
                      <th className="py-3 pr-4">Status</th>
                      <th className="py-3 pr-4">Schedule</th>
                      <th className="py-3 pr-4 text-right">Total Votes</th>
                      <th className="py-3 pr-4">Created / Closed</th>
                      <th className="py-3 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
                    {filtered.map((el) => {
                      const statusInfo = getHistoryStatus(el);
                      const votes = voteCounts[el.id] ?? 0;
                      const isCurrent = el.id === selectedElectionId;
                      return (
                        <tr
                          key={el.id}
                          onClick={() => {
                            onSelectElection(el.id);
                            onClose();
                          }}
                          className={`cursor-pointer transition hover:bg-zinc-100/70 dark:hover:bg-white/[0.03] ${
                            isCurrent ? "bg-zinc-100/90 dark:bg-white/[0.05]" : ""
                          }`}
                        >
                          <td className="py-3.5 pr-4">
                            <div className="font-semibold text-zinc-950 dark:text-zinc-50">
                              {el.title}
                            </div>
                            {el.delete_reason && (
                              <div className="mt-0.5 text-xs text-red-600 dark:text-red-400">
                                Reason: {el.delete_reason}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 pr-4">
                            <span
                              className={`inline-block rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${statusInfo.badgeClass}`}
                            >
                              {statusInfo.label}
                            </span>
                          </td>
                          <td className="py-3.5 pr-4 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                            <div>{new Date(el.starts_at).toLocaleString()}</div>
                            <div className="text-zinc-400 dark:text-zinc-500">
                              → {new Date(el.ends_at).toLocaleString()}
                            </div>
                          </td>
                          <td className="py-3.5 pr-4 text-right font-mono text-sm font-bold text-zinc-950 tabular-nums dark:text-zinc-50">
                            {votes}
                          </td>
                          <td className="py-3.5 pr-4 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                            <div>Created: {new Date(el.created_at).toLocaleDateString()}</div>
                            <div>
                              {el.deleted_at
                                ? `Deleted: ${new Date(el.deleted_at).toLocaleDateString()}`
                                : `Closed: ${new Date(el.ends_at).toLocaleDateString()}`}
                            </div>
                          </td>
                          <td className="py-3.5 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectElection(el.id);
                                onClose();
                              }}
                              className="boto-inset inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-zinc-900 transition hover:bg-zinc-200/70 dark:text-zinc-100 dark:hover:bg-white/[0.08]"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              {isCurrent ? "Viewing" : "View"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile card stack */}
              <div className="space-y-3 md:hidden">
                {filtered.map((el) => {
                  const statusInfo = getHistoryStatus(el);
                  const votes = voteCounts[el.id] ?? 0;
                  const isCurrent = el.id === selectedElectionId;
                  return (
                    <button
                      key={el.id}
                      type="button"
                      onClick={() => {
                        onSelectElection(el.id);
                        onClose();
                      }}
                      className={`boto-inset w-full rounded-2xl p-4 text-left transition hover:bg-zinc-200/60 dark:hover:bg-white/[0.06] ${
                        isCurrent ? "ring-1 ring-zinc-900/40 dark:ring-white/30" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="font-semibold text-zinc-950 dark:text-zinc-50">
                          {el.title}
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${statusInfo.badgeClass}`}
                        >
                          {statusInfo.label}
                        </span>
                      </div>

                      <div className="mt-3 space-y-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                          <span>
                            {new Date(el.starts_at).toLocaleString()} →{" "}
                            {new Date(el.ends_at).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-zinc-950 tabular-nums dark:text-zinc-100">
                            <Vote className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            {votes} vote{votes === 1 ? "" : "s"}
                          </span>
                          <span className="text-zinc-400 dark:text-zinc-500">
                            {el.deleted_at
                              ? `Deleted ${new Date(el.deleted_at).toLocaleDateString()}`
                              : `Closed ${new Date(el.ends_at).toLocaleDateString()}`}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-zinc-200/60 px-7 py-4 dark:border-white/[0.06]">
          {onOpenResetModal ? (
            <button
              type="button"
              onClick={onOpenResetModal}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-500/10 px-4 text-xs font-semibold text-red-700 transition hover:bg-red-500/18 dark:bg-red-500/12 dark:text-red-300 dark:hover:bg-red-500/22"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Reset All Data…
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="boto-inset h-10 rounded-xl px-4 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-200/70 dark:text-zinc-200 dark:hover:bg-white/[0.08]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
