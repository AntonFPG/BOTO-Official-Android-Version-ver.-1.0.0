package com.example.ui

import android.util.Log
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.BuildConfig
import com.example.data.FirebaseVoterRepository
import com.example.model.BallotPositionSubmission
import com.example.model.BoothContextResponse
import com.example.model.DeviceHoldStatus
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
import kotlinx.coroutines.withTimeoutOrNull

enum class VoterDestination {
    AUTH,
    BALLOT,
    RESULTS,
    LOCKED
}

data class VoterUiState(
    val isCheckingSession: Boolean = true,
    val isDeviceHoldVerifiedClear: Boolean = false,
    val destination: VoterDestination = VoterDestination.AUTH,
    val signedInEmail: String? = null,
    val lockTitle: String = "",
    val lockMessage: String = "",
    val canRetrySessionCheck: Boolean = false,

    // Screen 1: QR Pass & Key Entry
    val manualKeyInput: String = "",
    val isAuthenticating: Boolean = false,
    val authError: String? = null,

    // Active voter pass & election state
    val keyHash: String? = null,
    val voterStatus: VoterStatusInfo? = null,
    val election: ElectionInfo? = null,
    val positions: List<PositionInfo> = emptyList(),
    val serverOffsetMs: Long = 0L,
    val countdownText: String = "",
    val resultsCloseCountdownText: String = "",
    val isCountdownUrgent: Boolean = false,

    // Screen 2: Guided Ranked Ballot
    val currentStepIndex: Int = 0,
    val draftsByPosition: Map<String, PositionBallotDraft> = emptyMap(),
    val showReviewSheet: Boolean = false,
    val isSubmittingBallot: Boolean = false,
    val ballotError: String? = null,

    // Screen 3: Time-Gated Results
    val isLoadingResults: Boolean = false,
    val isEndingResults: Boolean = false,
    val resultsError: String? = null,
    val officialResults: OfficialResultsResponse? = null,
    val expandedBreakdownPositions: Set<String> = emptySet(),
    val showLogoutDialog: Boolean = false,
    val showEndResultsConfirmation: Boolean = false
)

class VoterViewModel(
    private val repository: FirebaseVoterRepository,
    private val currentUserId: String,
    signedInEmail: String?,
    private val savedStateHandle: SavedStateHandle = SavedStateHandle()
) : ViewModel() {

    private val _uiState = MutableStateFlow(VoterUiState(signedInEmail = signedInEmail))
    val uiState: StateFlow<VoterUiState> = _uiState.asStateFlow()

    private fun persistDraftState(
        electionId: String?,
        stepIndex: Int,
        drafts: Map<String, PositionBallotDraft>
    ) {
        if (electionId.isNullOrBlank()) return
        savedStateHandle[KEY_DRAFT_ELECTION_ID] = electionId
        savedStateHandle[KEY_DRAFT_STEP_INDEX] = stepIndex
        val encoded = drafts.entries.joinToString("\n") { (posId, draft) ->
            val flag = if (draft.isAbstain) "1" else "0"
            val ids = draft.rankedCandidateIds.joinToString(",")
            "$posId|$flag|$ids"
        }
        savedStateHandle[KEY_DRAFTS_ENCODED] = encoded
    }

    private fun clearPersistedDrafts() {
        savedStateHandle.remove<String>(KEY_DRAFT_ELECTION_ID)
        savedStateHandle.remove<Int>(KEY_DRAFT_STEP_INDEX)
        savedStateHandle.remove<String>(KEY_DRAFTS_ENCODED)
    }

    private fun restorePersistedDrafts(
        electionId: String,
        positions: List<PositionInfo>
    ): Pair<Int, Map<String, PositionBallotDraft>> {
        val savedElectionId = savedStateHandle.get<String>(KEY_DRAFT_ELECTION_ID)
        if (savedElectionId != electionId) {
            return 0 to positions.associate { pos ->
                pos.id to (_uiState.value.draftsByPosition[pos.id] ?: PositionBallotDraft())
            }
        }
        val raw = savedStateHandle.get<String>(KEY_DRAFTS_ENCODED).orEmpty()
        val parsed = mutableMapOf<String, PositionBallotDraft>()
        raw.lineSequence().filter { it.isNotBlank() }.forEach { line ->
            val parts = line.split("|", limit = 3)
            if (parts.size == 3) {
                val posId = parts[0]
                val isAbstain = parts[1] == "1"
                val ids = if (parts[2].isBlank()) emptyList() else parts[2].split(",").filter { it.isNotBlank() }
                parsed[posId] = PositionBallotDraft(isAbstain = isAbstain, rankedCandidateIds = ids)
            }
        }
        val validDrafts = positions.associate { pos ->
            val validCandidateIds = pos.candidates.map { it.id }.toSet()
            val candidateDraft = parsed[pos.id] ?: _uiState.value.draftsByPosition[pos.id] ?: PositionBallotDraft()
            val cleanedIds = candidateDraft.rankedCandidateIds.filter { it in validCandidateIds }.distinct()
            pos.id to PositionBallotDraft(
                isAbstain = candidateDraft.isAbstain,
                rankedCandidateIds = if (candidateDraft.isAbstain) emptyList() else cleanedIds
            )
        }
        val maxStep = (positions.size - 1).coerceAtLeast(0)
        val restoredStep = (savedStateHandle.get<Int>(KEY_DRAFT_STEP_INDEX) ?: 0).coerceIn(0, maxStep)
        return restoredStep to validDrafts
    }

    init {
        restoreClaimedSession()
        startCountdownTicker()
    }

    private fun startCountdownTicker() {
        viewModelScope.launch {
            while (true) {
                val state = _uiState.value
                val election = state.officialResults?.election ?: state.election
                val endsAtMs = TimeUtils.parseIsoMillis(
                    state.officialResults?.endsAt ?: election?.endsAt
                )
                if (endsAtMs != null) {
                    val estimatedServerNow = System.currentTimeMillis() + state.serverOffsetMs
                    val pollRemaining = endsAtMs - estimatedServerNow
                    val windowMinutes = (election?.resultsWindowMinutes ?: 1440L).coerceIn(10L, 525600L)
                    val resultsCloseAtMs = endsAtMs + windowMinutes * 60_000L
                    val resultsWindowRemaining = resultsCloseAtMs - estimatedServerNow

                    _uiState.update {
                        it.copy(
                            countdownText = TimeUtils.formatDurationRemaining(pollRemaining),
                            resultsCloseCountdownText = TimeUtils.formatDurationRemaining(resultsWindowRemaining),
                            isCountdownUrgent = pollRemaining in 1L..300_000L
                        )
                    }

                    if (state.destination == VoterDestination.RESULTS) {
                        if (resultsWindowRemaining <= 0L && !state.isEndingResults) {
                            endResultsEarly(trigger = "expired")
                        } else if (pollRemaining <= 0L &&
                            state.officialResults?.unlocked == false &&
                            !state.isLoadingResults
                        ) {
                            refreshResults()
                        }
                    }
                }
                delay(1000L)
            }
        }
    }

    fun retrySessionVerification() {
        _uiState.update {
            it.copy(
                isCheckingSession = true,
                isDeviceHoldVerifiedClear = false,
                lockTitle = "",
                lockMessage = "",
                canRetrySessionCheck = false
            )
        }
        restoreClaimedSession()
    }

    fun verifyDeviceHoldBeforeScanner() {
        if (_uiState.value.destination != VoterDestination.AUTH || _uiState.value.isCheckingSession) {
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isDeviceHoldVerifiedClear = false) }
            val result = withTimeoutOrNull(10_000L) {
                repository.checkDeviceHold(currentUserId)
            }
            if (result == null) {
                _uiState.update {
                    it.copy(
                        isDeviceHoldVerifiedClear = false,
                        destination = VoterDestination.LOCKED,
                        lockTitle = "Connection Required",
                        lockMessage = "Timed out verifying device status. Connect to the internet and retry.",
                        canRetrySessionCheck = true
                    )
                }
                return@launch
            }
            result.fold(
                onSuccess = { holdStatus ->
                    when (holdStatus) {
                        is DeviceHoldStatus.Clear -> {
                            _uiState.update { it.copy(isDeviceHoldVerifiedClear = true) }
                        }
                        is DeviceHoldStatus.BlockedByOther -> {
                            _uiState.update {
                                it.copy(
                                    isDeviceHoldVerifiedClear = false,
                                    destination = VoterDestination.LOCKED,
                                    lockTitle = "Device Holding Results",
                                    lockMessage = holdStatus.message,
                                    canRetrySessionCheck = false
                                )
                            }
                        }
                        is DeviceHoldStatus.OwnedActive -> {
                            _uiState.update {
                                it.copy(
                                    isCheckingSession = true,
                                    isDeviceHoldVerifiedClear = false
                                )
                            }
                            restoreClaimedSession()
                        }
                    }
                },
                onFailure = { error ->
                    Log.w("VoterViewModel", "Pre-scanner device hold check failed: ${error.message}", error)
                    _uiState.update {
                        it.copy(
                            isDeviceHoldVerifiedClear = false,
                            destination = VoterDestination.LOCKED,
                            lockTitle = "Verification Required",
                            lockMessage = error.localizedMessage
                                ?: "Unable to verify device status offline. Connect to the internet and retry.",
                            canRetrySessionCheck = true
                        )
                    }
                }
            )
        }
    }

    private fun restoreClaimedSession() {
        viewModelScope.launch {
            val result = withTimeoutOrNull(10000L) {
                repository.findClaimedSession(currentUserId)
            }
            if (result == null) {
                Log.w("VoterViewModel", "Timed out checking existing voter session for uid=$currentUserId")
                // Fail closed when verification times out so voted/locked devices cannot bypass server checks.
                _uiState.update {
                    it.copy(
                        isCheckingSession = false,
                        isDeviceHoldVerifiedClear = false,
                        destination = VoterDestination.LOCKED,
                        lockTitle = "Connection Required",
                        lockMessage = "Timed out verifying voter and device status. Connect to the internet and retry.",
                        canRetrySessionCheck = true
                    )
                }
                return@launch
            }
            result.fold(
                onSuccess = { ctx ->
                    when {
                        ctx == null -> {
                            _uiState.update {
                                it.copy(
                                    isCheckingSession = false,
                                    isDeviceHoldVerifiedClear = true,
                                    destination = VoterDestination.AUTH
                                )
                            }
                        }
                        ctx.code == FirebaseVoterRepository.CODE_DEVICE_HOLD_OTHER_VOTER -> {
                            _uiState.update {
                                it.copy(
                                    isCheckingSession = false,
                                    isDeviceHoldVerifiedClear = false,
                                    destination = VoterDestination.LOCKED,
                                    lockTitle = "Device Holding Results",
                                    lockMessage = ctx.message ?: FirebaseVoterRepository.MSG_DEVICE_HOLD_OTHER_VOTER,
                                    canRetrySessionCheck = false
                                )
                            }
                        }
                        ctx.code == FirebaseVoterRepository.CODE_VOTED_OTHER_DEVICE -> {
                            _uiState.update {
                                it.copy(
                                    isCheckingSession = false,
                                    isDeviceHoldVerifiedClear = false,
                                    destination = VoterDestination.LOCKED,
                                    lockTitle = "Voter Already Voted",
                                    lockMessage = ctx.message ?: FirebaseVoterRepository.MSG_VOTED_OTHER_DEVICE,
                                    canRetrySessionCheck = false
                                )
                            }
                        }
                        ctx.code == FirebaseVoterRepository.CODE_DEVICE_LOCKED_OTHER_VOTER -> {
                            _uiState.update {
                                it.copy(
                                    isCheckingSession = false,
                                    isDeviceHoldVerifiedClear = false,
                                    destination = VoterDestination.LOCKED,
                                    lockTitle = "Device Already Used",
                                    lockMessage = ctx.message ?: FirebaseVoterRepository.MSG_DEVICE_LOCKED_OTHER_VOTER,
                                    canRetrySessionCheck = false
                                )
                            }
                        }
                        !ctx.ok || ctx.election == null || ctx.voter == null -> {
                            _uiState.update {
                                it.copy(
                                    isCheckingSession = false,
                                    isDeviceHoldVerifiedClear = true,
                                    destination = VoterDestination.AUTH,
                                    authError = ctx.message
                                )
                            }
                        }
                        else -> applyBoothContext(ctx)
                    }
                },
                onFailure = { error ->
                    Log.w("VoterViewModel", "Failed restoring voter session: ${error.message}", error)
                    // Fail closed so offline/network errors never expose ballot entry to locked/voted users.
                    _uiState.update {
                        it.copy(
                            isCheckingSession = false,
                            isDeviceHoldVerifiedClear = false,
                            destination = VoterDestination.LOCKED,
                            lockTitle = "Verification Required",
                            lockMessage = error.localizedMessage
                                ?: "Unable to verify voter and device status. Connect to the internet and retry.",
                            canRetrySessionCheck = true
                        )
                    }
                }
            )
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
        if (_uiState.value.isAuthenticating || !_uiState.value.isDeviceHoldVerifiedClear) return

        viewModelScope.launch {
            _uiState.update { it.copy(isAuthenticating = true, authError = null) }
            val result = repository.verifyAndClaimVoterKey(trimmed, source)
            result.fold(
                onSuccess = { ctx ->
                    when {
                        ctx.code == FirebaseVoterRepository.CODE_DEVICE_HOLD_OTHER_VOTER -> {
                            _uiState.update {
                                it.copy(
                                    isAuthenticating = false,
                                    isDeviceHoldVerifiedClear = false,
                                    destination = VoterDestination.LOCKED,
                                    lockTitle = "Device Holding Results",
                                    lockMessage = ctx.message ?: FirebaseVoterRepository.MSG_DEVICE_HOLD_OTHER_VOTER,
                                    canRetrySessionCheck = false
                                )
                            }
                        }
                        ctx.code == FirebaseVoterRepository.CODE_VOTED_OTHER_DEVICE -> {
                            _uiState.update {
                                it.copy(
                                    isAuthenticating = false,
                                    isDeviceHoldVerifiedClear = false,
                                    destination = VoterDestination.LOCKED,
                                    lockTitle = "Voter Already Voted",
                                    lockMessage = ctx.message ?: FirebaseVoterRepository.MSG_VOTED_OTHER_DEVICE,
                                    canRetrySessionCheck = false
                                )
                            }
                        }
                        ctx.code == FirebaseVoterRepository.CODE_DEVICE_LOCKED_OTHER_VOTER -> {
                            _uiState.update {
                                it.copy(
                                    isAuthenticating = false,
                                    isDeviceHoldVerifiedClear = false,
                                    destination = VoterDestination.LOCKED,
                                    lockTitle = "Device Already Used",
                                    lockMessage = ctx.message ?: FirebaseVoterRepository.MSG_DEVICE_LOCKED_OTHER_VOTER,
                                    canRetrySessionCheck = false
                                )
                            }
                        }
                        !ctx.ok || ctx.election == null || ctx.voter == null -> {
                            Log.w("VoterViewModel", "Key verification rejected (${ctx.code}): ${ctx.message}")
                            _uiState.update {
                                it.copy(
                                    isAuthenticating = false,
                                    authError = ctx.message ?: "Unable to verify voter key."
                                )
                            }
                        }
                        else -> applyBoothContext(ctx)
                    }
                },
                onFailure = { error ->
                    Log.e("VoterViewModel", "Key verification error: ${error.message}", error)
                    _uiState.update {
                        it.copy(
                            isAuthenticating = false,
                            authError = error.localizedMessage ?: "Unable to verify voter key."
                        )
                    }
                }
            )
        }
    }

    private fun applyBoothContext(ctx: BoothContextResponse) {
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

        if (nextDestination == VoterDestination.BALLOT && ctx.positions.isEmpty()) {
            Log.w("VoterViewModel", "Election ${election.id} has no visible positions for voter booth")
            _uiState.update {
                it.copy(
                    isCheckingSession = false,
                    isAuthenticating = false,
                    authError = "This election has no positions published yet. Ask the admin to add positions and reopen polls."
                )
            }
            return
        }

        if (BuildConfig.DEBUG) {
            Log.d("VoterViewModel", "Applying booth context destination=$nextDestination positions=${ctx.positions.size}")
        }

        val (restoredStep, initialDrafts) = if (nextDestination == VoterDestination.BALLOT) {
            restorePersistedDrafts(election.id, ctx.positions)
        } else {
            clearPersistedDrafts()
            0 to emptyMap()
        }

        _uiState.update {
            it.copy(
                isCheckingSession = false,
                isAuthenticating = false,
                authError = null,
                destination = nextDestination,
                keyHash = voter.keyHash,
                voterStatus = voter,
                election = election,
                positions = ctx.positions,
                serverOffsetMs = offset,
                currentStepIndex = restoredStep,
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
            val nextDrafts = state.draftsByPosition + (positionId to nextDraft)
            persistDraftState(state.election?.id, state.currentStepIndex, nextDrafts)
            state.copy(
                draftsByPosition = nextDrafts,
                ballotError = null
            )
        }
    }

    fun moveCandidateRank(positionId: String, candidateId: String, delta: Int) {
        if (delta == 0) return
        _uiState.update { state ->
            val current = state.draftsByPosition[positionId] ?: return@update state
            val list = current.rankedCandidateIds.toMutableList()
            val fromIndex = list.indexOf(candidateId)
            if (fromIndex < 0) return@update state
            val toIndex = (fromIndex + delta).coerceIn(0, list.lastIndex)
            if (toIndex == fromIndex) return@update state
            list.removeAt(fromIndex)
            list.add(toIndex, candidateId)
            val nextDraft = PositionBallotDraft(isAbstain = false, rankedCandidateIds = list)
            val nextDrafts = state.draftsByPosition + (positionId to nextDraft)
            persistDraftState(state.election?.id, state.currentStepIndex, nextDrafts)
            state.copy(
                draftsByPosition = nextDrafts,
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
            val nextDrafts = state.draftsByPosition + (positionId to nextDraft)
            persistDraftState(state.election?.id, state.currentStepIndex, nextDrafts)
            state.copy(
                draftsByPosition = nextDrafts,
                ballotError = null
            )
        }
    }

    fun clearPositionRanks(positionId: String) {
        _uiState.update { state ->
            val nextDrafts = state.draftsByPosition + (positionId to PositionBallotDraft())
            persistDraftState(state.election?.id, state.currentStepIndex, nextDrafts)
            state.copy(
                draftsByPosition = nextDrafts,
                ballotError = null
            )
        }
    }

    fun goToPreviousStep() {
        _uiState.update { state ->
            val nextStep = (state.currentStepIndex - 1).coerceAtLeast(0)
            persistDraftState(state.election?.id, nextStep, state.draftsByPosition)
            state.copy(currentStepIndex = nextStep, ballotError = null)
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
                val nextStep = it.currentStepIndex + 1
                persistDraftState(it.election?.id, nextStep, it.draftsByPosition)
                it.copy(currentStepIndex = nextStep, ballotError = null)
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
        val keyHash = state.keyHash ?: return
        val election = state.election ?: return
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
            val res = repository.castRankedBallot(keyHash, election, submissions)
            res.fold(
                onSuccess = { cast ->
                    if (!cast.ok) {
                        when (cast.code) {
                            FirebaseVoterRepository.CODE_VOTED_OTHER_DEVICE -> {
                                _uiState.update {
                                    it.copy(
                                        isSubmittingBallot = false,
                                        showReviewSheet = false,
                                        draftsByPosition = emptyMap(),
                                        destination = VoterDestination.LOCKED,
                                        lockTitle = "Voter Already Voted",
                                        lockMessage = cast.message ?: FirebaseVoterRepository.MSG_VOTED_OTHER_DEVICE,
                                        canRetrySessionCheck = false
                                    )
                                }
                            }
                            FirebaseVoterRepository.CODE_DEVICE_LOCKED_OTHER_VOTER -> {
                                _uiState.update {
                                    it.copy(
                                        isSubmittingBallot = false,
                                        showReviewSheet = false,
                                        draftsByPosition = emptyMap(),
                                        destination = VoterDestination.LOCKED,
                                        lockTitle = "Device Already Used",
                                        lockMessage = cast.message ?: FirebaseVoterRepository.MSG_DEVICE_LOCKED_OTHER_VOTER,
                                        canRetrySessionCheck = false
                                    )
                                }
                            }
                            "ALREADY_VOTED" -> {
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
                            }
                            else -> {
                                _uiState.update {
                                    it.copy(
                                        isSubmittingBallot = false,
                                        showReviewSheet = false,
                                        ballotError = cast.message ?: "Unable to cast ballot."
                                    )
                                }
                            }
                        }
                        return@fold
                    }

                    clearPersistedDrafts()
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
                            showReviewSheet = false,
                            ballotError = error.localizedMessage ?: "Network error while casting ballot."
                        )
                    }
                }
            )
        }
    }

    fun refreshResults() {
        val electionId = _uiState.value.election?.id ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isLoadingResults = true, resultsError = null) }
            val result = repository.fetchOfficialResults(electionId)
            result.fold(
                onSuccess = { response ->
                    val serverNowMs = TimeUtils.parseIsoMillis(response.serverNow)
                    val offset = if (serverNowMs != null) serverNowMs - System.currentTimeMillis() else _uiState.value.serverOffsetMs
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
                            resultsError = error.localizedMessage ?: "Unable to check official results."
                        )
                    }
                }
            )
        }
    }

    fun setShowLogoutDialog(show: Boolean) {
        _uiState.update { it.copy(showLogoutDialog = show) }
    }

    fun setShowEndResultsConfirmation(show: Boolean) {
        _uiState.update { it.copy(showEndResultsConfirmation = show, showLogoutDialog = false) }
    }

    fun endResultsEarly(trigger: String = "manual") {
        val state = _uiState.value
        if (state.isEndingResults) return
        val electionId = state.election?.id
        viewModelScope.launch {
            _uiState.update { it.copy(isEndingResults = true, resultsError = null) }
            val result = if (!electionId.isNullOrBlank()) {
                repository.endResultsEarly(electionId, trigger)
            } else {
                Result.success(Unit)
            }
            result.fold(
                onSuccess = {
                    _uiState.update {
                        it.copy(
                            isEndingResults = false,
                            isDeviceHoldVerifiedClear = false,
                            showLogoutDialog = false,
                            showEndResultsConfirmation = false,
                            destination = VoterDestination.AUTH,
                            keyHash = null,
                            voterStatus = null,
                            election = null,
                            officialResults = null,
                            countdownText = "",
                            resultsCloseCountdownText = ""
                        )
                    }
                    verifyDeviceHoldBeforeScanner()
                },
                onFailure = { err ->
                    _uiState.update {
                        it.copy(
                            isEndingResults = false,
                            showEndResultsConfirmation = false,
                            resultsError = err.localizedMessage
                                ?: "Unable to end results offline. Connect to the internet and try again."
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

    private companion object {
        const val KEY_DRAFT_ELECTION_ID = "draft_election_id"
        const val KEY_DRAFT_STEP_INDEX = "draft_step_index"
        const val KEY_DRAFTS_ENCODED = "drafts_encoded"
    }
}
