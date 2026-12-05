import React, { useState } from "react";
import { X, Calendar, Sliders, Copy, CheckCircle2 } from "lucide-react";
import { supabase, logAdminEvent } from "../lib/supabase";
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
  const inOneHour = new Date(now.getTime() + 60 * 60 * 1000);
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const [step, setStep] = useState<1 | 2>(1);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startsAt, setStartsAt] = useState(toLocalDatetimeInput(inOneHour));
  const [endsAt, setEndsAt] = useState(toLocalDatetimeInput(tomorrow));
  const [cloneFromId, setCloneFromId] = useState("");

  const [weights, setWeights] = useState({ ...DEFAULT_BOTO_WEIGHTS });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const weightSum =
    weights.mss + weights.cs + weights.pss + weights.wcs + weights.wri;
  const weightsValid = Math.abs(weightSum - 1.0) <= 0.001;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (!title.trim()) {
      setError("Please enter an election title.");
      return;
    }
    const startIso = new Date(startsAt).toISOString();
    const endIso = new Date(endsAt).toISOString();
    if (new Date(endIso) <= new Date(startIso)) {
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
      const { data: created, error: insertErr } = await supabase
        .from("elections")
        .insert({
          title: title.trim(),
          description: description.trim(),
          status: "draft",
          starts_at: startIso,
          ends_at: endIso,
          weight_mss: weights.mss,
          weight_cs: weights.cs,
          weight_pss: weights.pss,
          weight_wcs: weights.wcs,
          weight_wri: weights.wri,
        })
        .select()
        .single();

      if (insertErr || !created) {
        throw insertErr ?? new Error("Failed to create election.");
      }

      if (cloneFromId) {
        const [{ data: srcTeams }, { data: srcPositions }] = await Promise.all([
          supabase.from("teams").select("*").eq("election_id", cloneFromId),
          supabase.from("positions").select("*").eq("election_id", cloneFromId),
        ]);

        if (srcTeams && srcTeams.length > 0) {
          await supabase.from("teams").insert(
            srcTeams.map((t) => ({
              election_id: created.id,
              name: t.name,
              short_code: t.short_code,
              color_hex: t.color_hex,
              tagline: t.tagline,
              sort_order: t.sort_order,
            })),
          );
        }

        if (srcPositions && srcPositions.length > 0) {
          await supabase.from("positions").insert(
            srcPositions.map((p) => ({
              election_id: created.id,
              title: p.title,
              description: p.description,
              max_winners: p.max_winners,
              sort_order: p.sort_order,
            })),
          );
        }
      }

      await logAdminEvent(created.id, "ELECTION_CREATED", {
        title: created.title,
        cloned_from: cloneFromId || null,
      });

      onCreated(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create election.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Create New Election</h2>
            <p className="text-xs text-slate-500">Step {step} of 2 — {step === 1 ? "Details & Schedule" : "BOTO Model Weights"}</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          {step === 1 ? (
            <>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Election Title
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., 2026 Student Government General Election"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-800 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Description (Optional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Brief voter-facing instructions or election scope"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-800 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    <Calendar className="h-4 w-4 text-slate-400" /> Voting Opens
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-800 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    <Calendar className="h-4 w-4 text-slate-400" /> Voting Closes & Results Unlock
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-800 focus:outline-none"
                  />
                </div>
              </div>

              {existingElections.length > 0 && (
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    <Copy className="h-4 w-4 text-slate-400" /> Copy Teams & Positions From (Optional)
                  </label>
                  <select
                    value={cloneFromId}
                    onChange={(e) => setCloneFromId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-blue-800 focus:outline-none"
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

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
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
                  className="rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#15296B]"
                >
                  Next: BOTO Weights
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <Sliders className="h-4 w-4 text-[#1E3A8A]" /> BOTO Framework Weights
                  </span>
                  <button
                    type="button"
                    onClick={() => setWeights({ ...DEFAULT_BOTO_WEIGHTS })}
                    className="text-xs font-semibold text-[#1E3A8A] hover:underline"
                  >
                    Reset to Study Default
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                      <label className="mb-1 block text-xs font-medium text-slate-600">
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
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-blue-800 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 text-sm">
                  <span className="text-slate-600">Total Weight Sum (must equal 1.00):</span>
                  <span
                    className={`font-mono font-bold ${
                      weightsValid ? "text-emerald-700" : "text-red-600"
                    }`}
                  >
                    {weightSum.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={saving || !weightsValid}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#15296B] disabled:opacity-50"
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
