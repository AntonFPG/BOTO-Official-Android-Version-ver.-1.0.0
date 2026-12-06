import { computeBotoFromBallots } from "./botoEngine";
import type {
  AdminOverviewResponse,
  AuditLogEntry,
  BallotSubmissionRecord,
  BotoWeights,
  Candidate,
  CandidateResult,
  Election,
  IrvRound,
  OfficialResultsResponse,
  PairwiseMatch,
  Position,
  PositionResults,
  Team,
  TeamStanding,
  VoterKeyRecord,
} from "../types/election";

/**
 * Canonical per-QR expiration check:
 * - Redeemed ("voted") or manually "revoked" keys never transition to expired.
 * - Already-registered ("scanned") keys DO NOT expire from the per-QR timer while voting;
 *   they only expire once the election itself ends or closes.
 * - Unscanned ("unused") keys expire at their per-QR expires_at (or when the election closes).
 */
export function isVoterKeyExpired(
  key: Pick<VoterKeyRecord, "status" | "expires_at">,
  election: Pick<Election, "status" | "ends_at" | "deleted_at">,
  nowMs: number = Date.now(),
): boolean {
  if (key.status === "voted" || key.status === "revoked") return false;
  const electionEnded =
    Boolean(election.deleted_at) ||
    election.status === "closed" ||
    election.status === "archived" ||
    nowMs >= new Date(election.ends_at).getTime();
  if (electionEnded) return true;
  if (key.status === "unused" && key.expires_at) {
    return nowMs >= new Date(key.expires_at).getTime();
  }
  return false;
}

export function buildAdminOverview(
  election: Election,
  teams: Team[],
  positions: Position[],
  candidates: Candidate[],
  voterKeys: VoterKeyRecord[],
  auditLogs: AuditLogEntry[],
): AdminOverviewResponse {
  const nowMs = Date.now();
  const expired = voterKeys.filter((k) => isVoterKeyExpired(k, election, nowMs)).length;
  const unused = voterKeys.filter(
    (k) => k.status === "unused" && !isVoterKeyExpired(k, election, nowMs),
  ).length;
  const scanned = voterKeys.filter(
    (k) => k.status === "scanned" && !isVoterKeyExpired(k, election, nowMs),
  ).length;
  const voted = voterKeys.filter((k) => k.status === "voted").length;
  const revoked = voterKeys.filter((k) => k.status === "revoked").length;
  const anomalies = auditLogs.filter((l) => l.event_type.startsWith("ANOMALY_")).length;

  return {
    ok: true,
    server_now: new Date().toISOString(),
    readiness: {
      has_teams: teams.length > 0,
      has_positions: positions.length > 0,
      has_candidates: candidates.length > 0,
      has_voter_keys: voterKeys.length > 0,
      schedule_valid: new Date(election.ends_at) > new Date(election.starts_at),
    },
    counts: {
      teams: teams.length,
      positions: positions.length,
      candidates: candidates.length,
      total_keys: voterKeys.length,
      unused_keys: unused,
      scanned_keys: scanned,
      voted_keys: voted,
      revoked_keys: revoked,
      expired_keys: expired,
      anomalies,
    },
  };
}

export function buildOfficialResults(
  election: Election,
  teams: Team[],
  positions: Position[],
  candidates: Candidate[],
  voterKeys: VoterKeyRecord[],
  submissions: BallotSubmissionRecord[],
): OfficialResultsResponse {
  const weights: BotoWeights = {
    mss: election.weight_mss,
    cs: election.weight_cs,
    pss: election.weight_pss,
    wcs: election.weight_wcs,
    wri: election.weight_wri,
  };
  const teamsById = new Map(teams.map((t) => [t.id, t]));
  const nowIso = new Date().toISOString();
  const unlocked = election.status === "closed" || new Date() >= new Date(election.ends_at);

  const positionResults: PositionResults[] = positions.map((pos) => {
    const posCands = candidates
      .filter((c) => c.position_id === pos.id)
      .sort((a, b) => a.sort_order - b.sort_order);

    // Anti-ballot-stuffing: accept at most ONE entry per position per ballot submission
    const posEntries = submissions
      .map((s) => s.entries.find((e) => e.positionId === pos.id))
      .filter((e): e is NonNullable<typeof e> => Boolean(e));

    const validCandIds = new Set(posCands.map((c) => c.id));
    const abstentions = posEntries.filter((e) => e.abstain).length;
    const rankedBallots = posEntries
      .filter((e) => !e.abstain && e.rankedCandidateIds.length > 0)
      .map((e) => {
        const seen = new Set<string>();
        const cleaned: string[] = [];
        for (const cid of e.rankedCandidateIds) {
          if (validCandIds.has(cid) && !seen.has(cid)) {
            seen.add(cid);
            cleaned.push(cid);
          }
        }
        return cleaned;
      })
      .filter((b) => b.length > 0);

    const computed = computeBotoFromBallots(
      posCands.map((c) => ({ id: c.id, full_name: c.full_name, sort_order: c.sort_order })),
      rankedBallots,
      weights,
    );

    const candMap = new Map(posCands.map((c) => [c.id, c]));
    const candidateResults: CandidateResult[] = computed.map((row) => {
      const c = candMap.get(row.candidate_id);
      const t = c?.team_id ? teamsById.get(c.team_id) : undefined;
      return {
        candidate_id: row.candidate_id,
        full_name: row.full_name,
        platform_summary: c?.platform_summary ?? "",
        sort_order: c?.sort_order ?? 0,
        team: t
          ? {
              id: t.id,
              name: t.name,
              short_code: t.short_code,
              color_hex: t.color_hex,
            }
          : null,
        raw_indicators: row.raw_indicators,
        weighted_indicators: row.weighted_indicators,
        boto_score: row.boto_score,
        boto_rank: row.boto_rank,
        is_tied: row.is_tied,
        comparative: {
          plurality_votes: row.plurality_votes,
          borda_score: row.borda_score,
          approval_votes: row.approval_votes,
          copeland_score: row.copeland_score,
          is_irv_winner: row.is_irv_winner,
        },
      };
    });

    const pairwiseMatrix: PairwiseMatch[] = [];
    for (let i = 0; i < posCands.length; i++) {
      for (let j = i + 1; j < posCands.length; j++) {
        const aId = posCands[i].id;
        const bId = posCands[j].id;
        let aBeatsB = 0;
        let bBeatsA = 0;
        for (const ballot of rankedBallots) {
          const posA = ballot.indexOf(aId);
          const posB = ballot.indexOf(bId);
          if (posA >= 0 && (posB < 0 || posA < posB)) aBeatsB += 1;
          else if (posB >= 0 && (posA < 0 || posB < posA)) bBeatsA += 1;
        }
        pairwiseMatrix.push({
          candidate_a_id: aId,
          candidate_b_id: bId,
          a_beats_b: aBeatsB,
          b_beats_a: bBeatsA,
        });
      }
    }

    const irvRounds: IrvRound[] = [];
    if (posCands.length > 0 && rankedBallots.length > 0) {
      const ids = posCands.map((c) => c.id);
      const active = new Array<boolean>(ids.length).fill(true);
      for (let round = 1; round <= ids.length; round++) {
        const counts = new Array<number>(ids.length).fill(0);
        let total = 0;
        for (const ballot of rankedBallots) {
          for (const cid of ballot) {
            const idx = ids.indexOf(cid);
            if (idx >= 0 && active[idx]) {
              counts[idx] += 1;
              total += 1;
              break;
            }
          }
        }
        let winnerIdx = -1;
        let elimIdx = -1;
        let minVotes = Number.POSITIVE_INFINITY;
        for (let i = 0; i < ids.length; i++) {
          if (!active[i]) continue;
          if (total > 0 && counts[i] > total / 2) {
            winnerIdx = i;
          }
          if (counts[i] < minVotes) {
            minVotes = counts[i];
            elimIdx = i;
          }
        }
        irvRounds.push({
          round,
          counts: ids.map((id, i) => ({
            candidate_id: id,
            votes: counts[i],
            active: active[i],
          })),
          eliminated_candidate_id: winnerIdx >= 0 || elimIdx < 0 ? null : ids[elimIdx],
          winner_candidate_id: winnerIdx >= 0 ? ids[winnerIdx] : null,
        });
        if (winnerIdx >= 0 || elimIdx < 0) break;
        active[elimIdx] = false;
      }
    }

    return {
      position_id: pos.id,
      title: pos.title,
      max_winners: pos.max_winners,
      valid_ballots: rankedBallots.length,
      abstentions,
      candidates: candidateResults,
      irv_rounds: irvRounds,
      pairwise_matrix: pairwiseMatrix,
    };
  });

  const teamStandings: TeamStanding[] = teams
    .map((team) => {
      const entries = positionResults.flatMap((pos) =>
        pos.candidates
          .filter((c) => c.team?.id === team.id)
          .map((c) => ({
            score: c.boto_score,
            won: pos.valid_ballots > 0 && c.boto_rank <= pos.max_winners,
          })),
      );
      const total = entries.length;
      const seatsWon = entries.filter((e) => e.won).length;
      const avg =
        total === 0
          ? 0
          : Math.round((entries.reduce((acc, e) => acc + e.score, 0) / total) * 10000) / 10000;
      return {
        team_id: team.id,
        team_name: team.name,
        short_code: team.short_code,
        color_hex: team.color_hex,
        total_candidates: total,
        seats_won: seatsWon,
        avg_boto_score: avg,
      };
    })
    .sort((a, b) => b.seats_won - a.seats_won || b.avg_boto_score - a.avg_boto_score);

  const eligibleKeys = voterKeys.filter((k) => k.status !== "revoked").length;
  const scannedKeys = voterKeys.filter((k) => k.status === "scanned").length;
  const ballotsCast = submissions.length;
  const turnoutPercent =
    eligibleKeys > 0 ? Math.round((ballotsCast / eligibleKeys) * 1000) / 10 : 0;

  return {
    ok: true,
    unlocked,
    server_now: nowIso,
    election: {
      id: election.id,
      title: election.title,
      description: election.description,
      status: election.status,
      starts_at: election.starts_at,
      ends_at: election.ends_at,
      weights,
    },
    overview: {
      total_eligible_keys: eligibleKeys,
      scanned_keys: scannedKeys,
      ballots_cast: ballotsCast,
      turnout_percent: turnoutPercent,
    },
    team_standings: teamStandings,
    positions: positionResults,
  };
}
