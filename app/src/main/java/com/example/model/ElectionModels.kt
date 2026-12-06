package com.example.model

import androidx.annotation.Keep
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentId
import com.google.firebase.firestore.IgnoreExtraProperties
import com.google.firebase.firestore.ServerTimestamp

// --- Firestore Deserialization Models (Defaults + @Keep + @IgnoreExtraProperties) ---

@Keep
@IgnoreExtraProperties
data class ElectionDoc(
    @DocumentId val id: String = "",
    val title: String = "",
    val description: String = "",
    val status: String = "draft",
    val startsAt: Timestamp? = null,
    val endsAt: Timestamp? = null,
    val weightMss: Double = 0.25,
    val weightCs: Double = 0.20,
    val weightPss: Double = 0.25,
    val weightWcs: Double = 0.10,
    val weightWri: Double = 0.20,
    val resultsWindowMinutes: Long = 1440L,
    val createdBy: String = "",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class TeamDoc(
    @DocumentId val id: String = "",
    val electionId: String = "",
    val electionStatus: String = "draft",
    val name: String = "",
    val shortCode: String = "",
    val colorHex: String = "#1E3A8A",
    val tagline: String = "",
    val sortOrder: Long = 0L,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class PositionDoc(
    @DocumentId val id: String = "",
    val electionId: String = "",
    val electionStatus: String = "draft",
    val title: String = "",
    val description: String = "",
    val maxWinners: Long = 1L,
    val sortOrder: Long = 0L,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class CandidateDoc(
    @DocumentId val id: String = "",
    val electionId: String = "",
    val electionStatus: String = "draft",
    val positionId: String = "",
    val teamId: String? = null,
    val fullName: String = "",
    val platformSummary: String = "",
    val sortOrder: Long = 0L,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class VoterKeyDoc(
    @DocumentId val keyHash: String = "",
    val electionId: String = "",
    val keyPrefix: String = "",
    val labelOrGroup: String = "General",
    val status: String = "unused",
    val scannedByUid: String? = null,
    val scannedAt: Timestamp? = null,
    val votedAt: Timestamp? = null,
    val receiptCode: String? = null,
    val deviceHash: String? = null,
    val resetPending: Boolean = false,
    val voterEmail: String? = null,
    val voterName: String? = null,
    val revokedReason: String? = null,
    val expiresAt: Timestamp? = null,
    val ttlSeconds: Long? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class BallotEntryDoc(
    val positionId: String = "",
    val abstain: Boolean = false,
    val rankedCandidateIds: List<String> = emptyList()
)

@Keep
@IgnoreExtraProperties
data class BallotSubmissionDoc(
    @DocumentId val id: String = "",
    val electionId: String = "",
    val unlocksAt: Timestamp? = null,
    val entries: List<BallotEntryDoc> = emptyList(),
    @ServerTimestamp val submittedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class DeviceHoldDoc(
    @DocumentId val deviceHash: String = "",
    val uid: String = "",
    val electionId: String = "",
    val holdUntil: Timestamp? = null,
    val active: Boolean = false,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

sealed interface DeviceHoldStatus {
    data object Clear : DeviceHoldStatus
    data class OwnedActive(
        val electionId: String,
        val holdUntil: Timestamp?
    ) : DeviceHoldStatus
    data class BlockedByOther(
        val electionId: String,
        val message: String
    ) : DeviceHoldStatus
}

// --- Domain & UI Presentation Models ---

data class BotoWeights(
    val mss: Double = 0.25,
    val cs: Double = 0.20,
    val pss: Double = 0.25,
    val wcs: Double = 0.10,
    val wri: Double = 0.20
)

data class TeamInfo(
    val id: String = "",
    val name: String = "",
    val shortCode: String = "",
    val colorHex: String = "#1E3A8A",
    val tagline: String = ""
)

data class CandidateInfo(
    val id: String = "",
    val fullName: String = "",
    val platformSummary: String = "",
    val sortOrder: Int = 0,
    val team: TeamInfo? = null
)

data class PositionInfo(
    val id: String = "",
    val title: String = "",
    val description: String = "",
    val maxWinners: Int = 1,
    val sortOrder: Int = 0,
    val candidates: List<CandidateInfo> = emptyList()
)

data class ElectionInfo(
    val id: String = "",
    val title: String = "",
    val description: String = "",
    val status: String = "draft",
    val startsAt: String = "",
    val endsAt: String = "",
    val endsAtTimestamp: Timestamp? = null,
    val resultsWindowMinutes: Long = 1440L,
    val resultsUnlocked: Boolean = false,
    val weights: BotoWeights = BotoWeights()
)

data class VoterStatusInfo(
    val keyHash: String = "",
    val keyPrefix: String = "",
    val labelOrGroup: String = "General",
    val status: String = "unused",
    val votedAt: String? = null,
    val receiptCode: String? = null,
    val deviceHash: String? = null,
    val resetPending: Boolean = false,
    val resultsEndedAt: String? = null,
    val expiresAt: String? = null
)

data class BoothContextResponse(
    val ok: Boolean,
    val code: String? = null,
    val message: String? = null,
    val serverNow: String? = null,
    val voter: VoterStatusInfo? = null,
    val election: ElectionInfo? = null,
    val teams: List<TeamInfo> = emptyList(),
    val positions: List<PositionInfo> = emptyList()
)

data class BallotPositionSubmission(
    val positionId: String,
    val isAbstain: Boolean,
    val rankedCandidateIds: List<String>
)

data class CastBallotResponse(
    val ok: Boolean,
    val code: String? = null,
    val message: String? = null,
    val receiptCode: String? = null,
    val votedAt: String? = null,
    val endsAt: String? = null
)

data class RawIndicators(
    val mss: Double = 0.0,
    val cs: Double = 0.0,
    val pss: Double = 0.0,
    val wcs: Double = 0.0,
    val wri: Double = 0.0
)

data class ComparativeMetrics(
    val pluralityVotes: Int = 0,
    val bordaScore: Double = 0.0,
    val approvalVotes: Int = 0,
    val copelandScore: Double = 0.0,
    val isIrvWinner: Boolean = false
)

data class CandidateResult(
    val candidateId: String = "",
    val fullName: String = "",
    val platformSummary: String = "",
    val team: TeamInfo? = null,
    val rawIndicators: RawIndicators = RawIndicators(),
    val weightedIndicators: RawIndicators = RawIndicators(),
    val botoScore: Double = 0.0,
    val botoRank: Int = 1,
    val isTied: Boolean = false,
    val comparative: ComparativeMetrics = ComparativeMetrics()
)

data class PositionResults(
    val positionId: String = "",
    val title: String = "",
    val maxWinners: Int = 1,
    val validBallots: Int = 0,
    val abstentions: Int = 0,
    val candidates: List<CandidateResult> = emptyList()
)

data class ResultsOverview(
    val totalEligibleKeys: Int = 0,
    val scannedKeys: Int = 0,
    val ballotsCast: Int = 0,
    val turnoutPercent: Double = 0.0
)

data class TeamStanding(
    val teamId: String = "",
    val teamName: String = "",
    val shortCode: String = "",
    val colorHex: String = "#1E3A8A",
    val totalCandidates: Int = 0,
    val seatsWon: Int = 0,
    val avgBotoScore: Double = 0.0
)

data class OfficialResultsResponse(
    val ok: Boolean,
    val code: String? = null,
    val message: String? = null,
    val unlocked: Boolean = false,
    val serverNow: String? = null,
    val endsAt: String? = null,
    val electionTitle: String? = null,
    val election: ElectionInfo? = null,
    val overview: ResultsOverview? = null,
    val teamStandings: List<TeamStanding> = emptyList(),
    val positions: List<PositionResults> = emptyList()
)

data class PositionBallotDraft(
    val isAbstain: Boolean = false,
    val rankedCandidateIds: List<String> = emptyList()
) {
    fun isComplete(expectedCandidateCount: Int): Boolean {
        if (isAbstain) return true
        return expectedCandidateCount > 0 && rankedCandidateIds.size == expectedCandidateCount
    }
}
