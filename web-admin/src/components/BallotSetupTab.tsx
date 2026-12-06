import React, { useEffect, useState } from "react";
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { Flag, ListOrdered, UserPlus, Trash2, Lock, Pencil } from "lucide-react";
import { commitChunkedOps, db, logAdminEvent, makeId, type BatchOp } from "../lib/firebase";
import type { Candidate, Election, Position, Team } from "../types/election";

interface BallotSetupTabProps {
  election: Election | null;
  teams: Team[];
  positions: Position[];
  candidates: Candidate[];
  onRefresh: () => void;
}

const TEAM_SWATCHES = [
  "#18181B",
  "#059669",
  "#D97706",
  "#DC2626",
  "#2563EB",
  "#7C3AED",
  "#0F766E",
];

export const BallotSetupTab: React.FC<BallotSetupTabProps> = ({
  election,
  teams,
  positions,
  candidates,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<"teams" | "positions" | "candidates">("teams");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [teamName, setTeamName] = useState("");
  const [teamCode, setTeamCode] = useState("");
  const [teamColor, setTeamColor] = useState(TEAM_SWATCHES[0]);
  const [teamTagline, setTeamTagline] = useState("");
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);

  const [posTitle, setPosTitle] = useState("");
  const [posDesc, setPosDesc] = useState("");
  const [posWinners, setPosWinners] = useState(1);
  const [editingPositionId, setEditingPositionId] = useState<string | null>(null);

  const [candName, setCandName] = useState("");
  const [candPosId, setCandPosId] = useState("");
  const [candTeamId, setCandTeamId] = useState("");
  const [candBio, setCandBio] = useState("");
  const [editingCandidateId, setEditingCandidateId] = useState<string | null>(null);

  useEffect(() => {
    setEditingTeamId(null);
    setEditingPositionId(null);
    setEditingCandidateId(null);
    setTeamName("");
    setTeamCode("");
    setTeamColor(TEAM_SWATCHES[0]);
    setTeamTagline("");
    setPosTitle("");
    setPosDesc("");
    setPosWinners(1);
    setCandName("");
    setCandPosId("");
    setCandTeamId("");
    setCandBio("");
    setError(null);
  }, [election?.id]);

  if (!election) {
    return (
      <div className="boto-surface rounded-2xl p-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Select or create an election first to set up teams, positions, and candidates.
      </div>
    );
  }

  const isClosedOrEnded =
    Boolean(election.deleted_at) ||
    election.status === "closed" ||
    election.status === "archived" ||
    new Date(election.ends_at).getTime() <= Date.now();
  const isActiveFrozen = !isClosedOrEnded && election.status === "active";
  const isLocked = election.status !== "draft" || isClosedOrEnded;

  const startEditTeam = (team: Team) => {
    if (isLocked) return;
    setEditingTeamId(team.id);
    setTeamName(team.name);
    setTeamCode(team.short_code);
    setTeamColor(team.color_hex || TEAM_SWATCHES[0]);
    setTeamTagline(team.tagline);
    setError(null);
  };

  const cancelEditTeam = () => {
    setEditingTeamId(null);
    setTeamName("");
    setTeamCode("");
    setTeamColor(TEAM_SWATCHES[0]);
    setTeamTagline("");
    setError(null);
  };

  const addTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || isLocked) return;
    setBusy(true);
    setError(null);
    try {
      if (editingTeamId) {
        await updateDoc(doc(db, "elections", election.id, "teams", editingTeamId), {
          name: teamName.trim(),
          shortCode: teamCode.trim().toUpperCase(),
          colorHex: teamColor,
          tagline: teamTagline.trim(),
          updatedAt: serverTimestamp(),
        });
        await logAdminEvent(election.id, "TEAM_UPDATED", {
          teamId: editingTeamId,
          name: teamName.trim(),
        });
        cancelEditTeam();
      } else {
        const teamId = makeId("team");
        await setDoc(doc(db, "elections", election.id, "teams", teamId), {
          electionId: election.id,
          electionStatus: election.status,
          name: teamName.trim(),
          shortCode: teamCode.trim().toUpperCase(),
          colorHex: teamColor,
          tagline: teamTagline.trim(),
          sortOrder: teams.length,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAdminEvent(election.id, "TEAM_ADDED", { name: teamName.trim() });
        setTeamName("");
        setTeamCode("");
        setTeamTagline("");
      }
      onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editingTeamId
          ? "Could not update team."
          : "Could not add team.",
      );
    } finally {
      setBusy(false);
    }
  };

  const deleteTeam = async (id: string) => {
    if (!db || isLocked) return;
    setBusy(true);
    setError(null);
    try {
      const affectedCandidates = candidates.filter((c) => c.team_id === id);
      const ops: BatchOp[] = [
        (b) => b.delete(doc(db!, "elections", election.id, "teams", id)),
        ...affectedCandidates.map<BatchOp>((cand) => (b) =>
          b.update(doc(db!, "elections", election.id, "candidates", cand.id), {
            teamId: null,
            updatedAt: serverTimestamp(),
          }),
        ),
      ];
      await commitChunkedOps(db, ops, 400);
      await logAdminEvent(election.id, "TEAM_REMOVED", {
        teamId: id,
        unlinkedCandidates: affectedCandidates.length,
      });
      if (editingTeamId === id) {
        cancelEditTeam();
      }
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete team.");
    } finally {
      setBusy(false);
    }
  };

  const startEditPosition = (pos: Position) => {
    if (isLocked) return;
    setEditingPositionId(pos.id);
    setPosTitle(pos.title);
    setPosDesc(pos.description);
    setPosWinners(pos.max_winners);
    setError(null);
  };

  const cancelEditPosition = () => {
    setEditingPositionId(null);
    setPosTitle("");
    setPosDesc("");
    setPosWinners(1);
    setError(null);
  };

  const addPosition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || isLocked) return;
    setBusy(true);
    setError(null);
    try {
      if (editingPositionId) {
        await updateDoc(doc(db, "elections", election.id, "positions", editingPositionId), {
          title: posTitle.trim(),
          description: posDesc.trim(),
          maxWinners: posWinners,
          updatedAt: serverTimestamp(),
        });
        await logAdminEvent(election.id, "POSITION_UPDATED", {
          positionId: editingPositionId,
          title: posTitle.trim(),
        });
        cancelEditPosition();
      } else {
        const positionId = makeId("pos");
        await setDoc(doc(db, "elections", election.id, "positions", positionId), {
          electionId: election.id,
          electionStatus: election.status,
          title: posTitle.trim(),
          description: posDesc.trim(),
          maxWinners: posWinners,
          sortOrder: positions.length,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAdminEvent(election.id, "POSITION_ADDED", { title: posTitle.trim() });
        setPosTitle("");
        setPosDesc("");
        setPosWinners(1);
      }
      onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editingPositionId
          ? "Could not update position."
          : "Could not add position.",
      );
    } finally {
      setBusy(false);
    }
  };

  const deletePosition = async (id: string) => {
    if (!db || isLocked) return;
    setBusy(true);
    setError(null);
    try {
      const affectedCandidates = candidates.filter((c) => c.position_id === id);
      const ops: BatchOp[] = [
        ...affectedCandidates.map<BatchOp>((cand) => (b) =>
          b.delete(doc(db!, "elections", election.id, "candidates", cand.id)),
        ),
        (b) => b.delete(doc(db!, "elections", election.id, "positions", id)),
      ];
      await commitChunkedOps(db, ops, 400);
      await logAdminEvent(election.id, "POSITION_REMOVED", {
        positionId: id,
        removedCandidates: affectedCandidates.length,
      });
      if (editingPositionId === id) {
        cancelEditPosition();
      }
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete position.");
    } finally {
      setBusy(false);
    }
  };

  const startEditCandidate = (cand: Candidate) => {
    if (isLocked) return;
    setEditingCandidateId(cand.id);
    setCandName(cand.full_name);
    setCandPosId(cand.position_id);
    setCandTeamId(cand.team_id ?? "");
    setCandBio(cand.platform_summary);
    setError(null);
  };

  const cancelEditCandidate = () => {
    setEditingCandidateId(null);
    setCandName("");
    setCandPosId("");
    setCandTeamId("");
    setCandBio("");
    setError(null);
  };

  const addCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || isLocked) return;
    const targetPos = candPosId || positions[0]?.id;
    if (!targetPos) {
      setError("Create at least one position first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (editingCandidateId) {
        await updateDoc(doc(db, "elections", election.id, "candidates", editingCandidateId), {
          positionId: targetPos,
          teamId: candTeamId || null,
          fullName: candName.trim(),
          platformSummary: candBio.trim(),
          updatedAt: serverTimestamp(),
        });
        await logAdminEvent(election.id, "CANDIDATE_UPDATED", {
          candidateId: editingCandidateId,
          fullName: candName.trim(),
          positionId: targetPos,
        });
        cancelEditCandidate();
      } else {
        const candId = makeId("cand");
        const payload: Record<string, unknown> = {
          electionId: election.id,
          electionStatus: election.status,
          positionId: targetPos,
          fullName: candName.trim(),
          platformSummary: candBio.trim(),
          sortOrder: candidates.filter((c) => c.position_id === targetPos).length,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (candTeamId) {
          payload.teamId = candTeamId;
        }
        await setDoc(doc(db, "elections", election.id, "candidates", candId), payload);
        await logAdminEvent(election.id, "CANDIDATE_ADDED", {
          fullName: candName.trim(),
          positionId: targetPos,
        });
        setCandName("");
        setCandBio("");
      }
      onRefresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editingCandidateId
          ? "Could not update candidate."
          : "Could not add candidate.",
      );
    } finally {
      setBusy(false);
    }
  };

  const deleteCandidate = async (id: string) => {
    if (!db || isLocked) return;
    await deleteDoc(doc(db, "elections", election.id, "candidates", id));
    await logAdminEvent(election.id, "CANDIDATE_REMOVED", { candidateId: id });
    if (editingCandidateId === id) {
      cancelEditCandidate();
    }
    onRefresh();
  };

  return (
    <div className="space-y-8">
      <div className="boto-surface inline-flex flex-wrap gap-1.5 rounded-2xl p-1.5">
        {(
          [
            ["teams", `Teams (${teams.length})`, Flag],
            ["positions", `Positions (${positions.length})`, ListOrdered],
            ["candidates", `Candidates (${candidates.length})`, UserPlus],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => {
              setSubTab(key);
              setError(null);
            }}
            className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition ${
              subTab === key
                ? "boto-pill-active"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.05] dark:hover:text-zinc-100"
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {isLocked && (
        <div className="flex items-start gap-4 rounded-2xl bg-amber-500/10 p-5 text-amber-900 dark:bg-amber-500/12 dark:text-amber-200">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold">
              {isActiveFrozen
                ? "Polls Open — Ballot Roster Frozen"
                : "Election Closed — Ballot Configuration Locked"}
            </div>
            <p className="mt-1 text-[13px] leading-relaxed text-amber-800/85 dark:text-amber-200/85">
              {isActiveFrozen
                ? `Polls are currently open for ${election.title}. Teams, positions, and candidates are frozen so every voter receives an identical ballot.`
                : `Voting has ended for ${election.title}. Teams, positions, and candidates are archived in read-only mode to safeguard ballot and tally integrity.`}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-red-500/10 px-5 py-3.5 text-sm text-red-700 dark:bg-red-500/12 dark:text-red-300">
          {error}
        </div>
      )}

      {subTab === "teams" && (
        <div className={isLocked ? "w-full" : "grid grid-cols-1 gap-7 lg:grid-cols-3 lg:gap-8"}>
          {!isLocked && (
            <form
              onSubmit={addTeam}
              className="boto-surface space-y-5 self-start rounded-2xl p-6 sm:p-7"
            >
              <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                {editingTeamId ? "Edit Team / Slate" : "Add Team / Slate"}
              </h3>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Team Name
                </label>
                <input
                  required
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="e.g., Unity Alliance"
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Short Code (Badge)
                </label>
                <input
                  required
                  maxLength={10}
                  value={teamCode}
                  onChange={(e) => setTeamCode(e.target.value.toUpperCase())}
                  placeholder="e.g., UNITY"
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 font-mono text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>
              <div>
                <label className="mb-2 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Accent Color
                </label>
                <div className="flex flex-wrap gap-2.5">
                  {TEAM_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setTeamColor(hex)}
                      className={`h-8 w-8 rounded-full border-2 transition ${
                        teamColor === hex
                          ? "scale-110 border-zinc-950 ring-2 ring-zinc-300 dark:border-zinc-100 dark:ring-zinc-700"
                          : "border-transparent"
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Select color ${hex}`}
                    />
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Tagline (Optional)
                </label>
                <input
                  value={teamTagline}
                  onChange={(e) => setTeamTagline(e.target.value)}
                  placeholder="e.g., Progress Through Transparency"
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>
              <div className="flex gap-2.5 pt-1">
                <button
                  disabled={busy}
                  className="boto-btn-primary h-10 flex-1 rounded-xl text-sm font-semibold disabled:opacity-50"
                >
                  {editingTeamId ? "Save Changes" : "Add Team"}
                </button>
                {editingTeamId && (
                  <button
                    type="button"
                    onClick={cancelEditTeam}
                    disabled={busy}
                    className="boto-inset h-10 rounded-xl px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-200/80 disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          )}

          <div className={isLocked ? "space-y-3.5" : "space-y-3.5 lg:col-span-2"}>
            {teams.length === 0 ? (
              <EmptyState text="No teams added yet. Candidates without a team appear as Independent." />
            ) : (
              teams.map((team) => (
                <div
                  key={team.id}
                  className={`boto-surface flex items-center justify-between gap-4 rounded-2xl px-6 py-5 transition ${
                    editingTeamId === team.id
                      ? "ring-2 ring-zinc-900 dark:ring-zinc-200"
                      : ""
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    <span
                      className="h-4 w-4 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/15"
                      style={{ backgroundColor: team.color_hex }}
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-50">
                          {team.name}
                        </span>
                        <span className="boto-inset rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                          {team.short_code}
                        </span>
                      </div>
                      {team.tagline && (
                        <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
                          {team.tagline}
                        </p>
                      )}
                    </div>
                  </div>
                  {isLocked ? (
                    <span className="boto-inset rounded-lg px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-500 dark:text-zinc-400">
                      Archived
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditTeam(team)}
                        className="rounded-lg p-2 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100"
                        aria-label={`Edit ${team.name}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteTeam(team.id)}
                        className="rounded-lg p-2 text-zinc-400 transition hover:bg-red-500/10 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                        aria-label={`Delete ${team.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === "positions" && (
        <div className={isLocked ? "w-full" : "grid grid-cols-1 gap-7 lg:grid-cols-3 lg:gap-8"}>
          {!isLocked && (
            <form
              onSubmit={addPosition}
              className="boto-surface space-y-5 self-start rounded-2xl p-6 sm:p-7"
            >
              <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                {editingPositionId ? "Edit Ballot Position" : "Add Ballot Position"}
              </h3>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Position Title
                </label>
                <input
                  required
                  value={posTitle}
                  onChange={(e) => setPosTitle(e.target.value)}
                  placeholder="e.g., President"
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Winner Slots (Seats)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={posWinners}
                  onChange={(e) => setPosWinners(Number(e.target.value) || 1)}
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 font-mono text-sm tabular-nums focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Description (Optional)
                </label>
                <textarea
                  rows={2}
                  value={posDesc}
                  onChange={(e) => setPosDesc(e.target.value)}
                  placeholder="Role responsibilities shown to voters"
                  className="w-full rounded-xl border border-zinc-300/90 px-3.5 py-2.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>
              <div className="flex gap-2.5 pt-1">
                <button
                  disabled={busy}
                  className="boto-btn-primary h-10 flex-1 rounded-xl text-sm font-semibold disabled:opacity-50"
                >
                  {editingPositionId ? "Save Changes" : "Add Position"}
                </button>
                {editingPositionId && (
                  <button
                    type="button"
                    onClick={cancelEditPosition}
                    disabled={busy}
                    className="boto-inset h-10 rounded-xl px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-200/80 disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          )}

          <div className={isLocked ? "space-y-3.5" : "space-y-3.5 lg:col-span-2"}>
            {positions.length === 0 ? (
              <EmptyState text="No positions created yet. Add President, Vice-President, Secretary, or custom seats." />
            ) : (
              positions.map((pos, idx) => (
                <div
                  key={pos.id}
                  className={`boto-surface flex items-center justify-between gap-4 rounded-2xl px-6 py-5 transition ${
                    editingPositionId === pos.id
                      ? "ring-2 ring-zinc-900 dark:ring-zinc-200"
                      : ""
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-bold text-zinc-400 tabular-nums dark:text-zinc-500">
                        #{idx + 1}
                      </span>
                      <span className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-50">
                        {pos.title}
                      </span>
                      <span className="boto-inset rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                        {pos.max_winners} winner{pos.max_winners > 1 ? "s" : ""}
                      </span>
                    </div>
                    {pos.description && (
                      <p className="mt-1.5 text-[13px] text-zinc-500 dark:text-zinc-400">
                        {pos.description}
                      </p>
                    )}
                  </div>
                  {isLocked ? (
                    <span className="boto-inset rounded-lg px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-500 dark:text-zinc-400">
                      Archived
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditPosition(pos)}
                        className="rounded-lg p-2 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100"
                        aria-label={`Edit ${pos.title}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePosition(pos.id)}
                        className="rounded-lg p-2 text-zinc-400 transition hover:bg-red-500/10 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                        aria-label={`Delete ${pos.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === "candidates" && (
        <div className={isLocked ? "w-full" : "grid grid-cols-1 gap-7 lg:grid-cols-3 lg:gap-8"}>
          {!isLocked && (
            <form
              onSubmit={addCandidate}
              className="boto-surface space-y-5 self-start rounded-2xl p-6 sm:p-7"
            >
              <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                {editingCandidateId ? "Edit Candidate" : "Add Candidate"}
              </h3>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Full Name
                </label>
                <input
                  required
                  value={candName}
                  onChange={(e) => setCandName(e.target.value)}
                  placeholder="e.g., Maria Santos"
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Position
                </label>
                <select
                  value={candPosId || positions[0]?.id || ""}
                  onChange={(e) => setCandPosId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-zinc-300/90 bg-white px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                >
                  {positions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Team / Slate
                </label>
                <select
                  value={candTeamId}
                  onChange={(e) => setCandTeamId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-zinc-300/90 bg-white px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                >
                  <option value="">Independent (No Team)</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.short_code} — {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-zinc-600 dark:text-zinc-400">
                  Platform Summary
                </label>
                <textarea
                  rows={2}
                  value={candBio}
                  onChange={(e) => setCandBio(e.target.value)}
                  placeholder="Key advocacy shown on Android ballot"
                  className="w-full rounded-xl border border-zinc-300/90 px-3.5 py-2.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>
              <div className="flex gap-2.5 pt-1">
                <button
                  disabled={busy || positions.length === 0}
                  className="boto-btn-primary h-10 flex-1 rounded-xl text-sm font-semibold disabled:opacity-50"
                >
                  {editingCandidateId ? "Save Changes" : "Add Candidate"}
                </button>
                {editingCandidateId && (
                  <button
                    type="button"
                    onClick={cancelEditCandidate}
                    disabled={busy}
                    className="boto-inset h-10 rounded-xl px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-200/80 disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          )}

          <div className={isLocked ? "space-y-5" : "space-y-5 lg:col-span-2"}>
            {positions.length === 0 ? (
              <EmptyState text="Create positions first before adding candidates." />
            ) : (
              positions.map((pos) => {
                const posCands = candidates.filter((c) => c.position_id === pos.id);
                return (
                  <div
                    key={pos.id}
                    className="boto-surface rounded-2xl p-6"
                  >
                    <h4 className="mb-4 text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                      {pos.title} ({posCands.length})
                    </h4>
                    {posCands.length === 0 ? (
                      <p className="text-[13px] text-zinc-400 dark:text-zinc-500">
                        No candidates assigned yet.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {posCands.map((cand) => {
                          const team = teams.find((t) => t.id === cand.team_id);
                          return (
                            <div
                              key={cand.id}
                              className={`boto-inset flex items-center justify-between gap-4 rounded-xl px-4 py-3.5 transition ${
                                editingCandidateId === cand.id
                                  ? "ring-2 ring-zinc-900 dark:ring-zinc-200"
                                  : ""
                              }`}
                            >
                              <div>
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                                    {cand.full_name}
                                  </span>
                                  {team ? (
                                    <span
                                      className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-800 dark:text-zinc-100"
                                      style={{
                                        backgroundColor: `${team.color_hex}22`,
                                      }}
                                    >
                                      <span
                                        className="h-2 w-2 rounded-full"
                                        style={{ backgroundColor: team.color_hex }}
                                      />
                                      {team.short_code}
                                    </span>
                                  ) : (
                                    <span className="boto-inset-raised rounded-md px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                                      Independent
                                    </span>
                                  )}
                                </div>
                                {cand.platform_summary && (
                                  <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
                                    {cand.platform_summary}
                                  </p>
                                )}
                              </div>
                              {isLocked ? (
                                <span className="boto-inset-raised rounded-md px-2.5 py-1 font-mono text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                                  Archived
                                </span>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => startEditCandidate(cand)}
                                    className="rounded-lg p-2 text-zinc-400 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100"
                                    aria-label={`Edit ${cand.full_name}`}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteCandidate(cand.id)}
                                    className="rounded-lg p-2 text-zinc-400 transition hover:bg-red-500/10 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                                    aria-label={`Delete ${cand.full_name}`}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const EmptyState: React.FC<{ text: string }> = ({ text }) => (
  <div className="boto-surface rounded-2xl p-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
    {text}
  </div>
);
