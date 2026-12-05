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
  Vote,
  X,
} from "lucide-react";
import { db, formatFirebaseError } from "../lib/firebase";
import type { Election } from "../types/election";

interface ElectionHistoryModalProps {
  elections: Election[];
  selectedElectionId: string;
  onSelectElection: (electionId: string) => void;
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
      badgeClass: "bg-red-100 text-red-700",
    };
  }
  if (el.status === "closed") {
    return {
      label: "Closed",
      badgeClass: "bg-slate-200 text-slate-800",
    };
  }
  if (el.status === "archived") {
    return {
      label: "Archived",
      badgeClass: "bg-amber-100 text-amber-800",
    };
  }
  return {
    label: "Ended",
    badgeClass: "bg-slate-200 text-slate-700",
  };
}

export const ElectionHistoryModal: React.FC<ElectionHistoryModalProps> = ({
  elections,
  selectedElectionId,
  onSelectElection,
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="election-history-title"
    >
      <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-[#1E3A8A]/10 p-2 text-[#1E3A8A]">
              <History className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="election-history-title"
                className="text-base font-bold text-slate-900"
              >
                Election History ({historyElections.length})
              </h2>
              <p className="text-xs text-slate-500">
                Read-only archive of past, closed, and soft-deleted elections. Select any election to inspect its records.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close election history"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-3">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title or status..."
              className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs focus:border-blue-800 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={loadVoteCounts}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {error && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={loadVoteCounts}
                className="rounded-lg border border-red-200 bg-white px-2.5 py-1 font-semibold text-red-700 hover:bg-red-50"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-sm text-slate-500">
              <RefreshCw className="mb-3 h-5 w-5 animate-spin text-[#1E3A8A]" />
              Loading election history...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 py-14 text-center">
              <Archive className="h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-700">
                {historyElections.length === 0
                  ? "No past or closed elections yet"
                  : "No archived elections match your search"}
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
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
                    <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2.5 pr-4">Election</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5 pr-4">Schedule</th>
                      <th className="py-2.5 pr-4 text-right">Total Votes</th>
                      <th className="py-2.5 pr-4">Created / Closed</th>
                      <th className="py-2.5 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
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
                          className={`cursor-pointer transition hover:bg-slate-50 ${
                            isCurrent ? "bg-blue-50/50" : ""
                          }`}
                        >
                          <td className="py-3 pr-4">
                            <div className="font-semibold text-slate-900">{el.title}</div>
                            {el.delete_reason && (
                              <div className="mt-0.5 text-[11px] text-red-600">
                                Reason: {el.delete_reason}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            <span
                              className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusInfo.badgeClass}`}
                            >
                              {statusInfo.label}
                            </span>
                          </td>
                          <td className="py-3 pr-4 text-xs text-slate-600">
                            <div>{new Date(el.starts_at).toLocaleString()}</div>
                            <div className="text-slate-400">
                              → {new Date(el.ends_at).toLocaleString()}
                            </div>
                          </td>
                          <td className="py-3 pr-4 text-right font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {votes}
                          </td>
                          <td className="py-3 pr-4 text-xs text-slate-500">
                            <div>Created: {new Date(el.created_at).toLocaleDateString()}</div>
                            <div>
                              {el.deleted_at
                                ? `Deleted: ${new Date(el.deleted_at).toLocaleDateString()}`
                                : `Closed: ${new Date(el.ends_at).toLocaleDateString()}`}
                            </div>
                          </td>
                          <td className="py-3 text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectElection(el.id);
                                onClose();
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] hover:bg-slate-50"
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
                      className={`w-full rounded-2xl border p-4 text-left transition ${
                        isCurrent
                          ? "border-[#1E3A8A]/40 bg-blue-50/40"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-slate-900">{el.title}</div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusInfo.badgeClass}`}
                        >
                          {statusInfo.label}
                        </span>
                      </div>

                      <div className="mt-2.5 space-y-1 text-xs text-slate-600">
                        <div className="flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-slate-400" />
                          <span>
                            {new Date(el.starts_at).toLocaleString()} →{" "}
                            {new Date(el.ends_at).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-slate-900 tabular-nums">
                            <Vote className="h-3.5 w-3.5 text-emerald-600" />
                            {votes} vote{votes === 1 ? "" : "s"}
                          </span>
                          <span className="text-slate-400">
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

        <div className="flex items-center justify-end border-t border-slate-100 px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
