package com.example

import androidx.compose.ui.graphics.Color
import com.example.model.PositionBallotDraft
import com.example.ui.util.TimeUtils
import com.example.ui.util.parseSafeTeamColor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BallotValidationAndTimeTest {

    @Test
    fun positionDraft_requiresAllCandidatesRankedUnlessAbstained() {
        val emptyDraft = PositionBallotDraft()
        assertFalse(emptyDraft.isComplete(expectedCandidateCount = 3))

        val partialDraft = PositionBallotDraft(rankedCandidateIds = listOf("c1", "c2"))
        assertFalse(partialDraft.isComplete(expectedCandidateCount = 3))

        val fullDraft = PositionBallotDraft(rankedCandidateIds = listOf("c1", "c2", "c3"))
        assertTrue(fullDraft.isComplete(expectedCandidateCount = 3))

        val abstainDraft = PositionBallotDraft(isAbstain = true)
        assertTrue(abstainDraft.isComplete(expectedCandidateCount = 3))
    }

    @Test
    fun timeUtils_parsesPostgresIsoAndFormatsCountdown() {
        val millis = TimeUtils.parseIsoMillis("2026-12-05T18:30:00.123456+00:00")
        val millisZ = TimeUtils.parseIsoMillis("2026-12-05T18:30:00.123Z")
        val millisOffset = TimeUtils.parseIsoMillis("2026-12-06T02:30:00.123+08:00")
        assertNotNull(millis)
        assertEquals(millis, millisZ)
        assertEquals(millis, millisOffset)

        assertEquals("01:02:03", TimeUtils.formatDurationRemaining(3723_000L))
        assertEquals("2d 01:00:00", TimeUtils.formatDurationRemaining(176_400_000L))
        assertEquals("00:00:00", TimeUtils.formatDurationRemaining(-500L))
    }

    @Test
    fun parseSafeTeamColor_fallsBackGracefullyOnMalformedHex() {
        val parsed = parseSafeTeamColor("#1E3A8A", Color.Gray)
        assertEquals(Color(0xFF1E3A8A), parsed)

        val fallback = parseSafeTeamColor("invalid", Color.Gray)
        assertEquals(Color.Gray, fallback)
    }
}
