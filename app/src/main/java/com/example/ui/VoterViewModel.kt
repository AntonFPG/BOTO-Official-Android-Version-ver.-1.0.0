package com.example.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.SupabaseVoterClient
import com.example.data.VoterSessionStore
import com.example.model.BallotPositionSubmission
import com.example.model.BoothContextResponse
import com.example.model.ElectionInfo
import com.example.model.OfficialResultsResponse
import com.example.model.PositionBallotDraft
import com.example.model.PositionInfo
import com.example.model.VoterStatusInfo
import com.example.ui.util.TimeUtils
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class VoterDestination {
    AUTH,
    BALLOT,
    RESULTS
}

data class VoterUiState(
    val isSupabaseConfigured: Boolean = true,
    val isCheckingSession: Boolean = true,
    val destination: VoterDestination = VoterDestination.AUTH,

    // Screen 1: Auth
    val manualKeyInput: String = "",
    val isAuthenticating: Boolean = false,
    val authError: String? = null,

    // Active voter session
    val voterJwt: String? = null,
    val voterStatus: VoterStatusInfo? = null,
    val election: ElectionInfo? = null,
    val positions: List<PositionInfo> = emptyList(),
    val serverOffsetMs: Long = 0L,
    val countdownText: String = "",
    val isCountdownUrgent: Boolean = false,

    // Screen 2: Guided Ranked Ballot
    val currentStepIndex: Int = 0,
    val draftsByPosition: Map<String, PositionBallotDraft> = emptyMap(),
    val showReviewSheet: Boolean = false,
    val isSubmittingBallot: Boolean = false,
    val ballotError: String? = null,

    // Screen 3: Time-Gated Results
    val isLoadingResults: Boolean = false,
    val resultsError: String? = null,
    val officialResults: OfficialResultsResponse? = null,
    val expandedBreakdownPositions: Set<String> = emptySet()
)

class VoterViewModel(application: Application) : AndroidViewModel(application) {

    private val client = SupabaseVoterClient()
    private val sessionStore = VoterSessionStore(application)

    private val _uiState = MutableStateFlow(
        VoterUiState(isSupabaseConfigured = client.isConfigured())
    )
    val uiState: StateFlow<VoterUiState> = _uiState.asStateFlow()

    init {
        restorePersistedSession()
        startCountdownTicker()
    }

    private fun startCountdownTicker() {
        viewModelScope.launch {
            while (true) {
                val state = _uiState.value
                val endsAtMs = TimeUtils.parseIsoMillis(
                    state.officialResults?.endsAt ?: state.election?.endsAt
                )
                if (endsAtMs != null) {
                    val estimatedServerNow = System.currentTimeMillis() + state.serverOffsetMs
                    val remaining = endsAtMs - estimatedServerNow
                    _uiState.update {
                        it.copy(
                            countdownText = TimeUtils.formatDurationRemaining(remaining),
                            isCountdownUrgent = remaining in 1L..300_000L
                        )
                    }
                    // Auto-refresh results once the server deadline passes while on Results screen.
                    if (remaining <= 0L &&
                        state.destination == VoterDestination.RESULTS &&
                        state.officialResults?.unlocked == false &&
                        !state.isLoadingResults
                    ) {
                        refreshResults()
                    }
                }
                delay(1000L)
            }
        }
    }

    private fun restorePersistedSession() {
        viewModelScope.launch {
            if (!client.isConfigured()) {
                _uiState.update {
                    it.copy(isCheckingSession = false, isSupabaseConfigured = false)
                }
                return@launch
            }
            val saved = sessionStore.getCurrentSession()
            if (saved == null) {
                _uiState.update { it.copy(isCheckingSession = false) }
                return@launch
            }
            loadBoothAndRoute(saved.accessToken)
        }
    }

    fun onManualKeyChanged(value: String) {
        _uiState.update { it.copy(manualKeyInput = value.uppercase(), authError = null) }
    }

    fun submitVoterKey(rawKey: String, source: String) {
        val trimmed = rawKey.trim()
        if (trimmed.isBlank()) {
            _uiState.update { it.copy(authError = "Please enter or scan a valid voter key.") }
            return
        }
        if (_uiState.value.isAuthenticating) return

        viewModelScope.launch {
            _uiState.update { it.copy(isAuthenticating = true, authError = null) }
            val result = client.authenticateVoterKey(trimmed, source)
            result.fold(
                onSuccess = { auth ->
                    if (!auth.ok || auth.accessToken.isNullOrBlank() || auth.election == null) {
                        _uiState.update {
                            it.copy(
                                isAuthenticating = false,
                                authError = auth.message ?: "Authentication failed."
                            )
                        }
                        return@fold
                    }
                    sessionStore.saveSession(auth.accessToken, auth.election.id)
                    loadBoothAndRoute(auth.accessToken)
                },
                onFailure = { error ->
                    _uiState.update {
                        it.copy(
                            isAuthenticating = false,
                            authError = error.message ?: "Unable to verify voter key."
                        )
                    }
                }
            )
        }
    }

    private suspend fun loadBoothAndRoute(voterJwt: String) {
        val boothResult = client.fetchBoothContext(voterJwt)
        boothResult.fold(
            onSuccess = { ctx ->
                if (!ctx.ok || ctx.election == null || ctx.voter == null) {
                    sessionStore.clearSession()
                    _uiState.update {
                        it.copy(
                            isCheckingSession = false,
                            isAuthenticating = false,
                            destination = VoterDestination.AUTH,
                            authError = ctx.message ?: "Voter session expired. Please scan again."
                        )
                    }
                    return@fold
                }
                applyBoothContext(voterJwt, ctx)
            },
            onFailure = { error ->
                _uiState.update {
                    it.copy(
                        isCheckingSession = false,
                        isAuthenticating = false,
                        authError = error.message ?: "Network error while loading election."
                    )
                }
            }
        )
    }

    private fun applyBoothContext(voterJwt: String, ctx: BoothContextResponse) {
        val election = ctx.election!!
        val voter = ctx.voter!!
        val serverNowMs = TimeUtils.parseIsoMillis(ctx.serverNow)
        val offset = if (serverNowMs != null) serverNowMs - System.currentTimeMillis() else 0L
        val endsAtMs = TimeUtils.parseIsoMillis(election.endsAt)
        val isPastDeadline = election.resultsUnlocked ||
            election.status == "closed" ||
            (endsAtMs != null && (serverNowMs ?: System.currentTimeMillis()) >= endsAtMs)

        val nextDestination = if (voter.status == "voted" || isPastDeadline) {
            VoterDestination.RESULTS
        } else {
            VoterDestination.BALLOT
        }

        val initialDrafts = ctx.positions.associate { pos ->
            pos.id to (_uiState.value.draftsByPosition[pos.id] ?: PositionBallotDraft())
        }

        _uiState.update {
            it.copy(
                isCheckingSession = false,
                isAuthenticating = false,
                authError = null,
                destination = nextDestination,
                voterJwt = voterJwt,
                voterStatus = voter,
                election = election,
                positions = ctx.positions,
                serverOffsetMs = offset,
                currentStepIndex = 0,
                draftsByPosition = initialDrafts,
                showReviewSheet = false,
                ballotError = null
            )
        }

        if (nextDestination == VoterDestination.RESULTS) {
            refreshResults()
        }
    }

    fun toggleCandidateRank(positionId: String, candidateId: String) {
        _uiState.update { state ->
            val current = state.draftsByPosition[positionId] ?: PositionBallotDraft()
            val updatedList = current.rankedCandidateIds.toMutableList()
            if (updatedList.contains(candidateId)) {
                updatedList.remove(candidateId)
            } else {
                updatedList.add(candidateId)
            }
            val nextDraft = PositionBallotDraft(isAbstain = false, rankedCandidateIds = updatedList)
            state.copy(
                draftsByPosition = state.draftsByPosition + (positionId to nextDraft),
                ballotError = null
            )
        }
    }

    fun toggleAbstain(positionId: String) {
        _uiState.update { state ->
            val current = state.draftsByPosition[positionId] ?: PositionBallotDraft()
            val nextDraft = if (current.isAbstain) {
                PositionBallotDraft(isAbstain = false, rankedCandidateIds = emptyList())
            } else {
                PositionBallotDraft(isAbstain = true, rankedCandidateIds = emptyList())
            }
            state.copy(
                draftsByPosition = state.draftsByPosition + (positionId to nextDraft),
                ballotError = null
            )
        }
    }

    fun clearPositionRanks(positionId: String) {
        _uiState.update { state ->
            state.copy(
                draftsByPosition = state.draftsByPosition + (positionId to PositionBallotDraft()),
                ballotError = null
            )
        }
    }

    fun goToPreviousStep() {
        _uiState.update { state ->
            state.copy(currentStepIndex = (state.currentStepIndex - 1).coerceAtLeast(0), ballotError = null)
        }
    }

    fun goToNextStepOrReview() {
        val state = _uiState.value
        val currentPosition = state.positions.getOrNull(state.currentStepIndex) ?: return
        val currentDraft = state.draftsByPosition[currentPosition.id] ?: PositionBallotDraft()

        if (!currentDraft.isComplete(currentPosition.candidates.size)) {
            _uiState.update {
                it.copy(
                    ballotError = "Rank all ${currentPosition.candidates.size} candidates or choose Abstain before continuing."
                )
            }
            return
        }

        if (state.currentStepIndex < state.positions.lastIndex) {
            _uiState.update {
                it.copy(currentStepIndex = it.currentStepIndex + 1, ballotError = null)
            }
        } else {
            val allComplete = state.positions.all { pos ->
                (state.draftsByPosition[pos.id] ?: PositionBallotDraft()).isComplete(pos.candidates.size)
            }
            if (allComplete) {
                _uiState.update { it.copy(showReviewSheet = true, ballotError = null) }
            } else {
                _uiState.update { it.copy(ballotError = "Please complete every position before submitting.") }
            }
        }
    }

    fun dismissReviewSheet() {
        _uiState.update { it.copy(showReviewSheet = false) }
    }

    fun castFinalBallot() {
        val state = _uiState.value
        val jwt = state.voterJwt ?: return
        val electionId = state.election?.id ?: return
        if (state.isSubmittingBallot) return

        val submissions = state.positions.map { pos ->
            val draft = state.draftsByPosition[pos.id] ?: PositionBallotDraft()
            BallotPositionSubmission(
                positionId = pos.id,
                isAbstain = draft.isAbstain,
                rankedCandidateIds = if (draft.isAbstain) emptyList() else draft.rankedCandidateIds
            )
        }

        viewModelScope.launch {
            _uiState.update { it.copy(isSubmittingBallot = true, ballotError = null) }
            val res = client.castRankedBallot(jwt, electionId, submissions)
            res.fold(
                onSuccess = { cast ->
                    if (!cast.ok) {
                        if (cast.code == "ALREADY_VOTED") {
                            _uiState.update {
                                it.copy(
                                    isSubmittingBallot = false,
                                    showReviewSheet = false,
                                    destination = VoterDestination.RESULTS,
                                    voterStatus = it.voterStatus?.copy(
                                        status = "voted",
                                        receiptCode = cast.receiptCode,
                                        votedAt = cast.votedAt
                                    )
                                )
                            }
                            refreshResults()
                        } else {
                            _uiState.update {
                                it.copy(
                                    isSubmittingBallot = false,
                                    showReviewSheet = false,
                                    ballotError = cast.message ?: "Unable to cast ballot."
                                )
                            }
                        }
                        return@fold
                    }

                    _uiState.update {
                        it.copy(
                            isSubmittingBallot = false,
                            showReviewSheet = false,
                            draftsByPosition = emptyMap(),
                            destination = VoterDestination.RESULTS,
                            voterStatus = it.voterStatus?.copy(
                                status = "voted",
                                receiptCode = cast.receiptCode,
                                votedAt = cast.votedAt
                            )
                        )
                    }
                    refreshResults()
                },
                onFailure = { error ->
                    _uiState.update {
                        it.copy(
                            isSubmittingBallot = false,
                            ballotError = error.message ?: "Network error while casting ballot."
                        )
                    }
                }
            )
        }
    }

    fun refreshResults() {
        val state = _uiState.value
        val jwt = state.voterJwt ?: return
        val electionId = state.election?.id ?: return

        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingResults = true, resultsError = null) }
            val result = client.fetchOfficialResults(jwt, electionId)
            result.fold(
                onSuccess = { response ->
                    val serverNowMs = TimeUtils.parseIsoMillis(response.serverNow)
                    val offset = if (serverNowMs != null) serverNowMs - System.currentTimeMillis() else state.serverOffsetMs
                    _uiState.update {
                        it.copy(
                            isLoadingResults = false,
                            resultsError = if (response.ok) null else response.message,
                            officialResults = if (response.ok) response else it.officialResults,
                            serverOffsetMs = offset
                        )
                    }
                },
                onFailure = { error ->
                    _uiState.update {
                        it.copy(
                            isLoadingResults = false,
                            resultsError = error.message ?: "Unable to check official results."
                        )
                    }
                }
            )
        }
    }

    fun togglePositionBreakdown(positionId: String) {
        _uiState.update { state ->
            val next = if (state.expandedBreakdownPositions.contains(positionId)) {
                state.expandedBreakdownPositions - positionId
            } else {
                state.expandedBreakdownPositions + positionId
            }
            state.copy(expandedBreakdownPositions = next)
        }
    }

    fun signOutVoter() {
        viewModelScope.launch {
            sessionStore.clearSession()
            _uiState.update {
                VoterUiState(
                    isSupabaseConfigured = client.isConfigured(),
                    isCheckingSession = false,
                    destination = VoterDestination.AUTH
                )
            }
        }
    }
}
