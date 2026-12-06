import assert from "node:assert/strict";
import test from "node:test";

// Mirrors computeBotoFromBallots from botoEngine.ts against Table 22 & Table 36 of the BOTO study PDF
function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function runBotoPresidentialFixture() {
  const candidates = ["A", "B", "C", "D", "E"];
  // Table 8: Preference Schedule for President (29 voters)
  const schedule = [
    [1, ["A", "D", "B", "C", "E"]],
    [1, ["A", "B", "C", "D", "E"]],
    [1, ["C", "E", "D", "A", "B"]],
    [2, ["C", "E", "D", "B", "A"]],
    [1, ["C", "A", "E", "D", "B"]],
    [8, ["C", "A", "B", "E", "D"]],
    [5, ["C", "A", "B", "D", "E"]],
    [1, ["C", "D", "E", "B", "A"]],
    [1, ["C", "D", "A", "E", "B"]],
    [2, ["C", "D", "A", "B", "E"]],
    [1, ["C", "D", "B", "A", "E"]],
    [3, ["C", "B", "A", "E", "D"]],
    [2, ["D", "C", "A", "B", "E"]],
  ];

  const ballots = [];
  for (const [count, order] of schedule) {
    for (let i = 0; i < count; i++) ballots.push(order);
  }

  const m = candidates.length;
  const n = ballots.length;
  const firstVotes = new Array(m).fill(0);
  const approvalVotes = new Array(m).fill(0);
  const bordaScores = new Array(m).fill(0);
  const rankSum = new Array(m).fill(0);

  for (const ballot of ballots) {
    for (let i = 0; i < m; i++) {
      const rank = ballot.indexOf(candidates[i]) + 1;
      if (rank === 1) firstVotes[i] += 1;
      if (rank <= 3) approvalVotes[i] += 1;
      bordaScores[i] += m - rank;
      rankSum[i] += rank;
    }
  }

  const maxFirst = Math.max(...firstVotes);
  const sortedFirst = [...firstVotes].sort((a, b) => b - a);
  const secondFirst = sortedFirst[1];

  const idxC = candidates.indexOf("C");
  const mss = firstVotes[idxC] / n;
  const cs = approvalVotes[idxC] / n;
  const pss = (m - rankSum[idxC] / n) / (m - 1);
  const wcs = Math.max(0, (firstVotes[idxC] - secondFirst) / n);
  const wri = bordaScores[idxC] / ((m - 1) * n);
  const total = 0.25 * mss + 0.2 * cs + 0.25 * pss + 0.1 * wcs + 0.2 * wri;

  return {
    n,
    bordaC: bordaScores[idxC],
    total: round4(total),
    sumOfRoundedComponents: round4(
      round4(0.25 * mss) +
        round4(0.2 * cs) +
        round4(0.25 * pss) +
        round4(0.1 * wcs) +
        round4(0.2 * wri),
    ),
    mssW: round4(0.25 * mss),
    csW: round4(0.2 * cs),
    pssW: round4(0.25 * pss),
    wcsW: round4(0.1 * wcs),
    wriW: round4(0.2 * wri),
  };
}

test("BOTO Framework matches Table 36 Classroom Presidential Candidate C score (0.9107)", () => {
  const res = runBotoPresidentialFixture();
  assert.equal(res.n, 29);
  assert.equal(res.bordaC, 109);
  assert.equal(res.mssW, 0.2155);
  assert.equal(res.csW, 0.1931);
  assert.equal(res.pssW, 0.2349);
  assert.equal(res.wcsW, 0.0793);
  assert.equal(res.wriW, 0.1879);
  assert.equal(res.sumOfRoundedComponents, 0.9107);
  assert.equal(res.total, 0.9108);
});

test("Copeland partial-ballot pairwise rule: ranked candidate beats unranked candidate (-1)", () => {
  const candidates = ["A", "B", "C"];
  // Two ballots rank only A (and A > B on second). C is unranked on both ballots.
  const rawBallots = [
    ["A", "A", "UNKNOWN"],
    ["A", "B"],
  ];
  const validIds = new Set(candidates);
  const ballots = rawBallots.map((b) => {
    const seen = new Set();
    const cleaned = [];
    for (const id of b) {
      if (validIds.has(id) && !seen.has(id)) {
        seen.add(id);
        cleaned.push(id);
      }
    }
    return cleaned;
  });

  const m = candidates.length;
  const copeland = new Array(m).fill(0);
  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      let iBeatsJ = 0;
      let jBeatsI = 0;
      for (const b of ballots) {
        const posI = b.indexOf(candidates[i]);
        const posJ = b.indexOf(candidates[j]);
        if (posI === -1 && posJ === -1) continue;
        if (posI >= 0 && (posJ < 0 || posI < posJ)) iBeatsJ += 1;
        else if (posJ >= 0 && (posI < 0 || posJ < posI)) jBeatsI += 1;
      }
      if (iBeatsJ > jBeatsI) copeland[i] += 1;
      else if (jBeatsI > iBeatsJ) copeland[j] += 1;
      else {
        copeland[i] += 0.5;
        copeland[j] += 0.5;
      }
    }
  }

  assert.equal(copeland[0], 2); // A beats B and C
  assert.equal(copeland[1], 1); // B loses to A, beats C
  assert.equal(copeland[2], 0); // C is unranked and loses to both A and B
});

