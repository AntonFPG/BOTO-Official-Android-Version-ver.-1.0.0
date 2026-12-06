import React, { useEffect, useState } from "react";
import {
  Timestamp,
  collection,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { X, Calendar, Sliders, Copy, CheckCircle2 } from "lucide-react";
import { auth, commitChunkedOps, db, logAdminEvent, makeId, type BatchOp } from "../lib/firebase";
import { DEFAULT_BOTO_WEIGHTS } from "../lib/botoEngine";
import type { Election } from "../types/election";

interface CreateElectionModalProps {
  existingElections: Election[];
  onClose: () => void;
  onCreated: (electionId: string) => void;
}

function toLocalDatetimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const CreateElectionModal: React.FC<CreateElectionModalProps> = ({
  existingElections,
  onClose,
  onCreated,
}) => {
  const now = new Date();
  const inFiveMinutes = new Date(now.getTime() + 5 * 60 * 1000);
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const [step, setStep] = useState<1 | 2>(1);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startsAt, setStartsAt] = useState(toLocalDatetimeInput(inFiveMinutes));
  const [endsAt, setEndsAt] = useState(toLocalDatetimeInput(tomorrow));
  const [resultsWindowMinutes, setResultsWindowMinutes] = useState("1440");
  const [cloneFromId, setCloneFromId] = useState("");

  const [weights, setWeights] = useState({ ...DEFAULT_BOTO_WEIGHTS });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const weightSum =
    weights.mss + weights.cs + weights.pss + weights.wcs + weights.wri;
  const weightsValid = Math.abs(weightSum - 1.0) <= 0.001;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const database = db;
    const currentUser = auth?.currentUser;
    if (!database || !currentUser) return;
    if (!title.trim()) {
      setError("Please enter an election title.");
      return;
    }
    const startDate = new Date(startsAt);
    const endDate = new Date(endsAt);
    if (endDate <= startDate) {
      setError("End time must be after start time.");
      return;
    }
    if (!weightsValid) {
      setError("BOTO indicator weights must sum to 1.00.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const electionId = makeId("elec");
      await setDoc(doc(database, "elections", electionId), {
        title: title.trim(),
        description: description.trim(),
        status: "draft",
        startsAt: Timestamp.fromDate(startDate),
        endsAt: Timestamp.fromDate(endDate),
        weightMss: weights.mss,
        weightCs: weights.cs,
        weightPss: weights.pss,
        weightWcs: weights.wcs,
        weightWri: weights.wri,
        resultsWindowMinutes: Number(resultsWindowMinutes) || 1440,
        createdBy: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (cloneFromId) {
        const [srcTeamsSnap, srcPosSnap] = await Promise.all([
          getDocs(collection(database, "elections", cloneFromId, "teams")),
          getDocs(collection(database, "elections", cloneFromId, "positions")),
        ]);

        const ops: BatchOp[] = [];
        srcTeamsSnap.docs.forEach((tDoc) => {
          const t = tDoc.data();
          const newTeamId = makeId("team");
          const teamRef = doc(database, "elections", electionId, "teams", newTeamId);
          ops.push((b) =>
            b.set(teamRef, {
              electionId,
              electionStatus: "draft",
              name: String(t.name ?? ""),
              shortCode: String(t.shortCode ?? ""),
              colorHex: String(t.colorHex ?? "#18181B"),
              tagline: String(t.tagline ?? ""),
              sortOrder: Number(t.sortOrder ?? 0),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          );
        });

        srcPosSnap.docs.forEach((pDoc) => {
          const p = pDoc.data();
          const newPosId = makeId("pos");
          const posRef = doc(database, "elections", electionId, "positions", newPosId);
          ops.push((b) =>
            b.set(posRef, {
              electionId,
              electionStatus: "draft",
              title: String(p.title ?? ""),
              description: String(p.description ?? ""),
              maxWinners: Number(p.maxWinners ?? 1),
              sortOrder: Number(p.sortOrder ?? 0),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          );
        });

        if (ops.length > 0) {
          await commitChunkedOps(database, ops, 400);
        }
      }

      await logAdminEvent(electionId, "ELECTION_CREATED", {
        title: title.trim(),
        clonedFrom: cloneFromId || null,
      });

      onCreated(electionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create election.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-election-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <div className="boto-surface flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200/60 px-5 py-4 sm:px-7 sm:py-5 dark:border-white/[0.06]">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="create-election-title"
                className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50"
              >
                Create New Election
              </h2>
              <span className="boto-inset rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-600 dark:text-zinc-300">
                Step {step} / 2
              </span>
            </div>
            <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
              {step === 1 ? "Details & Schedule" : "BOTO Model Weights"}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 overflow-y-auto p-5 sm:p-7">
          {error && (
            <div className="rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-300">
              {error}
            </div>
          )}

          {step === 1 ? (
            <>
              <div>
                <label className="mb-2 block text-[13px] font-medium text-zinc-700 dark:text-zinc-300">
                  Election Title
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., 2026 Student Government General Election"
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>

              <div>
                <label className="mb-2 block text-[13px] font-medium text-zinc-700 dark:text-zinc-300">
                  Description (Optional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Brief voter-facing instructions or election scope"
                  className="w-full rounded-xl border border-zinc-300/90 px-3.5 py-2.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-zinc-700 dark:text-zinc-300">
                    <Calendar className="h-3.5 w-3.5 text-zinc-400" /> Voting Opens
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                  />
                </div>
                <div>
                  <label className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-zinc-700 dark:text-zinc-300">
                    <Calendar className="h-3.5 w-3.5 text-zinc-400" /> Voting Closes & Unlock
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                  />
                </div>
              </div>

              <div>
                <label className="mb-2 block text-[13px] font-medium text-zinc-700 dark:text-zinc-300">
                  Results Visible For (Minutes)
                </label>
                <input
                  type="number"
                  min="10"
                  max="525600"
                  required
                  value={resultsWindowMinutes}
                  onChange={(e) => setResultsWindowMinutes(e.target.value)}
                  className="h-10 w-full rounded-xl border border-zinc-300/90 px-3.5 font-mono text-sm tabular-nums focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                />
                <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Duration results remain accessible to voters after unlock (default 1440 = 24 hours).
                </p>
              </div>

              {existingElections.length > 0 && (
                <div>
                  <label className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-zinc-700 dark:text-zinc-300">
                    <Copy className="h-3.5 w-3.5 text-zinc-400" /> Copy Teams & Positions From (Optional)
                  </label>
                  <select
                    value={cloneFromId}
                    onChange={(e) => setCloneFromId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-zinc-300/90 bg-white px-3.5 text-sm focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                  >
                    <option value="">Start completely fresh</option>
                    {existingElections.map((el) => (
                      <option key={el.id} value={el.id}>
                        {el.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-3 border-t border-zinc-200/60 pt-5 dark:border-white/[0.06]">
                <button
                  type="button"
                  onClick={onClose}
                  className="boto-inset h-10 rounded-xl px-4 text-sm font-medium text-zinc-700 transition hover:bg-zinc-200/70 dark:text-zinc-200 dark:hover:bg-white/[0.08]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!title.trim()) {
                      setError("Please enter an election title.");
                      return;
                    }
                    setError(null);
                    setStep(2);
                  }}
                  className="boto-btn-primary h-10 rounded-xl px-5 text-sm font-semibold"
                >
                  Next: BOTO Weights
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="boto-inset rounded-xl p-5">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    <Sliders className="h-4 w-4 text-zinc-500 dark:text-zinc-400" /> BOTO Framework Weights
                  </span>
                  <button
                    type="button"
                    onClick={() => setWeights({ ...DEFAULT_BOTO_WEIGHTS })}
                    className="text-xs font-semibold text-zinc-900 hover:underline dark:text-zinc-100"
                  >
                    Reset to Study Default
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {(
                    [
                      ["mss", "MSS — Majority Support (0.25)"],
                      ["cs", "CS — Top-3 Consensus (0.20)"],
                      ["pss", "PSS — Preference Strength (0.25)"],
                      ["wcs", "WCS — Competitiveness (0.10)"],
                      ["wri", "WRI — Representation (0.20)"],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key}>
                      <label className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                        {label}
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        max="1"
                        value={weights[key]}
                        onChange={(e) =>
                          setWeights((prev) => ({
                            ...prev,
                            [key]: Number(e.target.value) || 0,
                          }))
                        }
                        className="h-10 w-full rounded-xl border border-zinc-300/90 bg-white px-3.5 font-mono text-sm tabular-nums focus:border-zinc-900 focus:outline-none dark:border-white/[0.11] dark:focus:border-zinc-300"
                      />
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-zinc-200/60 pt-4 text-sm dark:border-white/[0.06]">
                  <span className="text-[13px] text-zinc-600 dark:text-zinc-400">
                    Total Weight Sum (must equal 1.00):
                  </span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      weightsValid
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {weightSum.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="flex justify-between gap-3 border-t border-zinc-200/60 pt-5 dark:border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="boto-inset h-10 rounded-xl px-4 text-sm font-medium text-zinc-700 transition hover:bg-zinc-200/70 dark:text-zinc-200 dark:hover:bg-white/[0.08]"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={saving || !weightsValid}
                  className="boto-btn-primary inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-semibold disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {saving ? "Creating..." : "Create Draft Election"}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};
