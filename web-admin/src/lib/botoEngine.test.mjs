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
