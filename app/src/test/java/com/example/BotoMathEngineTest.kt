package com.example

import com.example.data.BotoMathEngine
import com.example.data.FirebaseVoterRepository
import com.example.model.BallotEntryDoc
import com.example.model.CandidateInfo
import com.example.model.PositionInfo
import com.example.model.TeamInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BotoMathEngineTest {

    @Test
    fun computePositionResults_matchesReferenceBotoScoresAndComparativeWinners() {
        val teamA = TeamInfo(id = "t1", name = "Unity", shortCode = "UNI")
        val c1 = CandidateInfo(id = "c1", fullName = "Alice", sortOrder = 0, team = teamA)
        val c2 = CandidateInfo(id = "c2", fullName = "Bob", sortOrder = 1)
        val c3 = CandidateInfo(id = "c3", fullName = "Carol", sortOrder = 2)
        val c4 = CandidateInfo(id = "c4", fullName = "Dan", sortOrder = 3)

        val position = PositionInfo(
            id = "pos1",
            title = "President",
            maxWinners = 1,
            candidates = listOf(c1, c2, c3, c4)
        )

        // 10 valid ballots + 1 abstention
        val entries = buildList {
            repeat(6) { add(BallotEntryDoc(positionId = "pos1", abstain = false, rankedCandidateIds = listOf("c1", "c2", "c3", "c4"))) }
            repeat(2) { add(BallotEntryDoc(positionId = "pos1", abstain = false, rankedCandidateIds = listOf("c2", "c1", "c3", "c4"))) }
            repeat(2) { add(BallotEntryDoc(positionId = "pos1", abstain = false, rankedCandidateIds = listOf("c3", "c2", "c1", "c4"))) }
            add(BallotEntryDoc(positionId = "pos1", abstain = true, rankedCandidateIds = emptyList()))
        }

        val results = BotoMathEngine.computePositionResults(position, entries)
        assertEquals(10, results.validBallots)
        assertEquals(1, results.abstentions)
        assertEquals("c1", results.candidates.first().candidateId)
        assertEquals(1, results.candidates.first().botoRank)
        assertTrue(results.candidates.first().comparative.isIrvWinner)
        assertEquals(6, results.candidates.first().comparative.pluralityVotes)
    }

    @Test
    fun normalizeAndHashKey_stripsQrPrefixAndNormalizesCase() {
        val h1 = FirebaseVoterRepository.normalizeAndHashKey("BOTO1:boto-ab12-cd34-ef56")
        val h2 = FirebaseVoterRepository.normalizeAndHashKey("  BOTO-AB12-CD34-EF56 ")
        assertEquals(64, h1.length)
        assertEquals(h1, h2)
    }
}
