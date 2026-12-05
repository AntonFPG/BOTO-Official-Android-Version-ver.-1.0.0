package com.example.model

import com.squareup.moshi.Json
import com.squareup.moshi.JsonClass

@JsonClass(generateAdapter = true)
data class BotoWeights(
    val mss: Double = 0.25,
    val cs: Double = 0.20,
    val pss: Double = 0.25,
    val wcs: Double = 0.10,
    val wri: Double = 0.20
)

@JsonClass(generateAdapter = true)
data class TeamInfo(
    val id: String,
    val name: String,
    @Json(name = "short_code") val shortCode: String,
    @Json(name = "color_hex") val colorHex: String,
    val tagline: String = ""
)

@JsonClass(generateAdapter = true)
data class CandidateInfo(
    val id: String,
    @Json(name = "full_name") val fullName: String,
    @Json(name = "platform_summary") val platformSummary: String = "",
    @Json(name = "sort_order") val sortOrder: Int = 0,
    val team: TeamInfo? = null
)

@JsonClass(generateAdapter = true)
data class PositionInfo(
    val id: String,
    val title: String,
    val description: String = "",
    @Json(name = "max_winners") val maxWinners: Int = 1,
    @Json(name = "sort_order") val sortOrder: Int = 0,
    val candidates: List<CandidateInfo> = emptyList()
)

@JsonClass(generateAdapter = true)
data class ElectionInfo(
    val id: String,
    val title: String,
    val description: String = "",
    val status: String,
    @Json(name = "starts_at") val startsAt: String,
    @Json(name = "ends_at") val endsAt: String,
    @Json(name = "results_unlocked") val resultsUnlocked: Boolean = false,
    val weights: BotoWeights = BotoWeights()
)

@JsonClass(generateAdapter = true)
data class VoterStatusInfo(
    @Json(name = "key_prefix") val keyPrefix: String,
    @Json(name = "label_or_group") val labelOrGroup: String = "General",
    val status: String,
    @Json(name = "voted_at") val votedAt: String? = null,
    @Json(name = "receipt_code") val receiptCode: String? = null
)

@JsonClass(generateAdapter = true)
data class VoterAuthResponse(
    val ok: Boolean,
    val code: String? = null,
    val message: String? = null,
    @Json(name = "access_token") val accessToken: String? = null,
    val voter: VoterStatusInfo? = null,
    val election: ElectionInfo? = null
)

@JsonClass(generateAdapter = true)
data class BoothContextResponse(
    val ok: Boolean,
    val code: String? = null,
    val message: String? = null,
    @Json(name = "server_now") val serverNow: String? = null,
    val voter: VoterStatusInfo? = null,
    val election: ElectionInfo? = null,
    val teams: List<TeamInfo> = emptyList(),
    val positions: List<PositionInfo> = emptyList()
)

@JsonClass(generateAdapter = true)
data class BallotPositionSubmission(
    @Json(name = "position_id") val positionId: String,
    @Json(name = "is_abstain") val isAbstain: Boolean,
    @Json(name = "ranked_candidate_ids") val rankedCandidateIds: List<String>
)

@JsonClass(generateAdapter = true)
data class CastBallotResponse(
    val ok: Boolean,
    val code: String? = null,
    val message: String? = null,
    @Json(name = "receipt_code") val receiptCode: String? = null,
    @Json(name = "voted_at") val votedAt: String? = null,
    @Json(name = "ends_at") val endsAt: String? = null
)

@JsonClass(generateAdapter = true)
data class RawIndicators(
    val mss: Double = 0.0,
    val cs: Double = 0.0,
    val pss: Double = 0.0,
    val wcs: Double = 0.0,
    val wri: Double = 0.0
)

@JsonClass(generateAdapter = true)
data class ComparativeMetrics(
    @Json(name = "plurality_votes") val pluralityVotes: Int = 0,
    @Json(name = "borda_score") val bordaScore: Double = 0.0,
    @Json(name = "approval_votes") val approvalVotes: Int = 0,
    @Json(name = "copeland_score") val copelandScore: Double = 0.0,
    @Json(name = "is_irv_winner") val isIrvWinner: Boolean = false
)

@JsonClass(generateAdapter = true)
data class CandidateResult(
    @Json(name = "candidate_id") val candidateId: String,
    @Json(name = "full_name") val fullName: String,
    @Json(name = "platform_summary") val platformSummary: String = "",
    val team: TeamInfo? = null,
    @Json(name = "raw_indicators") val rawIndicators: RawIndicators = RawIndicators(),
    @Json(name = "weighted_indicators") val weightedIndicators: RawIndicators = RawIndicators(),
    @Json(name = "boto_score") val botoScore: Double = 0.0,
    @Json(name = "boto_rank") val botoRank: Int = 1,
    val comparative: ComparativeMetrics = ComparativeMetrics()
)

@JsonClass(generateAdapter = true)
data class PositionResults(
    @Json(name = "position_id") val positionId: String,
    val title: String,
    @Json(name = "max_winners") val maxWinners: Int = 1,
    @Json(name = "valid_ballots") val validBallots: Int = 0,
    val abstentions: Int = 0,
    val candidates: List<CandidateResult> = emptyList()
)

@JsonClass(generateAdapter = true)
data class ResultsOverview(
    @Json(name = "total_eligible_keys") val totalEligibleKeys: Int = 0,
    @Json(name = "scanned_keys") val scannedKeys: Int = 0,
    @Json(name = "ballots_cast") val ballotsCast: Int = 0,
    @Json(name = "turnout_percent") val turnoutPercent: Double = 0.0
)

@JsonClass(generateAdapter = true)
data class TeamStanding(
    @Json(name = "team_id") val teamId: String,
    @Json(name = "team_name") val teamName: String,
    @Json(name = "short_code") val shortCode: String,
    @Json(name = "color_hex") val colorHex: String,
    @Json(name = "total_candidates") val totalCandidates: Int = 0,
    @Json(name = "seats_won") val seatsWon: Int = 0,
    @Json(name = "avg_boto_score") val avgBotoScore: Double = 0.0
)

@JsonClass(generateAdapter = true)
data class OfficialResultsResponse(
    val ok: Boolean,
    val code: String? = null,
    val message: String? = null,
    val unlocked: Boolean = false,
    @Json(name = "server_now") val serverNow: String? = null,
    @Json(name = "ends_at") val endsAt: String? = null,
    @Json(name = "election_title") val electionTitle: String? = null,
    val election: ElectionInfo? = null,
    val overview: ResultsOverview? = null,
    @Json(name = "team_standings") val teamStandings: List<TeamStanding> = emptyList(),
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
