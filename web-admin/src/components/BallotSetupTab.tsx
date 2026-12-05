import React, { useState } from "react";
import { deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { Flag, ListOrdered, UserPlus, Trash2, Lock } from "lucide-react";
import { db, logAdminEvent, makeId } from "../lib/firebase";
import type { Candidate, Election, Position, Team } from "../types/election";

interface BallotSetupTabProps {
  election: Election | null;
  teams: Team[];
  positions: Position[];
  candidates: Candidate[];
  onRefresh: () => void;
}

const TEAM_SWATCHES = [
  "#1E3A8A",
  "#059669",
  "#D97706",
  "#DC2626",
  "#7C3AED",
  "#0F766E",
  "#BE185D",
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

  const [posTitle, setPosTitle] = useState("");
  const [posDesc, setPosDesc] = useState("");
  const [posWinners, setPosWinners] = useState(1);

  const [candName, setCandName] = useState("");
  const [candPosId, setCandPosId] = useState("");
  const [candTeamId, setCandTeamId] = useState("");
  const [candBio, setCandBio] = useState("");

  if (!election) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Select or create an election first to set up teams, positions, and candidates.
      </div>
    );
  }

  const isLocked =
    election.status === "closed" ||
    election.status === "archived" ||
    new Date(election.ends_at).getTime() <= Date.now();

  const addTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || isLocked) return;
    setBusy(true);
    setError(null);
    try {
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
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add team.");
    } finally {
      setBusy(false);
    }
  };

  const deleteTeam = async (id: string) => {
    if (!db || isLocked) return;
    await deleteDoc(doc(db, "elections", election.id, "teams", id));
    await logAdminEvent(election.id, "TEAM_REMOVED", { teamId: id });
    onRefresh();
  };

  const addPosition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || isLocked) return;
    setBusy(true);
    setError(null);
    try {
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
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add position.");
    } finally {
      setBusy(false);
    }
  };

  const deletePosition = async (id: string) => {
    if (!db || isLocked) return;
    await deleteDoc(doc(db, "elections", election.id, "positions", id));
    await logAdminEvent(election.id, "POSITION_REMOVED", { positionId: id });
    onRefresh();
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
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add candidate.");
    } finally {
      setBusy(false);
    }
  };

  const deleteCandidate = async (id: string) => {
    if (!db || isLocked) return;
    await deleteDoc(doc(db, "elections", election.id, "candidates", id));
    await logAdminEvent(election.id, "CANDIDATE_REMOVED", { candidateId: id });
    onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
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
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
              subTab === key
                ? "bg-[#1E3A8A] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {isLocked && (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <div className="rounded-xl bg-amber-100 p-2.5 text-amber-800">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold">Election Closed — Ballot Configuration Locked</div>
            <p className="mt-0.5 text-xs text-amber-800/80">
              Voting has ended for {election.title}. Teams, positions, and candidates are archived in read-only mode to safeguard ballot and tally integrity.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {subTab === "teams" && (
        <div className={isLocked ? "w-full" : "grid grid-cols-1 gap-6 lg:grid-cols-3"}>
          {!isLocked && (
            <form
              onSubmit={addTeam}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
            >
              <h3 className="text-base font-bold text-slate-900">Add Team / Slate</h3>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Team Name</label>
                <input
                  required
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="e.g., Unity Alliance"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Short Code (Badge)
                </label>
                <input
                  required
                  maxLength={10}
                  value={teamCode}
                  onChange={(e) => setTeamCode(e.target.value.toUpperCase())}
                  placeholder="e.g., UNITY"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                  Accent Color
                </label>
                <div className="flex flex-wrap gap-2">
                  {TEAM_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setTeamColor(hex)}
                      className={`h-7 w-7 rounded-full border-2 ${
                        teamColor === hex ? "border-slate-900 scale-110" : "border-transparent"
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Select color ${hex}`}
                    />
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Tagline (Optional)
                </label>
                <input
                  value={teamTagline}
                  onChange={(e) => setTeamTagline(e.target.value)}
                  placeholder="e.g., Progress Through Transparency"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                disabled={busy}
                className="w-full rounded-xl bg-[#1E3A8A] py-2.5 text-sm font-semibold text-white hover:bg-[#15296B] disabled:opacity-50"
              >
                Add Team
              </button>
            </form>
          )}

          <div className={isLocked ? "space-y-3" : "space-y-3 lg:col-span-2"}>
            {teams.length === 0 ? (
              <EmptyState text="No teams added yet. Candidates without a team appear as Independent." />
            ) : (
              teams.map((team) => (
                <div
                  key={team.id}
                  className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="h-4 w-4 rounded-full"
                      style={{ backgroundColor: team.color_hex }}
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{team.name}</span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-700">
                          {team.short_code}
                        </span>
                      </div>
                      {team.tagline && <p className="text-xs text-slate-500">{team.tagline}</p>}
                    </div>
                  </div>
                  {isLocked ? (
                    <span className="rounded bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">
                      Archived
                    </span>
                  ) : (
                    <button
                      onClick={() => deleteTeam(team.id)}
                      className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      aria-label={`Delete ${team.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === "positions" && (
        <div className={isLocked ? "w-full" : "grid grid-cols-1 gap-6 lg:grid-cols-3"}>
          {!isLocked && (
            <form
              onSubmit={addPosition}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
            >
              <h3 className="text-base font-bold text-slate-900">Add Ballot Position</h3>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Position Title
                </label>
                <input
                  required
                  value={posTitle}
                  onChange={(e) => setPosTitle(e.target.value)}
                  placeholder="e.g., President"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Winner Slots (Seats)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={posWinners}
                  onChange={(e) => setPosWinners(Number(e.target.value) || 1)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Description (Optional)
                </label>
                <textarea
                  rows={2}
                  value={posDesc}
                  onChange={(e) => setPosDesc(e.target.value)}
                  placeholder="Role responsibilities shown to voters"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                disabled={busy}
                className="w-full rounded-xl bg-[#1E3A8A] py-2.5 text-sm font-semibold text-white hover:bg-[#15296B] disabled:opacity-50"
              >
                Add Position
              </button>
            </form>
          )}

          <div className={isLocked ? "space-y-3" : "space-y-3 lg:col-span-2"}>
            {positions.length === 0 ? (
              <EmptyState text="No positions created yet. Add President, Vice-President, Secretary, or custom seats." />
            ) : (
              positions.map((pos, idx) => (
                <div
                  key={pos.id}
                  className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-400">
                        #{idx + 1}
                      </span>
                      <span className="font-semibold text-slate-900">{pos.title}</span>
                      <span className="rounded bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">
                        {pos.max_winners} winner{pos.max_winners > 1 ? "s" : ""}
                      </span>
                    </div>
                    {pos.description && (
                      <p className="mt-0.5 text-xs text-slate-500">{pos.description}</p>
                    )}
                  </div>
                  {isLocked ? (
                    <span className="rounded bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">
                      Archived
                    </span>
                  ) : (
                    <button
                      onClick={() => deletePosition(pos.id)}
                      className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      aria-label={`Delete ${pos.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === "candidates" && (
        <div className={isLocked ? "w-full" : "grid grid-cols-1 gap-6 lg:grid-cols-3"}>
          {!isLocked && (
            <form
              onSubmit={addCandidate}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
            >
              <h3 className="text-base font-bold text-slate-900">Add Candidate</h3>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Full Name</label>
                <input
                  required
                  value={candName}
                  onChange={(e) => setCandName(e.target.value)}
                  placeholder="e.g., Maria Santos"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Position</label>
                <select
                  value={candPosId || positions[0]?.id || ""}
                  onChange={(e) => setCandPosId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {positions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Team / Slate
                </label>
                <select
                  value={candTeamId}
                  onChange={(e) => setCandTeamId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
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
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Platform Summary
                </label>
                <textarea
                  rows={2}
                  value={candBio}
                  onChange={(e) => setCandBio(e.target.value)}
                  placeholder="Key advocacy shown on Android ballot"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                disabled={busy || positions.length === 0}
                className="w-full rounded-xl bg-[#1E3A8A] py-2.5 text-sm font-semibold text-white hover:bg-[#15296B] disabled:opacity-50"
              >
                Add Candidate
              </button>
            </form>
          )}

          <div className={isLocked ? "space-y-4" : "space-y-4 lg:col-span-2"}>
            {positions.length === 0 ? (
              <EmptyState text="Create positions first before adding candidates." />
            ) : (
              positions.map((pos) => {
                const posCands = candidates.filter((c) => c.position_id === pos.id);
                return (
                  <div
                    key={pos.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4"
                  >
                    <h4 className="mb-3 text-sm font-bold text-slate-900">
                      {pos.title} ({posCands.length})
                    </h4>
                    {posCands.length === 0 ? (
                      <p className="text-xs text-slate-400">No candidates assigned yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {posCands.map((cand) => {
                          const team = teams.find((t) => t.id === cand.team_id);
                          return (
                            <div
                              key={cand.id}
                              className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5"
                            >
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-semibold text-slate-900">
                                    {cand.full_name}
                                  </span>
                                  {team ? (
                                    <span
                                      className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold text-slate-800"
                                      style={{
                                        backgroundColor: `${team.color_hex}18`,
                                        border: `1px solid ${team.color_hex}40`,
                                      }}
                                    >
                                      <span
                                        className="h-2 w-2 rounded-full"
                                        style={{ backgroundColor: team.color_hex }}
                                      />
                                      {team.short_code}
                                    </span>
                                  ) : (
                                    <span className="rounded bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-600">
                                      Independent
                                    </span>
                                  )}
                                </div>
                                {cand.platform_summary && (
                                  <p className="mt-0.5 text-xs text-slate-500">
                                    {cand.platform_summary}
                                  </p>
                                )}
                              </div>
                              {isLocked ? (
                                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                                  Archived
                                </span>
                              ) : (
                                <button
                                  onClick={() => deleteCandidate(cand.id)}
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                  aria-label={`Delete ${cand.full_name}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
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
  <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
    {text}
  </div>
);
