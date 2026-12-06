import type { BotoWeights, CandidateResult } from "../types/election";

export const DEFAULT_BOTO_WEIGHTS: BotoWeights = {
  mss: 0.25,
  cs: 0.2,
  pss: 0.25,
  wcs: 0.1,
  wri: 0.2,
};

export interface RankedBallotCandidate {
  id: string;
  full_name: string;
  sort_order: number;
}

export interface BotoComputationRow {
  candidate_id: string;
  full_name: string;
  raw_indicators: {
    mss: number;
    cs: number;
    pss: number;
    wcs: number;
    wri: number;
  };
  weighted_indicators: {
    mss: number;
    cs: number;
    pss: number;
    wcs: number;
    wri: number;
  };
  boto_score: number;
  boto_rank: number;
  is_tied: boolean;
  plurality_votes: number;
  borda_score: number;
  approval_votes: number;
  copeland_score: number;
  is_irv_winner: boolean;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Pure reference implementation of the BOTO Framework mathematical model
 * ("Development and Validation of the BOTO Framework", Luab et al., 2026)
 * plus Plurality, Borda Count, Approval Voting, Copeland Method, and IRV.
 */
export function computeBotoFromBallots(
  candidates: RankedBallotCandidate[],
  rankedBallots: string[][],
  weights: BotoWeights = DEFAULT_BOTO_WEIGHTS,
): BotoComputationRow[] {
  const m = candidates.length;
  if (m === 0) return [];

  const ids = candidates.map((c) => c.id);
  const validIdSet = new Set(ids);

  // Defensively sanitize ballots: deduplicate candidate IDs and ignore unknown IDs
  const sanitizedBallots: string[][] = rankedBallots
    .map((ballot) => {
      const seen = new Set<string>();
      const cleaned: string[] = [];
      for (const cid of ballot) {
        if (validIdSet.has(cid) && !seen.has(cid)) {
          seen.add(cid);
          cleaned.push(cid);
        }
      }
      return cleaned;
    })
    .filter((b) => b.length > 0);

  const n = sanitizedBallots.length;
  const firstVotes = new Array<number>(m).fill(0);
  const bordaScores = new Array<number>(m).fill(0);
  const approvalScores = new Array<number>(m).fill(0);
  const rankSum = new Array<number>(m).fill(0);
  const topK = Math.min(3, m);

  for (const ballot of sanitizedBallots) {
    for (let idx = 0; idx < m; idx++) {
      const pos = ballot.indexOf(ids[idx]);
      const rank = pos >= 0 ? pos + 1 : m;
      if (rank === 1) firstVotes[idx] += 1;
      if (rank <= topK) approvalScores[idx] += 1;
      bordaScores[idx] += m - rank;
      rankSum[idx] += rank;
    }
  }

  let maxFirst = 0;
  let secondFirst = 0;
  for (const v of firstVotes) {
    if (v >= maxFirst) {
      secondFirst = maxFirst;
      maxFirst = v;
    } else if (v > secondFirst) {
      secondFirst = v;
    }
  }

  // Copeland pairwise wins (1 for win, 0.5 for tie); unranked (-1) ranks strictly below ranked
  const copelandScores = new Array<number>(m).fill(0);
  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      let iBeatsJ = 0;
      let jBeatsI = 0;
      for (const ballot of sanitizedBallots) {
        const posI = ballot.indexOf(ids[i]);
        const posJ = ballot.indexOf(ids[j]);
        if (posI >= 0 && (posJ < 0 || posI < posJ)) iBeatsJ += 1;
        else if (posJ >= 0 && (posI < 0 || posJ < posI)) jBeatsI += 1;
      }
      if (iBeatsJ > jBeatsI) copelandScores[i] += 1;
      else if (jBeatsI > iBeatsJ) copelandScores[j] += 1;
      else {
        copelandScores[i] += 0.5;
        copelandScores[j] += 0.5;
      }
    }
  }

  // Instant-Runoff Voting (IRV) with unbiased lowest-firstVotes / lowest-borda tie-breaking
  let irvWinnerId: string | null = null;
  if (n > 0) {
    const active = new Array<boolean>(m).fill(true);
    for (let round = 0; round < m; round++) {
      const roundCounts = new Array<number>(m).fill(0);
      let activeTotal = 0;
      for (const ballot of sanitizedBallots) {
        for (const cid of ballot) {
          const idx = ids.indexOf(cid);
          if (idx >= 0 && active[idx]) {
            roundCounts[idx] += 1;
            activeTotal += 1;
            break;
          }
        }
      }

      let winnerIdx = -1;
      let minVotes = Number.POSITIVE_INFINITY;
      let elimIdx = -1;
      for (let i = 0; i < m; i++) {
        if (!active[i]) continue;
        if (activeTotal > 0 && roundCounts[i] > activeTotal / 2) {
          winnerIdx = i;
        }
        if (
          roundCounts[i] < minVotes ||
          (roundCounts[i] === minVotes &&
            elimIdx >= 0 &&
            (firstVotes[i] < firstVotes[elimIdx] ||
              (firstVotes[i] === firstVotes[elimIdx] && bordaScores[i] < bordaScores[elimIdx])))
        ) {
          minVotes = roundCounts[i];
          elimIdx = i;
        }
      }
      if (winnerIdx >= 0) {
        irvWinnerId = ids[winnerIdx];
        break;
      }
      if (elimIdx < 0) break;
      active[elimIdx] = false;
    }
  }

  const rows: BotoComputationRow[] = candidates.map((cand, i) => {
    const mss = n === 0 ? 0 : firstVotes[i] / n;
    const cs = n === 0 ? 0 : approvalScores[i] / n;
    const avgRank = n === 0 ? m : rankSum[i] / n;
    const pss = n === 0 ? 0 : m <= 1 ? 1 : (m - avgRank) / (m - 1);
    const runnerUp = firstVotes[i] === maxFirst ? secondFirst : maxFirst;
    const wcs = n === 0 ? 0 : Math.max(0, (firstVotes[i] - runnerUp) / n);
    const wri = n === 0 ? 0 : m <= 1 ? 1 : bordaScores[i] / ((m - 1) * n);

    const score =
      weights.mss * mss +
      weights.cs * cs +
      weights.pss * pss +
      weights.wcs * wcs +
      weights.wri * wri;

    return {
      candidate_id: cand.id,
      full_name: cand.full_name,
      raw_indicators: {
        mss: round4(mss),
        cs: round4(cs),
        pss: round4(pss),
        wcs: round4(wcs),
        wri: round4(wri),
      },
      weighted_indicators: {
        mss: round4(weights.mss * mss),
        cs: round4(weights.cs * cs),
        pss: round4(weights.pss * pss),
        wcs: round4(weights.wcs * wcs),
        wri: round4(weights.wri * wri),
      },
      boto_score: round4(score),
      boto_rank: 1,
      is_tied: false,
      plurality_votes: firstVotes[i],
      borda_score: bordaScores[i],
      approval_votes: approvalScores[i],
      copeland_score: copelandScores[i],
      is_irv_winner: irvWinnerId === cand.id,
    };
  });

  rows.sort((a, b) => {
    if (b.boto_score !== a.boto_score) return b.boto_score - a.boto_score;
    if (b.raw_indicators.mss !== a.raw_indicators.mss) {
      return b.raw_indicators.mss - a.raw_indicators.mss;
    }
    if (b.raw_indicators.pss !== a.raw_indicators.pss) {
      return b.raw_indicators.pss - a.raw_indicators.pss;
    }
    return b.copeland_score - a.copeland_score;
  });

  const isExactTie = (a: BotoComputationRow, b: BotoComputationRow): boolean =>
    a.boto_score === b.boto_score &&
    a.raw_indicators.mss === b.raw_indicators.mss &&
    a.raw_indicators.pss === b.raw_indicators.pss &&
    a.copeland_score === b.copeland_score;

  rows.forEach((r, idx) => {
    if (idx > 0 && isExactTie(rows[idx - 1], r)) {
      r.boto_rank = rows[idx - 1].boto_rank;
      r.is_tied = true;
      rows[idx - 1].is_tied = true;
    } else {
      r.boto_rank = idx + 1;
    }
  });

  return rows;
}

/**
 * Re-weights raw BOTO indicators in-memory for the Admin Sensitivity Explorer.
 */
export function simulateWeightsOnResults(
  candidates: CandidateResult[],
  weights: BotoWeights,
): CandidateResult[] {
  const rescored = candidates.map((c) => {
    const { mss, cs, pss, wcs, wri } = c.raw_indicators;
    const total =
      weights.mss * mss +
      weights.cs * cs +
      weights.pss * pss +
      weights.wcs * wcs +
      weights.wri * wri;
    return {
      ...c,
      weighted_indicators: {
        mss: round4(weights.mss * mss),
        cs: round4(weights.cs * cs),
        pss: round4(weights.pss * pss),
        wcs: round4(weights.wcs * wcs),
        wri: round4(weights.wri * wri),
      },
      boto_score: round4(total),
      is_tied: false,
    };
  });

  rescored.sort((a, b) => {
    if (b.boto_score !== a.boto_score) return b.boto_score - a.boto_score;
    if (b.raw_indicators.mss !== a.raw_indicators.mss) {
      return b.raw_indicators.mss - a.raw_indicators.mss;
    }
    if (b.raw_indicators.pss !== a.raw_indicators.pss) {
      return b.raw_indicators.pss - a.raw_indicators.pss;
    }
    return b.comparative.copeland_score - a.comparative.copeland_score;
  });

  const isExactTie = (a: CandidateResult, b: CandidateResult): boolean =>
    a.boto_score === b.boto_score &&
    a.raw_indicators.mss === b.raw_indicators.mss &&
    a.raw_indicators.pss === b.raw_indicators.pss &&
    a.comparative.copeland_score === b.comparative.copeland_score;

  const ranked = rescored.map((item, idx) => ({ ...item, boto_rank: idx + 1 }));
  for (let i = 1; i < ranked.length; i++) {
    if (isExactTie(ranked[i - 1], ranked[i])) {
      ranked[i].boto_rank = ranked[i - 1].boto_rank;
      ranked[i].is_tied = true;
      ranked[i - 1].is_tied = true;
    }
  }
  return ranked;
}
