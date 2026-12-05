import React, { useState } from "react";
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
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
  CalendarClock,
} from "lucide-react";
import { db, logAdminEvent } from "../lib/firebase";
import type { AdminOverviewResponse, Election, ElectionStatus } from "../types/election";

interface OverviewTabProps {
  election: Election | null;
  overview: AdminOverviewResponse | null;
  onNavigateTab: (tab: "overview" | "ballot" | "keys" | "results") => void;
  onRefresh: () => void;
  onOpenCreateModal: () => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  election,
  overview,
  onNavigateTab,
  onRefresh,
  onOpenCreateModal,
}) => {
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [resultsWindowMinutes, setResultsWindowMinutes] = useState("1440");
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!election) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
        <Vote className="mx-auto h-12 w-12 text-slate-400" />
        <h2 className="mt-4 text-xl font-bold text-slate-900">No Election Selected</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
          Create your first BOTO election to configure teams, positions, candidates, and printable voter QR passes.
        </p>
        <button
          onClick={onOpenCreateModal}
          className="mt-6 rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#15296B]"
        >
          + Create New Election
        </button>
      </div>
    );
  }

  const counts = overview?.counts;
  const readiness = overview?.readiness;
  const eligible = (counts?.total_keys ?? 0) - (counts?.revoked_keys ?? 0);
  const turnoutPct =
    eligible > 0 ? Math.round(((counts?.voted_keys ?? 0) / eligible) * 1000) / 10 : 0;

  const canActivate =
    Boolean(readiness?.has_positions) &&
    Boolean(readiness?.has_candidates) &&
    Boolean(readiness?.has_voter_keys) &&
    Boolean(readiness?.schedule_valid);

  const changeElectionStatus = async (nextStatus: ElectionStatus) => {
    if (!db) return;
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

      const batch = writeBatch(db);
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

      batch.update(doc(db, "elections", election.id), electionPatch);

      teamsSnap.docs.forEach((d) =>
        batch.update(d.ref, { electionStatus: nextStatus, updatedAt: serverTimestamp() }),
      );
      posSnap.docs.forEach((d) =>
        batch.update(d.ref, { electionStatus: nextStatus, updatedAt: serverTimestamp() }),
      );
      candSnap.docs.forEach((d) =>
        batch.update(d.ref, { electionStatus: nextStatus, updatedAt: serverTimestamp() }),
      );
      ballotsSnap?.docs.forEach((d) =>
        batch.update(d.ref, { unlocksAt: nowMinusSkew }),
      );

      await batch.commit();
      await logAdminEvent(election.id, `ELECTION_STATUS_${nextStatus.toUpperCase()}`, {
        previousStatus: election.status,
      });
      setFeedback(`Election is now ${nextStatus.toUpperCase()}.`);
      onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Unable to update status.");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const openScheduleEditor = () => {
    const toLocal = (iso: string) => {
      const d = new Date(iso);
      const pad = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    setStartsAt(toLocal(election.starts_at));
    setEndsAt(toLocal(election.ends_at));
    setResultsWindowMinutes(String(election.results_window_minutes ?? 1440));
    setEditingSchedule(true);
  };

  const saveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;
    const sDate = new Date(startsAt);
    const eDate = new Date(endsAt);
    if (eDate <= sDate) {
      setFeedback("End time must be strictly after start time.");
      return;
    }
    const winMin = Number(resultsWindowMinutes) || 1440;
    setUpdatingStatus(true);
    try {
      await updateDoc(doc(db, "elections", election.id), {
        startsAt: Timestamp.fromDate(sDate),
        endsAt: Timestamp.fromDate(eDate),
        resultsWindowMinutes: winMin,
        updatedAt: serverTimestamp(),
      });
      await logAdminEvent(election.id, "ELECTION_SCHEDULE_UPDATED", {
        startsAt: sDate.toISOString(),
        endsAt: eDate.toISOString(),
        resultsWindowMinutes: winMin,
      });
      setEditingSchedule(false);
      setFeedback("Election schedule and results window updated.");
      onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed to update schedule.");
    } finally {
      setUpdatingStatus(false);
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
      label: "4. Generate & Print Voter QR Keys",
      actionLabel: "Provision Keys",
      tab: "keys" as const,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold text-slate-900">{election.title}</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ${
                election.status === "active"
                  ? "bg-emerald-100 text-emerald-800"
                  : election.status === "closed"
                  ? "bg-slate-200 text-slate-800"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {election.status}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Window: {new Date(election.starts_at).toLocaleString()} →{" "}
            {new Date(election.ends_at).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={openScheduleEditor}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <CalendarClock className="h-4 w-4" /> Edit Schedule
          </button>

          {election.status === "draft" && (
            <button
              disabled={!canActivate || updatingStatus}
              onClick={() => changeElectionStatus("active")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-45"
            >
              <Play className="h-4 w-4" /> Open Polls
            </button>
          )}

          {election.status === "active" && (
            <button
              disabled={updatingStatus}
              onClick={() => changeElectionStatus("closed")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-45"
            >
              <Square className="h-4 w-4" /> Close Polls & Unlock Results
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-medium text-blue-900">
          {feedback}
        </div>
      )}

      {editingSchedule && (
        <form
          onSubmit={saveSchedule}
          className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-4 sm:items-end"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Voting Opens</label>
            <input
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Voting Closes (Results Unlock)
            </label>
            <input
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Results Visible (Minutes)
            </label>
            <input
              type="number"
              min="10"
              max="525600"
              value={resultsWindowMinutes}
              onChange={(e) => setResultsWindowMinutes(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="rounded-xl bg-[#1E3A8A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#15296B]"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditingSchedule(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          icon={<Vote className="h-5 w-5 text-emerald-600" />}
          label="Turnout & Cast Ballots"
          value={`${turnoutPct}%`}
          sub={`${counts?.voted_keys ?? 0} of ${eligible} eligible keys`}
        />
        <KpiCard
          icon={<KeyRound className="h-5 w-5 text-[#1E3A8A]" />}
          label="Active / Scanned Keys"
          value={String(counts?.scanned_keys ?? 0)}
          sub={`${counts?.unused_keys ?? 0} unused passes`}
        />
        <KpiCard
          icon={<Users className="h-5 w-5 text-slate-700" />}
          label="Ballot Roster"
          value={`${counts?.candidates ?? 0} Candidates`}
          sub={`${counts?.positions ?? 0} positions • ${counts?.teams ?? 0} teams`}
        />
        <KpiCard
          icon={
            <AlertTriangle
              className={`h-5 w-5 ${(counts?.anomalies ?? 0) > 0 ? "text-amber-600" : "text-slate-400"}`}
            />
          }
          label="Blocked Anomalies"
          value={String(counts?.anomalies ?? 0)}
          sub="Duplicate / out-of-window blocks"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <h3 className="text-base font-bold text-slate-900">Guided Launch Checklist</h3>
          <p className="mt-1 text-xs text-slate-500">
            Complete each step before opening polls to the Android Voter App.
          </p>
          <div className="mt-4 space-y-3">
            {checklistItems.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  {item.done ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <Circle className="h-5 w-5 text-slate-300" />
                  )}
                  <span
                    className={`text-sm font-medium ${
                      item.done ? "text-slate-700" : "text-slate-900"
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
                <button
                  onClick={() => onNavigateTab(item.tab)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E3A8A] hover:underline"
                >
                  {item.actionLabel} <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Active BOTO Model Weights</h3>
            <Clock className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Configured indicators used to rank candidates once voting concludes.
          </p>
          <div className="mt-4 space-y-3">
            {[
              ["MSS — Majority Support", election.weight_mss],
              ["CS — Top-3 Consensus", election.weight_cs],
              ["PSS — Preference Strength", election.weight_pss],
              ["WCS — Competitiveness", election.weight_wcs],
              ["WRI — Representation", election.weight_wri],
            ].map(([label, weight]) => (
              <div key={String(label)}>
                <div className="mb-1 flex justify-between text-xs font-medium text-slate-700">
                  <span>{label}</span>
                  <span className="font-mono font-semibold">{Number(weight).toFixed(2)}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#1E3A8A]"
                    style={{ width: `${Math.min(100, Number(weight) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

const KpiCard: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}> = ({ icon, label, value, sub }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-5">
    <div className="flex items-center justify-between">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      {icon}
    </div>
    <p className="mt-3 font-mono text-2xl font-bold text-slate-900 tabular-nums">{value}</p>
    <p className="mt-1 text-xs text-slate-500">{sub}</p>
  </div>
);
