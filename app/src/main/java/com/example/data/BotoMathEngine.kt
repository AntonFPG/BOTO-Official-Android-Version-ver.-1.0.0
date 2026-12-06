package com.example.data

import com.example.model.BallotEntryDoc
import com.example.model.BotoWeights
import com.example.model.CandidateInfo
import com.example.model.CandidateResult
import com.example.model.ComparativeMetrics
import com.example.model.PositionInfo
import com.example.model.PositionResults
import com.example.model.RawIndicators
import com.example.model.TeamInfo
import com.example.model.TeamStanding
import kotlin.math.max
import kotlin.math.min
import kotlin.math.round

object BotoMathEngine {

    private fun round4(value: Double): Double = round(value * 10000.0) / 10000.0

    fun computePositionResults(
        position: PositionInfo,
        positionEntries: List<BallotEntryDoc>,
        weights: BotoWeights = BotoWeights()
    ): PositionResults {
        val candidates = position.candidates.sortedBy { it.sortOrder }
        val abstentions = positionEntries.count { it.abstain }
        val validBallots = positionEntries
            .filter { !it.abstain && it.rankedCandidateIds.isNotEmpty() }
            .map { it.rankedCandidateIds }

        val candidateResults = computeCandidateRows(
            candidates = candidates,
            rankedBallots = validBallots,
            weights = weights
        )

        return PositionResults(
            positionId = position.id,
            title = position.title,
            maxWinners = position.maxWinners,
            validBallots = validBallots.size,
            abstentions = abstentions,
            candidates = candidateResults
        )
    }

    fun computeCandidateRows(
        candidates: List<CandidateInfo>,
        rankedBallots: List<List<String>>,
        weights: BotoWeights = BotoWeights()
    ): List<CandidateResult> {
        val m = candidates.size
        if (m == 0) return emptyList()

        val ids = candidates.map { it.id }
        val validIdSet = ids.toHashSet()

        // Defensively sanitize ballots: deduplicate candidate IDs and ignore unknown IDs
        val sanitizedBallots = rankedBallots.mapNotNull { ballot ->
            val cleaned = ballot.filter { it in validIdSet }.distinct()
            cleaned.takeIf { it.isNotEmpty() }
        }
        val n = sanitizedBallots.size

        val firstVotes = IntArray(m)
        val bordaScores = IntArray(m)
        val approvalScores = IntArray(m)
        val rankSum = IntArray(m)
        val topK = min(3, m)

        for (ballot in sanitizedBallots) {
            for (idx in 0 until m) {
                val pos = ballot.indexOf(ids[idx])
                val rank = if (pos >= 0) pos + 1 else m
                if (rank == 1) firstVotes[idx] += 1
                if (rank <= topK) approvalScores[idx] += 1
                bordaScores[idx] += (m - rank)
                rankSum[idx] += rank
            }
        }

        var maxFirst = 0
        var secondFirst = 0
        for (v in firstVotes) {
            if (v >= maxFirst) {
                secondFirst = maxFirst
                maxFirst = v
            } else if (v > secondFirst) {
                secondFirst = v
            }
        }

        val copelandScores = DoubleArray(m)
        for (i in 0 until m) {
            for (j in i + 1 until m) {
                var iBeatsJ = 0
                var jBeatsI = 0
                for (ballot in sanitizedBallots) {
                    val posI = ballot.indexOf(ids[i])
                    val posJ = ballot.indexOf(ids[j])
                    when {
                        posI >= 0 && (posJ < 0 || posI < posJ) -> iBeatsJ += 1
                        posJ >= 0 && (posI < 0 || posJ < posI) -> jBeatsI += 1
                    }
                }
                when {
                    iBeatsJ > jBeatsI -> copelandScores[i] += 1.0
                    jBeatsI > iBeatsJ -> copelandScores[j] += 1.0
                    else -> {
                        copelandScores[i] += 0.5
                        copelandScores[j] += 0.5
                    }
                }
            }
        }

        var irvWinnerId: String? = null
        if (n > 0) {
            val active = BooleanArray(m) { true }
            for (round in 0 until m) {
                val roundCounts = IntArray(m)
                var activeTotal = 0
                for (ballot in sanitizedBallots) {
                    for (cid in ballot) {
                        val idx = ids.indexOf(cid)
                        if (idx >= 0 && active[idx]) {
                            roundCounts[idx] += 1
                            activeTotal += 1
                            break
                        }
                    }
                }

                var winnerIdx = -1
                var minVotes = Int.MAX_VALUE
                var elimIdx = -1
                for (i in 0 until m) {
                    if (!active[i]) continue
                    if (activeTotal > 0 && roundCounts[i] > activeTotal / 2.0) {
                        winnerIdx = i
                    }
                    val isLowerElim = roundCounts[i] < minVotes || (
                        roundCounts[i] == minVotes &&
                            elimIdx >= 0 &&
                            (firstVotes[i] < firstVotes[elimIdx] ||
                                (firstVotes[i] == firstVotes[elimIdx] && bordaScores[i] < bordaScores[elimIdx]))
                    )
                    if (isLowerElim) {
                        minVotes = roundCounts[i]
                        elimIdx = i
                    }
                }
                if (winnerIdx >= 0) {
                    irvWinnerId = ids[winnerIdx]
                    break
                }
                if (elimIdx < 0) break
                active[elimIdx] = false
            }
        }

        val rows = candidates.mapIndexed { i, cand ->
            val mss = if (n == 0) 0.0 else firstVotes[i].toDouble() / n.toDouble()
            val cs = if (n == 0) 0.0 else approvalScores[i].toDouble() / n.toDouble()
            val avgRank = if (n == 0) m.toDouble() else rankSum[i].toDouble() / n.toDouble()
            val pss = when {
                n == 0 -> 0.0
                m <= 1 -> 1.0
                else -> (m.toDouble() - avgRank) / (m.toDouble() - 1.0)
            }
            val runnerUp = if (firstVotes[i] == maxFirst) secondFirst else maxFirst
            val wcs = if (n == 0) 0.0 else max(0.0, (firstVotes[i] - runnerUp).toDouble() / n.toDouble())
            val wri = when {
                n == 0 -> 0.0
                m <= 1 -> 1.0
                else -> bordaScores[i].toDouble() / ((m - 1).toDouble() * n.toDouble())
            }

            val score = weights.mss * mss +
                weights.cs * cs +
                weights.pss * pss +
                weights.wcs * wcs +
                weights.wri * wri

            CandidateResult(
                candidateId = cand.id,
                fullName = cand.fullName,
                platformSummary = cand.platformSummary,
                team = cand.team,
                rawIndicators = RawIndicators(
                    mss = round4(mss),
                    cs = round4(cs),
                    pss = round4(pss),
                    wcs = round4(wcs),
                    wri = round4(wri)
                ),
                weightedIndicators = RawIndicators(
                    mss = round4(weights.mss * mss),
                    cs = round4(weights.cs * cs),
                    pss = round4(weights.pss * pss),
                    wcs = round4(weights.wcs * wcs),
                    wri = round4(weights.wri * wri)
                ),
                botoScore = round4(score),
                botoRank = 1,
                isTied = false,
                comparative = ComparativeMetrics(
                    pluralityVotes = firstVotes[i],
                    bordaScore = bordaScores[i].toDouble(),
                    approvalVotes = approvalScores[i],
                    copelandScore = copelandScores[i],
                    isIrvWinner = irvWinnerId == cand.id
                )
            )
        }

        val sorted = rows.sortedWith(
            compareByDescending<CandidateResult> { it.botoScore }
                .thenByDescending { it.rawIndicators.mss }
                .thenByDescending { it.rawIndicators.pss }
                .thenByDescending { it.comparative.copelandScore }
        ).toMutableList()

        fun isExactTie(a: CandidateResult, b: CandidateResult): Boolean =
            a.botoScore == b.botoScore &&
                a.rawIndicators.mss == b.rawIndicators.mss &&
                a.rawIndicators.pss == b.rawIndicators.pss &&
                a.comparative.copelandScore == b.comparative.copelandScore

        for (idx in sorted.indices) {
            if (idx > 0 && isExactTie(sorted[idx - 1], sorted[idx])) {
                val sharedRank = sorted[idx - 1].botoRank
                sorted[idx - 1] = sorted[idx - 1].copy(isTied = true)
                sorted[idx] = sorted[idx].copy(botoRank = sharedRank, isTied = true)
            } else {
                sorted[idx] = sorted[idx].copy(botoRank = idx + 1)
            }
        }

        return sorted
    }

    fun computeTeamStandings(
        teams: List<TeamInfo>,
        positions: List<PositionResults>
    ): List<TeamStanding> {
        return teams.map { team ->
            val teamCandidates = positions.flatMap { pos ->
                pos.candidates
                    .filter { it.team?.id == team.id }
                    .map { cand -> cand to (pos.validBallots > 0 && cand.botoRank <= pos.maxWinners) }
            }
            val totalCandidates = teamCandidates.size
            val seatsWon = teamCandidates.count { it.second }
            val avgScore = if (totalCandidates == 0) {
                0.0
            } else {
                round4(teamCandidates.sumOf { it.first.botoScore } / totalCandidates.toDouble())
            }
            TeamStanding(
                teamId = team.id,
                teamName = team.name,
                shortCode = team.shortCode,
                colorHex = team.colorHex,
                totalCandidates = totalCandidates,
                seatsWon = seatsWon,
                avgBotoScore = avgScore
            )
        }.sortedWith(
            compareByDescending<TeamStanding> { it.seatsWon }
                .thenByDescending { it.avgBotoScore }
                .thenBy { it.teamName }
        )
    }
}
