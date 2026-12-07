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
import { sanitizeCsvCell } from "../lib/firebase";
import type {
  AuditLogEntry,
  BotoWeights,
  CandidateResult,
  Election,
  IrvRound,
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
      <div className="boto-surface rounded-2xl p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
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
            sanitizeCsvCell(pos.title),
            c.boto_rank,
            sanitizeCsvCell(c.full_name),
            sanitizeCsvCell(c.team?.short_code ?? "Independent"),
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
    <div className="space-y-8">
      {/* Section Switcher + Export Controls */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div className="boto-surface inline-flex flex-wrap gap-1.5 rounded-2xl p-1.5">
          <button
            onClick={() => setSection("results")}
            className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-medium transition ${
              section === "results"
                ? "boto-pill-active"
                : "text-zinc-600 hover:bg-zinc-100/80 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100"
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            Official Results & BOTO Lab
          </button>
          <button
            onClick={() => setSection("audit")}
            className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-medium transition ${
              section === "audit"
                ? "boto-pill-active"
                : "text-zinc-600 hover:bg-zinc-100/80 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100"
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            Audit Log ({auditLogs.length})
          </button>
        </div>

        {section === "results" && results && (
          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={exportCsv}
              className="boto-inset inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-200/70 dark:text-zinc-200 dark:hover:bg-white/[0.08]"
            >
              <Download className="h-4 w-4" /> Export CSV
            </button>
            <button
              onClick={() => window.print()}
              className="boto-btn-primary inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold"
            >
              <Printer className="h-4 w-4" /> Print Official Report
            </button>
          </div>
        )}
      </div>

      {section === "results" ? (
        !results ? (
          <div className="boto-surface rounded-2xl p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
            Loading official BOTO analytics...
          </div>
        ) : (
          <div className="space-y-8">
            {/* Turnout & Status Header */}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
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
              <div className="boto-surface rounded-2xl p-6 sm:p-7">
                <div className="mb-5 flex items-center gap-2.5">
                  <Trophy className="h-5 w-5 text-amber-500" />
                  <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                    Team / Slate Standings
                  </h3>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {results.team_standings.map((team) => (
                    <div
                      key={team.team_id}
                      className="boto-inset flex items-center justify-between gap-4 rounded-xl p-4 sm:p-5"
                    >
                      <div className="flex items-center gap-3.5">
                        <span
                          className="h-3.5 w-3.5 shrink-0 rounded-full"
                          style={{ backgroundColor: team.color_hex }}
                        />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                              {team.team_name}
                            </span>
                            <span className="boto-inset-raised rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                              {team.short_code}
                            </span>
                          </div>
                          <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
                            {team.total_candidates} candidate{team.total_candidates > 1 ? "s" : ""} •
                            Avg BOTO{" "}
                            <span className="font-mono tabular-nums">
                              {Number(team.avg_boto_score).toFixed(4)}
                            </span>
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono text-xl font-bold text-zinc-950 tabular-nums dark:text-zinc-50">
                          {team.seats_won}
                        </p>
                        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
                          seats
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Interactive Weight Sensitivity Explorer (What-If Simulation Only) */}
            <div className="no-print boto-surface rounded-2xl p-6 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Sliders className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
                  <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                    BOTO Weight Sensitivity Explorer
                  </h3>
                  {simWeights && (
                    <span className="rounded-full bg-amber-500/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                      Previewing What-If Weights
                    </span>
                  )}
                </div>
                {simWeights && (
                  <button
                    onClick={() => setSimWeights(null)}
                    className="text-xs font-semibold text-zinc-900 hover:underline dark:text-zinc-100"
                  >
                    Reset to Official Weights
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                Inspect how shifting indicator weights affects candidate rankings in-memory without altering the official database configuration.
              </p>

              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-5">
                {(
                  [
                    ["mss", "MSS"],
                    ["cs", "CS"],
                    ["pss", "PSS"],
                    ["wcs", "WCS"],
                    ["wri", "WRI"],
                  ] as const
                ).map(([key, label]) => (
                  <div
                    key={key}
                    className="boto-inset rounded-xl p-4"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      <span className="font-mono tracking-[0.06em]">{label}</span>
                      <span className="font-mono text-sm font-bold text-zinc-950 tabular-nums dark:text-zinc-100">
                        {activeWeights[key].toFixed(2)}
                      </span>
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
                      className="mt-3 w-full accent-zinc-900 dark:accent-zinc-100"
                    />
                  </div>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[13px] text-zinc-500 dark:text-zinc-400">
                <p>
                  Simulated weight sum:{" "}
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      Math.abs(simSum - 1) <= 0.001
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {simSum.toFixed(2)}
                  </span>{" "}
                  (normalize to 1.00 for canonical BOTO scale)
                </p>
                {Math.abs(simSum - 1) > 0.001 && simSum > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const round2 = (n: number) => Math.round(n * 100) / 100;
                      const mss = round2(activeWeights.mss / simSum);
                      const cs = round2(activeWeights.cs / simSum);
                      const pss = round2(activeWeights.pss / simSum);
                      const wcs = round2(activeWeights.wcs / simSum);
                      const wri = Math.max(0, round2(1 - (mss + cs + pss + wcs)));
                      setSimWeights({ mss, cs, pss, wcs, wri });
                    }}
                    className="rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-500/25 dark:bg-amber-500/20 dark:text-amber-300 dark:hover:bg-amber-500/30"
                  >
                    Normalize to 1.00
                  </button>
                )}
              </div>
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
        /* Append-Only Audit Log View */
        <div className="boto-surface rounded-2xl p-6 sm:p-7">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                Immutable Election Audit Log
              </h3>
              <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">
                Every admin lifecycle change and voter ballot confirmation is recorded as an append-only entry.
              </p>
            </div>

            <div className="boto-inset flex flex-wrap gap-1 rounded-xl p-1">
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
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    auditFilter === key
                      ? "boto-pill-active"
                      : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {filteredLogs.length === 0 ? (
              <p className="py-12 text-center text-sm text-zinc-400 dark:text-zinc-500">
                No audit log events match this filter.
              </p>
            ) : (
              filteredLogs.map((log) => {
                const isAnomaly = log.event_type.startsWith("ANOMALY_");
                return (
                  <div
                    key={log.id}
                    className={`rounded-xl p-4 ${
                      isAnomaly
                        ? "bg-amber-500/10 dark:bg-amber-500/12"
                        : "boto-inset"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        {isAnomaly ? (
                          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        )}
                        <span className="font-mono text-xs font-bold text-zinc-950 dark:text-zinc-100">
                          {log.event_type}
                        </span>
                        <span className="boto-inset-raised rounded-md px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                          {log.actor_type}: {log.actor_id.slice(0, 12)}
                        </span>
                      </div>
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>

                    {Object.keys(log.details_json ?? {}).length > 0 && (
                      <p className="mt-2 break-all font-mono text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                        {JSON.stringify(log.details_json)}
                      </p>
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

  const hasBallots = position.valid_ballots > 0;

  const comparativeRanks = useMemo(() => {
    if (!hasBallots) {
      return {
        plurality: new Map<string, number>(),
        borda: new Map<string, number>(),
        approval: new Map<string, number>(),
        copeland: new Map<string, number>(),
        irv: new Map<string, number>(),
      };
    }
    return {
      plurality: computeCompetitionRanks(
        position.candidates,
        (c) => c.comparative.plurality_votes,
      ),
      borda: computeCompetitionRanks(
        position.candidates,
        (c) => c.comparative.borda_score,
      ),
      approval: computeCompetitionRanks(
        position.candidates,
        (c) => c.comparative.approval_votes,
      ),
      copeland: computeCompetitionRanks(
        position.candidates,
        (c) => c.comparative.copeland_score,
      ),
      irv: computeIrvRanks(position.candidates, position.irv_rounds),
    };
  }, [hasBallots, position.candidates, position.irv_rounds]);

  return (
    <div className="boto-surface rounded-2xl p-6 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Award className="h-5 w-5 text-zinc-700 dark:text-zinc-300" />
            <h3 className="text-xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              {position.title}
            </h3>
            <span className="boto-inset rounded-full px-3 py-1 font-mono text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
              Top {position.max_winners} Winner{position.max_winners > 1 ? "s" : ""}
            </span>
          </div>
          <p className="mt-1.5 text-[13px] text-zinc-500 dark:text-zinc-400">
            Valid ranked ballots:{" "}
            <span className="font-mono font-medium text-zinc-700 tabular-nums dark:text-zinc-300">
              {position.valid_ballots}
            </span>{" "}
            • Abstentions:{" "}
            <span className="font-mono font-medium text-zinc-700 tabular-nums dark:text-zinc-300">
              {position.abstentions}
            </span>
          </p>
        </div>

        <button
          onClick={onToggleExpand}
          className="no-print boto-inset inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-200/70 dark:text-zinc-200 dark:hover:bg-white/[0.08]"
        >
          {expanded ? "Hide" : "Show"} 5-Indicator & Comparative Details
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      </div>

      {/* Primary Ranking Table */}
      <div className="mt-6 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200/70 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:border-white/[0.07] dark:text-zinc-400">
              <th className="py-3 pr-4">Rank</th>
              <th className="py-3 pr-4">Candidate & Team</th>
              <th className="py-3 pr-4 text-right">BOTO Score</th>
              <th className="py-3 pr-4 text-right">MSS</th>
              <th className="py-3 pr-4 text-right">CS</th>
              <th className="py-3 pr-4 text-right">PSS</th>
              <th className="py-3 pr-4 text-right">WCS</th>
              <th className="py-3 text-right">WRI</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
            {displayCandidates.map((c) => {
              const isWinner = c.boto_rank <= position.max_winners && position.valid_ballots > 0;
              return (
                <tr
                  key={c.candidate_id}
                  className={isWinner ? "bg-emerald-500/[0.07] dark:bg-emerald-500/[0.08]" : ""}
                >
                  <td className="py-3.5 pr-4 font-mono text-xs font-bold text-zinc-700 tabular-nums dark:text-zinc-300">
                    #{c.boto_rank}
                    {isWinner && (
                      <span className="ml-2 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                        WIN
                      </span>
                    )}
                    {c.is_tied && position.valid_ballots > 0 && (
                      <span className="ml-2 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                        TIED
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 pr-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-zinc-950 dark:text-zinc-50">
                        {c.full_name}
                      </span>
                      {c.team ? (
                        <span
                          className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-800 dark:text-zinc-100"
                          style={{
                            backgroundColor: `${c.team.color_hex}22`,
                          }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: c.team.color_hex }}
                          />
                          {c.team.short_code}
                        </span>
                      ) : (
                        <span className="boto-inset rounded-md px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                          IND
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 pr-4 text-right font-mono font-bold text-zinc-950 tabular-nums dark:text-zinc-50">
                    {c.boto_score.toFixed(4)}
                  </td>
                  <td className="py-3.5 pr-4 text-right font-mono text-xs text-zinc-600 tabular-nums dark:text-zinc-400">
                    {c.raw_indicators.mss.toFixed(4)}
                  </td>
                  <td className="py-3.5 pr-4 text-right font-mono text-xs text-zinc-600 tabular-nums dark:text-zinc-400">
                    {c.raw_indicators.cs.toFixed(4)}
                  </td>
                  <td className="py-3.5 pr-4 text-right font-mono text-xs text-zinc-600 tabular-nums dark:text-zinc-400">
                    {c.raw_indicators.pss.toFixed(4)}
                  </td>
                  <td className="py-3.5 pr-4 text-right font-mono text-xs text-zinc-600 tabular-nums dark:text-zinc-400">
                    {c.raw_indicators.wcs.toFixed(4)}
                  </td>
                  <td className="py-3.5 text-right font-mono text-xs text-zinc-600 tabular-nums dark:text-zinc-400">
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
        <div className="mt-6 space-y-6 border-t border-zinc-200/60 pt-6 dark:border-white/[0.06]">
          <div>
            <h4 className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
              Comparative Electoral Systems Benchmark
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-200/70 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:border-white/[0.07] dark:text-zinc-400">
                    <th className="py-2.5 pr-4">Candidate</th>
                    <th className="py-2.5 pr-4 text-right">Plurality (1st)</th>
                    <th className="py-2.5 pr-4 text-right">Borda Count</th>
                    <th className="py-2.5 pr-4 text-right">Approval (Top-3)</th>
                    <th className="py-2.5 pr-4 text-right">Copeland Wins</th>
                    <th className="py-2.5 text-right">IRV Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/60 dark:divide-white/[0.06]">
                  {displayCandidates.map((c) => {
                    const irvRank = comparativeRanks.irv.get(c.candidate_id);
                    return (
                      <tr key={c.candidate_id}>
                        <td className="py-3 pr-4 font-medium text-zinc-800 dark:text-zinc-200">
                          {c.full_name}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums">
                          <ComparativeRankCell
                            rank={comparativeRanks.plurality.get(c.candidate_id)}
                            value={c.comparative.plurality_votes}
                            hasBallots={hasBallots}
                          />
                        </td>
                        <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums">
                          <ComparativeRankCell
                            rank={comparativeRanks.borda.get(c.candidate_id)}
                            value={c.comparative.borda_score}
                            hasBallots={hasBallots}
                          />
                        </td>
                        <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums">
                          <ComparativeRankCell
                            rank={comparativeRanks.approval.get(c.candidate_id)}
                            value={c.comparative.approval_votes}
                            hasBallots={hasBallots}
                          />
                        </td>
                        <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums">
                          <ComparativeRankCell
                            rank={comparativeRanks.copeland.get(c.candidate_id)}
                            value={c.comparative.copeland_score}
                            hasBallots={hasBallots}
                          />
                        </td>
                        <td className="py-3 text-right">
                          {c.comparative.is_irv_winner ? (
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              {hasBallots && irvRank != null && (
                                <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums dark:text-emerald-300">
                                  {formatOrdinal(irvRank)}
                                </span>
                              )}
                              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                                IRV Winner
                              </span>
                            </span>
                          ) : hasBallots && irvRank != null ? (
                            <span className="whitespace-nowrap font-mono text-xs font-semibold text-zinc-700 tabular-nums dark:text-zinc-300">
                              {formatOrdinal(irvRank)}
                            </span>
                          ) : (
                            <span className="text-zinc-400 dark:text-zinc-600">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Copeland Head-to-Head Matrix */}
            <div className="boto-inset rounded-xl p-5">
              <h4 className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
                Pairwise Copeland Matrix
              </h4>
              {position.pairwise_matrix.length === 0 ? (
                <p className="text-[13px] text-zinc-400 dark:text-zinc-500">
                  Need at least 2 candidates for pairwise matchups.
                </p>
              ) : (
                <div className="space-y-2 text-xs">
                  {position.pairwise_matrix.map((m, idx) => (
                    <div
                      key={idx}
                      className="boto-inset-raised flex items-center justify-between rounded-xl px-3.5 py-2.5"
                    >
                      <span className="font-medium text-zinc-800 dark:text-zinc-200">
                        {candById.get(m.candidate_a_id) ?? "A"} vs{" "}
                        {candById.get(m.candidate_b_id) ?? "B"}
                      </span>
                      <span className="font-mono font-semibold text-zinc-700 tabular-nums dark:text-zinc-300">
                        {m.a_beats_b} – {m.b_beats_a}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* IRV Round-by-Round Trace */}
            <div className="boto-inset rounded-xl p-5">
              <h4 className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
                IRV Round-by-Round Elimination Trace
              </h4>
              {position.irv_rounds.length === 0 ? (
                <p className="text-[13px] text-zinc-400 dark:text-zinc-500">
                  No valid ballots cast yet for IRV simulation.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {position.irv_rounds.map((r) => (
                    <div
                      key={r.round}
                      className="boto-inset-raised rounded-xl p-3.5"
                    >
                      <div className="mb-2 flex items-center justify-between font-semibold text-zinc-800 dark:text-zinc-200">
                        <span className="font-mono">Round {r.round}</span>
                        {r.winner_candidate_id ? (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            Winner: {candById.get(r.winner_candidate_id)}
                          </span>
                        ) : r.eliminated_candidate_id ? (
                          <span className="text-amber-700 dark:text-amber-400">
                            Eliminated: {candById.get(r.eliminated_candidate_id)}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                        {r.counts
                          .filter((ct) => ct.active)
                          .map((ct) => (
                            <span
                              key={ct.candidate_id}
                              className="rounded-md bg-zinc-200/60 px-2 py-0.5 dark:bg-white/[0.07]"
                            >
                              {candById.get(ct.candidate_id)}:{" "}
                              <strong className="font-mono text-zinc-900 tabular-nums dark:text-zinc-100">
                                {ct.votes}
                              </strong>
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
  <div className="boto-surface rounded-2xl p-6">
    <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
      {label}
    </p>
    <p className="mt-3 font-mono text-2xl font-bold tracking-tight text-zinc-950 tabular-nums sm:text-[1.75rem] dark:text-zinc-50">
      {value}
    </p>
    <p className="mt-1.5 text-[13px] text-zinc-500 dark:text-zinc-400">{sub}</p>
  </div>
);

function formatOrdinal(rank: number): string {
  const mod100 = rank % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${rank}th`;
  switch (rank % 10) {
    case 1:
      return `${rank}st`;
    case 2:
      return `${rank}nd`;
    case 3:
      return `${rank}rd`;
    default:
      return `${rank}th`;
  }
}

function computeCompetitionRanks(
  candidates: CandidateResult[],
  getScore: (candidate: CandidateResult) => number,
): Map<string, number> {
  const ranks = new Map<string, number>();
  for (const c of candidates) {
    const score = getScore(c);
    let strictlyHigher = 0;
    for (const other of candidates) {
      if (getScore(other) > score + 1e-9) strictlyHigher += 1;
    }
    ranks.set(c.candidate_id, 1 + strictlyHigher);
  }
  return ranks;
}

function computeIrvRanks(
  candidates: CandidateResult[],
  irvRounds: IrvRound[],
): Map<string, number> {
  const ranks = new Map<string, number>();
  const m = candidates.length;
  if (m === 0 || irvRounds.length === 0) return ranks;

  const eliminatedOrder: string[] = [];
  const eliminatedSet = new Set<string>();
  for (const round of irvRounds) {
    const elimId = round.eliminated_candidate_id;
    if (elimId && !eliminatedSet.has(elimId)) {
      eliminatedSet.add(elimId);
      eliminatedOrder.push(elimId);
    }
  }

  eliminatedOrder.forEach((cid, idx) => {
    ranks.set(cid, m - idx);
  });

  const remaining = candidates.filter((c) => !eliminatedSet.has(c.candidate_id));
  if (remaining.length === 0) return ranks;

  const lastRound = irvRounds[irvRounds.length - 1];
  const finalVotes = new Map<string, number>();
  for (const ct of lastRound.counts) {
    finalVotes.set(ct.candidate_id, ct.votes);
  }

  const winnerId =
    lastRound.winner_candidate_id ??
    remaining.find((c) => c.comparative.is_irv_winner)?.candidate_id ??
    null;

  if (winnerId && !eliminatedSet.has(winnerId)) {
    ranks.set(winnerId, 1);
    const others = remaining.filter((c) => c.candidate_id !== winnerId);
    for (const c of others) {
      const votes = finalVotes.get(c.candidate_id) ?? 0;
      let strictlyHigher = 0;
      for (const other of others) {
        if ((finalVotes.get(other.candidate_id) ?? 0) > votes) strictlyHigher += 1;
      }
      ranks.set(c.candidate_id, 2 + strictlyHigher);
    }
  } else {
    for (const c of remaining) {
      const votes = finalVotes.get(c.candidate_id) ?? 0;
      let strictlyHigher = 0;
      for (const other of remaining) {
        if ((finalVotes.get(other.candidate_id) ?? 0) > votes) strictlyHigher += 1;
      }
      ranks.set(c.candidate_id, 1 + strictlyHigher);
    }
  }

  return ranks;
}

const ComparativeRankCell: React.FC<{
  rank: number | undefined;
  value: number;
  hasBallots: boolean;
}> = ({ rank, value, hasBallots }) => {
  if (!hasBallots || rank == null) {
    return <>{value}</>;
  }
  return (
    <span className="whitespace-nowrap">
      <span
        className={
          rank === 1
            ? "font-semibold text-emerald-700 dark:text-emerald-300"
            : "font-semibold text-zinc-900 dark:text-zinc-100"
        }
      >
        {formatOrdinal(rank)}
      </span>
      <span className="ml-1 text-zinc-500 dark:text-zinc-400">({value})</span>
    </span>
  );
};
