import React, { useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trophy,
} from "lucide-react";
import { DEFAULT_BOTO_WEIGHTS, simulateWeightsOnResults } from "../lib/botoEngine";
import type {
  AuditLogEntry,
  BotoWeights,
  Election,
  OfficialResultsResponse,
  PositionResults,
} from "../types/election";

interface ResultsAndAuditTabProps {
  election: Election | null;
  results: OfficialResultsResponse | null;
  auditLogs: AuditLogEntry[];
}

export const ResultsAndAuditTab: React.FC<ResultsAndAuditTabProps> = ({
  election,
  results,
  auditLogs,
}) => {
  const [section, setSection] = useState<"results" | "audit">("results");
  const [expandedPositions, setExpandedPositions] = useState<Record<string, boolean>>({});
  const [simWeights, setSimWeights] = useState<BotoWeights | null>(null);
  const [auditFilter, setAuditFilter] = useState<"all" | "anomalies" | "admin">("all");

  const activeWeights: BotoWeights =
    simWeights ?? results?.election.weights ?? DEFAULT_BOTO_WEIGHTS;
  const simSum =
    activeWeights.mss +
    activeWeights.cs +
    activeWeights.pss +
    activeWeights.wcs +
    activeWeights.wri;

  const filteredLogs = useMemo(() => {
    return auditLogs.filter((entry) => {
      if (auditFilter === "anomalies") return entry.event_type.startsWith("ANOMALY_");
      if (auditFilter === "admin") return entry.actor_type === "admin";
      return true;
    });
  }, [auditLogs, auditFilter]);

  if (!election) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Select or create an election first to view BOTO results and audit logs.
      </div>
    );
  }

  const togglePosition = (posId: string) => {
    setExpandedPositions((prev) => ({ ...prev, [posId]: !prev[posId] }));
  };

  const exportCsv = () => {
    if (!results) return;
    const rows: string[] = [
      "position,boto_rank,candidate_name,team,boto_score,mss_raw,cs_raw,pss_raw,wcs_raw,wri_raw,plurality_votes,borda_score,approval_votes,copeland_score,is_irv_winner",
    ];
    for (const pos of results.positions) {
      for (const c of pos.candidates) {
        rows.push(
          [
            `"${pos.title.replace(/"/g, '""')}"`,
            c.boto_rank,
            `"${c.full_name.replace(/"/g, '""')}"`,
            `"${(c.team?.short_code ?? "Independent").replace(/"/g, '""')}"`,
            c.boto_score.toFixed(4),
            c.raw_indicators.mss.toFixed(4),
            c.raw_indicators.cs.toFixed(4),
            c.raw_indicators.pss.toFixed(4),
            c.raw_indicators.wcs.toFixed(4),
            c.raw_indicators.wri.toFixed(4),
            c.comparative.plurality_votes,
            c.comparative.borda_score,
            c.comparative.approval_votes,
            c.comparative.copeland_score,
            c.comparative.is_irv_winner,
          ].join(","),
        );
      }
    }
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `boto-official-results-${election.title.toLowerCase().replace(/\s+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Section Switcher + Export Controls */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            onClick={() => setSection("results")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
              section === "results"
                ? "bg-[#1E3A8A] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            Official Results & BOTO Lab
          </button>
          <button
            onClick={() => setSection("audit")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
              section === "audit"
                ? "bg-[#1E3A8A] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            Audit Log ({auditLogs.length})
          </button>
        </div>

        {section === "results" && results && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" /> Export CSV
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Printer className="h-4 w-4" /> Print Official Report
            </button>
          </div>
        )}
      </div>

      {section === "results" ? (
        !results ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Loading official BOTO analytics...
          </div>
        ) : (
          <div className="space-y-6">
            {/* Turnout & Status Header */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <StatTile
                label="Ballots Cast"
                value={String(results.overview.ballots_cast)}
                sub={`of ${results.overview.total_eligible_keys} eligible keys`}
              />
              <StatTile
                label="Official Turnout"
                value={`${results.overview.turnout_percent}%`}
                sub={`${results.overview.scanned_keys} pending submission`}
              />
              <StatTile
                label="Voter App Visibility"
                value={
                  new Date(results.server_now) >= new Date(results.election.ends_at) ||
                  results.election.status === "closed"
                    ? "Unlocked"
                    : "Time-Gated"
                }
                sub={`Ends ${new Date(results.election.ends_at).toLocaleString()}`}
              />
              <StatTile
                label="Positions Tallied"
                value={String(results.positions.length)}
                sub="BOTO + 5 Comparative Systems"
              />
            </div>

            {/* Team Standings */}
            {results.team_standings.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-6">
                <div className="mb-4 flex items-center gap-2">
                  <Trophy className="h-5 w-5 text-amber-500" />
                  <h3 className="text-base font-bold text-slate-900">Team / Slate Standings</h3>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {results.team_standings.map((team) => (
                    <div
                      key={team.team_id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className="h-3.5 w-3.5 rounded-full"
                          style={{ backgroundColor: team.color_hex }}
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {team.team_name}
                            </span>
                            <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">
                              {team.short_code}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">
                            {team.total_candidates} candidate{team.total_candidates > 1 ? "s" : ""} •
                            Avg BOTO {Number(team.avg_boto_score).toFixed(4)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-lg font-bold text-[#1E3A8A]">
                          {team.seats_won}
                        </p>
                        <p className="text-[11px] font-medium text-slate-500">seats</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Interactive Weight Sensitivity Explorer (What-If Simulation Only) */}
            <div className="no-print rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-[#1E3A8A]" />
                  <h3 className="text-base font-bold text-slate-900">
                    BOTO Weight Sensitivity Explorer
                  </h3>
                  {simWeights && (
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                      Previewing What-If Weights
                    </span>
                  )}
                </div>
                {simWeights && (
                  <button
                    onClick={() => setSimWeights(null)}
                    className="text-xs font-semibold text-[#1E3A8A] hover:underline"
                  >
                    Reset to Official Weights
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Inspect how shifting indicator weights affects candidate rankings in-memory without altering the official database configuration.
              </p>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {(
                  [
                    ["mss", "MSS"],
                    ["cs", "CS"],
                    ["pss", "PSS"],
                    ["wcs", "WCS"],
                    ["wri", "WRI"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                      <span>{label}</span>
                      <span className="font-mono">{activeWeights[key].toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.6}
                      step={0.05}
                      value={activeWeights[key]}
                      onChange={(e) =>
                        setSimWeights({
                          ...activeWeights,
                          [key]: Number(e.target.value),
                        })
                      }
                      className="mt-2 w-full accent-[#1E3A8A]"
                    />
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Simulated weight sum:{" "}
                <span
                  className={`font-mono font-bold ${
                    Math.abs(simSum - 1) <= 0.001 ? "text-emerald-700" : "text-amber-700"
                  }`}
                >
                  {simSum.toFixed(2)}
                </span>{" "}
                (normalize to 1.00 for canonical BOTO scale)
              </p>
            </div>

            {/* Per-Position Official BOTO Tables + Comparative Methods */}
            {results.positions.map((pos) => (
              <PositionResultCard
                key={pos.position_id}
                position={pos}
                simWeights={simWeights}
                expanded={Boolean(expandedPositions[pos.position_id])}
                onToggleExpand={() => togglePosition(pos.position_id)}
              />
            ))}
          </div>
        )
      ) : (
        /* Tamper-Evident Audit Log View */
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Immutable Hash-Chained Audit Log
              </h3>
              <p className="text-xs text-slate-500">
                Every admin lifecycle change, ballot receipt, and blocked anomaly is SHA-256 chained.
              </p>
            </div>

            <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              {(
                [
                  ["all", "All Events"],
                  ["anomalies", "Blocked Anomalies"],
                  ["admin", "Admin Actions"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setAuditFilter(key)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    auditFilter === key
                      ? "bg-white text-[#1E3A8A] shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            {filteredLogs.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">
                No audit log events match this filter.
              </p>
            ) : (
              filteredLogs.map((log) => {
                const isAnomaly = log.event_type.startsWith("ANOMALY_");
                return (
                  <div
                    key={log.id}
                    className={`rounded-xl border p-3.5 ${
                      isAnomaly
                        ? "border-amber-200 bg-amber-50/70"
                        : "border-slate-200 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {isAnomaly ? (
                          <ShieldAlert className="h-4 w-4 text-amber-600" />
                        ) : (
                          <ShieldCheck className="h-4 w-4 text-emerald-600" />
                        )}
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {log.event_type}
                        </span>
                        <span className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                          {log.actor_type}: {log.actor_id}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>

                    {Object.keys(log.details_json ?? {}).length > 0 && (
                      <p className="mt-1.5 font-mono text-xs text-slate-600">
                        {JSON.stringify(log.details_json)}
                      </p>
                    )}

                    <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                      chain: {log.prev_hash.slice(0, 10)}… → {log.entry_hash.slice(0, 14)}…
                    </p>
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

const PositionResultCard: React.FC<{
  position: PositionResults;
  simWeights: BotoWeights | null;
  expanded: boolean;
  onToggleExpand: () => void;
}> = ({ position, simWeights, expanded, onToggleExpand }) => {
  const displayCandidates = useMemo(() => {
    if (!simWeights) return position.candidates;
    return simulateWeightsOnResults(position.candidates, simWeights);
  }, [position.candidates, simWeights]);

  const candById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of position.candidates) {
      map.set(c.candidate_id, c.full_name);
    }
    return map;
  }, [position.candidates]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-[#1E3A8A]" />
            <h3 className="text-lg font-bold text-slate-900">{position.title}</h3>
            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-[#1E3A8A]">
              Top {position.max_winners} Winner{position.max_winners > 1 ? "s" : ""}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Valid ranked ballots: {position.valid_ballots} • Abstentions: {position.abstentions}
          </p>
        </div>

        <button
          onClick={onToggleExpand}
          className="no-print inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          {expanded ? "Hide" : "Show"} 5-Indicator & Comparative Details
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      </div>

      {/* Primary Ranking Table */}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-3">Rank</th>
              <th className="py-2 pr-3">Candidate & Team</th>
              <th className="py-2 pr-3 text-right">BOTO Score</th>
              <th className="py-2 pr-3 text-right">MSS</th>
              <th className="py-2 pr-3 text-right">CS</th>
              <th className="py-2 pr-3 text-right">PSS</th>
              <th className="py-2 pr-3 text-right">WCS</th>
              <th className="py-2 text-right">WRI</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {displayCandidates.map((c) => {
              const isWinner = c.boto_rank <= position.max_winners && position.valid_ballots > 0;
              return (
                <tr key={c.candidate_id} className={isWinner ? "bg-emerald-50/45" : ""}>
                  <td className="py-2.5 pr-3 font-mono text-xs font-bold text-slate-700">
                    #{c.boto_rank}
                    {isWinner && (
                      <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                        WIN
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{c.full_name}</span>
                      {c.team ? (
                        <span
                          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-slate-800"
                          style={{
                            backgroundColor: `${c.team.color_hex}18`,
                            border: `1px solid ${c.team.color_hex}40`,
                          }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: c.team.color_hex }}
                          />
                          {c.team.short_code}
                        </span>
                      ) : (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                          IND
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#1E3A8A] tabular-nums">
                    {c.boto_score.toFixed(4)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                    {c.raw_indicators.mss.toFixed(4)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                    {c.raw_indicators.cs.toFixed(4)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                    {c.raw_indicators.pss.toFixed(4)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                    {c.raw_indicators.wcs.toFixed(4)}
                  </td>
                  <td className="py-2.5 text-right font-mono text-xs text-slate-600 tabular-nums">
                    {c.raw_indicators.wri.toFixed(4)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Expandable 5-Method Comparison, Copeland Pairwise & IRV Trace */}
      {expanded && (
        <div className="mt-5 space-y-5 border-t border-slate-200 pt-5">
          <div>
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
              Comparative Electoral Systems Benchmark
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Candidate</th>
                    <th className="py-2 pr-3 text-right">Plurality (1st)</th>
                    <th className="py-2 pr-3 text-right">Borda Count</th>
                    <th className="py-2 pr-3 text-right">Approval (Top-3)</th>
                    <th className="py-2 pr-3 text-right">Copeland Wins</th>
                    <th className="py-2 text-right">IRV Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayCandidates.map((c) => (
                    <tr key={c.candidate_id}>
                      <td className="py-2 pr-3 font-medium text-slate-800">{c.full_name}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">
                        {c.comparative.plurality_votes}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">
                        {c.comparative.borda_score}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">
                        {c.comparative.approval_votes}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">
                        {c.comparative.copeland_score}
                      </td>
                      <td className="py-2 text-right">
                        {c.comparative.is_irv_winner ? (
                          <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                            IRV Winner
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Copeland Head-to-Head Matrix */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                Pairwise Copeland Matrix
              </h4>
              {position.pairwise_matrix.length === 0 ? (
                <p className="text-xs text-slate-400">Need at least 2 candidates for pairwise matchups.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {position.pairwise_matrix.map((m, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5 ring-1 ring-slate-200/70"
                    >
                      <span className="font-medium text-slate-800">
                        {candById.get(m.candidate_a_id) ?? "A"} vs{" "}
                        {candById.get(m.candidate_b_id) ?? "B"}
                      </span>
                      <span className="font-mono font-semibold text-slate-700">
                        {m.a_beats_b} – {m.b_beats_a}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* IRV Round-by-Round Trace */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                IRV Round-by-Round Elimination Trace
              </h4>
              {position.irv_rounds.length === 0 ? (
                <p className="text-xs text-slate-400">No valid ballots cast yet for IRV simulation.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {position.irv_rounds.map((r) => (
                    <div
                      key={r.round}
                      className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200/70"
                    >
                      <div className="mb-1 flex items-center justify-between font-semibold text-slate-800">
                        <span>Round {r.round}</span>
                        {r.winner_candidate_id ? (
                          <span className="text-emerald-700">
                            Winner: {candById.get(r.winner_candidate_id)}
                          </span>
                        ) : r.eliminated_candidate_id ? (
                          <span className="text-amber-700">
                            Eliminated: {candById.get(r.eliminated_candidate_id)}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
                        {r.counts
                          .filter((ct) => ct.active)
                          .map((ct) => (
                            <span key={ct.candidate_id} className="rounded bg-slate-100 px-2 py-0.5">
                              {candById.get(ct.candidate_id)}: <strong>{ct.votes}</strong>
                            </span>
                          ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const StatTile: React.FC<{ label: string; value: string; sub: string }> = ({
  label,
  value,
  sub,
}) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-4">
    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
    <p className="mt-2 font-mono text-xl font-bold text-slate-900 tabular-nums">{value}</p>
    <p className="mt-1 text-xs text-slate-500">{sub}</p>
  </div>
);
