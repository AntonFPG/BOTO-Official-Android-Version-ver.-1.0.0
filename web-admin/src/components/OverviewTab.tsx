import React, { useEffect, useState } from "react";
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  CheckCircle2,
  Circle,
  Play,
  Square,
  AlertTriangle,
  Users,
  KeyRound,
  Vote,
  Clock,
  ArrowRight,
  Trash2,
  X,
  Save,
  Sliders,
  History,
} from "lucide-react";
import {
  commitChunkedOps,
  db,
  formatFirebaseError,
  logAdminEvent,
  softDeleteElectionSpark,
  type BatchOp,
} from "../lib/firebase";
import type { AdminOverviewResponse, Election, ElectionStatus } from "../types/election";

interface OverviewTabProps {
  election: Election | null;
  overview: AdminOverviewResponse | null;
  ballotsCount: number;
  historyCount: number;
  onNavigateTab: (tab: "overview" | "ballot" | "keys" | "results") => void;
  onRefresh: () => void;
  onOpenCreateModal: () => void;
  onOpenHistoryModal: () => void;
  onDeleted: (electionId: string) => Promise<void> | void;
  onClosed: (electionId: string, electionTitle: string) => Promise<void> | void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  election,
  overview,
  ballotsCount,
  historyCount,
  onNavigateTab,
  onRefresh,
  onOpenCreateModal,
  onOpenHistoryModal,
  onDeleted,
  onClosed,
}) => {
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [resultsWindowMinutes, setResultsWindowMinutes] = useState("1440");
  const [savingWindow, setSavingWindow] = useState(false);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [confirmTitle, setConfirmTitle] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    setResultsWindowMinutes(String(election?.results_window_minutes ?? 1440));
    setShowDeleteModal(false);
    setConfirmTitle("");
    setDeleteReason("");
    setDeleteError(null);
  }, [election?.id, election?.results_window_minutes]);

  useEffect(() => {
    if (!showDeleteModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deleting) {
        setShowDeleteModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showDeleteModal, deleting]);

  if (!election) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-12 text-center dark:border-zinc-800 dark:bg-[#111114]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          <Vote className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-zinc-950 dark:text-zinc-50">
          {historyCount > 0 ? "No Active Elections" : "No Election Selected"}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-zinc-500 dark:text-zinc-400">
          {historyCount > 0
            ? "Create a new BOTO election or open Election History to inspect closed and archived elections."
            : "Create your first BOTO election to configure teams, positions, candidates, and printable voter QR passes."}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={onOpenCreateModal}
            className="boto-btn-primary rounded-full px-5 py-2.5 text-sm font-semibold"
          >
            + Create New Election
          </button>
          {historyCount > 0 && (
            <button
              type="button"
              onClick={onOpenHistoryModal}
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-5 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <History className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
              View History ({historyCount})
            </button>
          )}
        </div>
      </div>
    );
  }

  const isDeleted = Boolean(election.deleted_at);
  const isActiveOpen = election.status === "active";

  const counts = overview?.counts;
  const readiness = overview?.readiness;
  const eligible = (counts?.total_keys ?? 0) - (counts?.revoked_keys ?? 0);
  const turnoutPct =
    eligible > 0 ? Math.round(((counts?.voted_keys ?? 0) / eligible) * 1000) / 10 : 0;

  const canActivate =
    !isDeleted &&
    Boolean(readiness?.has_positions) &&
    Boolean(readiness?.has_candidates) &&
    Boolean(readiness?.schedule_valid);

  const parsedWindowMinutes = Number(resultsWindowMinutes);
  const windowMinutesValid =
    Number.isInteger(parsedWindowMinutes) &&
    parsedWindowMinutes >= 10 &&
    parsedWindowMinutes <= 525600;
  const windowDirty = parsedWindowMinutes !== (election.results_window_minutes ?? 1440);

  const changeElectionStatus = async (nextStatus: ElectionStatus) => {
    if (!db || isDeleted) return;
    setUpdatingStatus(true);
    setFeedback(null);
    try {
      const [teamsSnap, posSnap, candSnap, ballotsSnap] = await Promise.all([
        getDocs(collection(db, "elections", election.id, "teams")),
        getDocs(collection(db, "elections", election.id, "positions")),
        getDocs(collection(db, "elections", election.id, "candidates")),
        nextStatus === "closed"
          ? getDocs(
              query(
                collection(db, "ballot_submissions"),
                where("electionId", "==", election.id),
              ),
            )
          : Promise.resolve(null),
      ]);

      const nowMinusSkew = Timestamp.fromDate(new Date(Date.now() - 5000));
      const electionPatch: {
        status: ElectionStatus;
        updatedAt: ReturnType<typeof serverTimestamp>;
        startsAt?: Timestamp;
        endsAt?: Timestamp;
      } = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };

      // If opening polls before scheduled start, bump startsAt to now so voters can immediately vote
      if (nextStatus === "active" && new Date(election.starts_at) > new Date()) {
        electionPatch.startsAt = nowMinusSkew;
      }
      if (nextStatus === "closed") {
        electionPatch.endsAt = nowMinusSkew;
      }

      const ops: BatchOp[] = [];
      teamsSnap.docs.forEach((d) =>
        ops.push((b) =>
          b.update(d.ref, { electionStatus: nextStatus, updatedAt: serverTimestamp() }),
        ),
      );
      posSnap.docs.forEach((d) =>
        ops.push((b) =>
          b.update(d.ref, { electionStatus: nextStatus, updatedAt: serverTimestamp() }),
        ),
      );
      candSnap.docs.forEach((d) =>
        ops.push((b) =>
          b.update(d.ref, { electionStatus: nextStatus, updatedAt: serverTimestamp() }),
        ),
      );
      ballotsSnap?.docs.forEach((d) =>
        ops.push((b) => b.update(d.ref, { unlocksAt: nowMinusSkew })),
      );

      // Update parent election status in the final chunk (or first if closing)
      const electionRef = doc(db, "elections", election.id);
      if (nextStatus === "closed") {
        // Flip election to closed first so no new ballots arrive while unlocking existing ballots
        await updateDoc(electionRef, electionPatch);
        if (ops.length > 0) {
          await commitChunkedOps(db, ops, 400);
        }
      } else {
        ops.push((b) => b.update(electionRef, electionPatch));
        await commitChunkedOps(db, ops, 400);
      }
      await logAdminEvent(election.id, `ELECTION_STATUS_${nextStatus.toUpperCase()}`, {
        previousStatus: election.status,
      });
      if (nextStatus === "closed") {
        await onClosed(election.id, election.title);
      } else {
        setFeedback({
          type: "success",
          message: `Election is now ${nextStatus.toUpperCase()}.`,
        });
        onRefresh();
      }
    } catch (err) {
      setFeedback({
        type: "error",
        message: formatFirebaseError(err, "Unable to update election status."),
      });
    } finally {
      setUpdatingStatus(false);
    }
  };

  const saveResultsWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || isDeleted) return;
    if (!windowMinutesValid) {
      setFeedback({
        type: "error",
        message: "Results visibility window must be a whole number between 10 and 525,600 minutes.",
      });
      return;
    }

    setSavingWindow(true);
    setFeedback(null);
    try {
      const previousMinutes = election.results_window_minutes ?? 1440;
      await updateDoc(doc(db, "elections", election.id), {
        resultsWindowMinutes: parsedWindowMinutes,
        updatedAt: serverTimestamp(),
      });
      await logAdminEvent(election.id, "ELECTION_RESULTS_WINDOW_UPDATED", {
        previousMinutes,
        resultsWindowMinutes: parsedWindowMinutes,
      });
      setFeedback({
        type: "success",
        message: `Results visibility window updated to ${parsedWindowMinutes} minutes.`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({
        type: "error",
        message: formatFirebaseError(err, "Failed to update results visibility window."),
      });
    } finally {
      setSavingWindow(false);
    }
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleting || isDeleted || isActiveOpen) return;

    if (confirmTitle.trim() !== election.title.trim()) {
      setDeleteError("Typed title does not match the election title.");
      return;
    }
    const trimmedReason = deleteReason.trim();
    if (trimmedReason.length < 10) {
      setDeleteError("Please enter an audit reason of at least 10 characters.");
      return;
    }

    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await softDeleteElectionSpark({
        electionId: election.id,
        reason: trimmedReason,
      });
      setShowDeleteModal(false);
      setConfirmTitle("");
      setDeleteReason("");
      setFeedback({
        type: "success",
        message: res.alreadyDeleted
          ? "Election was already deleted and archived in History."
          : `"${election.title}" was deleted and moved to History.`,
      });
      await onDeleted(election.id);
    } catch (err) {
      setDeleteError(formatFirebaseError(err, "Failed to delete election."));
    } finally {
      setDeleting(false);
    }
  };

  const checklistItems = [
    {
      done: Boolean(readiness?.has_teams),
      label: "1. Add Candidate Teams / Slates (recommended)",
      actionLabel: "Manage Teams",
      tab: "ballot" as const,
    },
    {
      done: Boolean(readiness?.has_positions),
      label: "2. Define Election Positions",
      actionLabel: "Add Positions",
      tab: "ballot" as const,
    },
    {
      done: Boolean(readiness?.has_candidates),
      label: "3. Add Candidates to Positions",
      actionLabel: "Add Candidates",
      tab: "ballot" as const,
    },
    {
      done: Boolean(readiness?.has_voter_keys),
      label: "4. Generate & Print Voter QR Keys (optional — can be added anytime)",
      actionLabel: "Provision Keys",
      tab: "keys" as const,
    },
  ];

  const statusBadgeLabel = isDeleted ? "deleted" : election.status;
  const statusBadgeClasses = isDeleted
    ? "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300"
    : election.status === "active"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300"
    : election.status === "closed"
    ? "border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
    : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-300";

  const titleMatches = confirmTitle.trim() === election.title.trim();

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-5 rounded-2xl border border-zinc-200 bg-white p-6 lg:flex-row lg:items-center dark:border-zinc-800 dark:bg-[#111114]">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-zinc-950 sm:text-2xl dark:text-zinc-50">
              {election.title}
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider ${statusBadgeClasses}`}
            >
              {!isDeleted && election.status === "active" && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              )}
              {statusBadgeLabel}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex items-center rounded-md border border-zinc-200/90 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              ID: {election.id}
            </span>
            <span aria-hidden="true" className="hidden text-zinc-300 sm:inline dark:text-zinc-700">
              •
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-600 sm:text-xs dark:text-zinc-400">
              <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" />
              <span>
                Window: {new Date(election.starts_at).toLocaleString()} →{" "}
                {new Date(election.ends_at).toLocaleString()}
              </span>
            </span>
          </div>
        </div>

        {!isDeleted && (
          <div className="flex flex-wrap items-center gap-2.5 border-t border-zinc-200/70 pt-4 lg:shrink-0 lg:justify-end lg:border-t-0 lg:pt-0 dark:border-zinc-800/80">
            {election.status === "draft" && (
              <button
                type="button"
                disabled={!canActivate || updatingStatus}
                onClick={() => changeElectionStatus("active")}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-45 sm:text-sm dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
              >
                <Play className="h-4 w-4" /> Open Polls
              </button>
            )}

            {election.status === "active" && (
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => changeElectionStatus("closed")}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-semibold text-white transition hover:bg-amber-700 disabled:opacity-45 sm:text-sm dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400"
              >
                <Square className="h-4 w-4" /> Close Polls & Unlock Results
              </button>
            )}

            {(election.status === "draft" || election.status === "active") && (
              <span
                aria-hidden="true"
                className="hidden h-6 w-px bg-zinc-200 sm:block dark:bg-zinc-800"
              />
            )}

            <button
              type="button"
              disabled={isActiveOpen || updatingStatus}
              title={
                isActiveOpen
                  ? "Close polls first before deleting an active election"
                  : "Delete this election and move it to History"
              }
              onClick={() => {
                setConfirmTitle("");
                setDeleteReason("");
                setDeleteError(null);
                setShowDeleteModal(true);
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-200 bg-transparent px-3.5 text-xs font-medium text-zinc-600 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-zinc-200 disabled:hover:bg-transparent disabled:hover:text-zinc-600 sm:text-sm dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-red-500/40 dark:hover:bg-red-950/40 dark:hover:text-red-300 dark:disabled:hover:border-zinc-800 dark:disabled:hover:bg-transparent dark:disabled:hover:text-zinc-400"
            >
              <Trash2 className="h-4 w-4" /> Delete Election
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
            feedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-200"
              : "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200"
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Dismiss message"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Inline Results Visibility Window card */}
      <form
        onSubmit={saveResultsWindow}
        className="flex flex-col justify-between gap-4 rounded-2xl border border-zinc-200 bg-white px-6 py-4 sm:flex-row sm:items-center dark:border-zinc-800 dark:bg-[#111114]"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-xl border border-zinc-200 bg-zinc-50 p-2 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
            <Clock className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-zinc-950 dark:text-zinc-50">
              Results Visible For (Minutes)
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Controls how long voters can view their receipt and results after unlock. Changes apply to voters whose window has not yet ended.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={10}
              max={525600}
              step={1}
              required
              disabled={isDeleted || savingWindow}
              value={resultsWindowMinutes}
              onChange={(e) => setResultsWindowMinutes(e.target.value)}
              aria-label="Results visible for minutes"
              className="w-28 rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm font-semibold text-zinc-900 tabular-nums focus:border-zinc-900 focus:outline-none disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-100 dark:focus:border-zinc-300"
            />
            <span className="font-mono text-xs font-medium text-zinc-500 tabular-nums dark:text-zinc-400">
              min{" "}
              {windowMinutesValid
                ? `(${(parsedWindowMinutes / 60).toFixed(parsedWindowMinutes % 60 === 0 ? 0 : 1)}h)`
                : ""}
            </span>
          </div>

          {!isDeleted && (
            <button
              type="submit"
              disabled={savingWindow || !windowMinutesValid || !windowDirty}
              className="boto-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-40"
            >
              <Save className="h-3.5 w-3.5" />
              {savingWindow ? "Saving..." : "Save Window"}
            </button>
          )}
        </div>
      </form>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          icon={<Vote className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />}
          label="Turnout & Ballots"
          value={`${turnoutPct}%`}
          sub={`${counts?.voted_keys ?? 0} of ${eligible} eligible keys`}
        />
        <KpiCard
          icon={<KeyRound className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />}
          label="Active / Scanned Keys"
          value={String(counts?.scanned_keys ?? 0)}
          sub={
            (counts?.expired_keys ?? 0) > 0
              ? `${counts?.unused_keys ?? 0} unused • ${counts?.expired_keys ?? 0} expired`
              : `${counts?.unused_keys ?? 0} unused passes`
          }
        />
        <KpiCard
          icon={<Users className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />}
          label="Ballot Roster"
          value={`${counts?.candidates ?? 0} Candidates`}
          sub={`${counts?.positions ?? 0} positions • ${counts?.teams ?? 0} teams`}
        />
        <KpiCard
          icon={
            <AlertTriangle
              className={`h-4 w-4 ${
                (counts?.anomalies ?? 0) > 0
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-zinc-400 dark:text-zinc-500"
              }`}
            />
          }
          label="Blocked Anomalies"
          value={String(counts?.anomalies ?? 0)}
          sub="Duplicate / out-of-window blocks"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-[#111114]">
          <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
            Guided Launch Checklist
          </h3>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Add positions and candidates to open polls. Voter QR keys can be generated before or after launch.
          </p>
          <div className="mt-4 space-y-2.5">
            {checklistItems.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between rounded-xl border border-zinc-200/70 bg-zinc-50/80 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/60"
              >
                <div className="flex items-center gap-2.5">
                  {item.done ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Circle className="h-4 w-4 text-zinc-300 dark:text-zinc-700" />
                  )}
                  <span
                    className={`text-sm font-medium ${
                      item.done
                        ? "text-zinc-600 dark:text-zinc-400"
                        : "text-zinc-900 dark:text-zinc-100"
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
                <button
                  onClick={() => onNavigateTab(item.tab)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-900 hover:underline dark:text-zinc-100"
                >
                  {item.actionLabel} <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-[#111114]">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
              Active BOTO Model Weights
            </h3>
            <Sliders className="h-4 w-4 text-zinc-400 dark:text-zinc-500" />
          </div>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Configured indicators used to rank candidates once voting concludes.
          </p>
          <div className="mt-4 space-y-3.5">
            {[
              ["MSS — Majority Support", election.weight_mss],
              ["CS — Top-3 Consensus", election.weight_cs],
              ["PSS — Preference Strength", election.weight_pss],
              ["WCS — Competitiveness", election.weight_wcs],
              ["WRI — Representation", election.weight_wri],
            ].map(([label, weight]) => (
              <div key={String(label)}>
                <div className="mb-1.5 flex justify-between text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  <span>{label}</span>
                  <span className="font-mono font-semibold text-zinc-950 tabular-nums dark:text-zinc-100">
                    {Number(weight).toFixed(2)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-zinc-900 dark:bg-zinc-100"
                    style={{ width: `${Math.min(100, Number(weight) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {showDeleteModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-election-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) {
              setShowDeleteModal(false);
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
                    id="delete-election-title"
                    className="text-base font-bold text-zinc-950 dark:text-zinc-50"
                  >
                    Delete Election
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Soft-delete and archive into Election History
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!deleting) setShowDeleteModal(false);
                }}
                disabled={deleting}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-50 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                aria-label="Close delete dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmDelete} className="space-y-4 p-6">
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs leading-relaxed text-red-900 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-200">
                <strong>Warning — This cannot be undone:</strong>{" "}
                <span className="font-semibold">{election.title}</span> will be soft-deleted, removed from the active election selector, hidden from voters, and preserved only as a read-only <strong>Deleted</strong> entry in Election History.
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/70">
                <div>
                  <div className="text-zinc-500 dark:text-zinc-400">Voter Keys</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-zinc-950 tabular-nums dark:text-zinc-50">
                    {counts?.total_keys ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-zinc-500 dark:text-zinc-400">Cast Ballots</div>
                  <div className="mt-0.5 font-mono text-base font-bold text-zinc-950 tabular-nums dark:text-zinc-50">
                    {ballotsCount}
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirm-election-title"
                  className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300"
                >
                  Type <span className="font-mono text-red-600 dark:text-red-400">{election.title}</span> to confirm{" "}
                  <span className="text-red-600 dark:text-red-400">*</span>
                </label>
                <input
                  id="confirm-election-title"
                  type="text"
                  required
                  value={confirmTitle}
                  onChange={(e) => setConfirmTitle(e.target.value)}
                  disabled={deleting}
                  placeholder={election.title}
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-950 focus:border-red-600 focus:outline-none disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-100"
                />
              </div>

              <div>
                <label
                  htmlFor="delete-election-reason"
                  className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300"
                >
                  Audit Reason <span className="text-red-600 dark:text-red-400">*</span> (min 10 characters)
                </label>
                <textarea
                  id="delete-election-reason"
                  rows={3}
                  required
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  disabled={deleting}
                  placeholder="e.g., Removing completed dry-run test election after verification"
                  className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-950 focus:border-red-600 focus:outline-none disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-100"
                />
                <div className="mt-1 flex justify-between text-[11px] text-zinc-400 dark:text-zinc-500">
                  <span>Recorded permanently in audit_logs</span>
                  <span className="font-mono tabular-nums">{deleteReason.trim().length}/10 min chars</span>
                </div>
              </div>

              {deleteError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-300">
                  {deleteError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  disabled={deleting}
                  className="rounded-xl border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deleting || !titleMatches || deleteReason.trim().length < 10}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deleting ? "Deleting..." : "Confirm Delete Election"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const KpiCard: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}> = ({ icon, label, value, sub }) => (
  <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111114]">
    <div className="flex items-center justify-between">
      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
        {label}
      </span>
      <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-200/80 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
        {icon}
      </span>
    </div>
    <p className="mt-3 font-mono text-2xl font-bold tracking-tight text-zinc-950 tabular-nums dark:text-zinc-50">
      {value}
    </p>
    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{sub}</p>
  </div>
);
