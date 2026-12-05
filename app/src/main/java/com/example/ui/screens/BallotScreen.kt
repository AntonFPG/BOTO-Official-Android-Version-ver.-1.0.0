package com.example.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.DoNotDisturbAlt
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.model.CandidateInfo
import com.example.model.PositionBallotDraft
import com.example.model.PositionInfo
import com.example.ui.VoterUiState
import com.example.ui.components.CountdownChip
import com.example.ui.components.TeamBadge
import com.example.ui.theme.MonoFontFamily

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BallotScreen(
    state: VoterUiState,
    onToggleCandidateRank: (positionId: String, candidateId: String) -> Unit,
    onToggleAbstain: (positionId: String) -> Unit,
    onClearRanks: (positionId: String) -> Unit,
    onPreviousStep: () -> Unit,
    onNextOrReview: () -> Unit,
    onDismissReview: () -> Unit,
    onCastFinalBallot: () -> Unit,
    onSignOut: () -> Unit
) {
    val positions = state.positions
    val currentPosition = positions.getOrNull(state.currentStepIndex)

    BackHandler(enabled = state.currentStepIndex > 0 && !state.showReviewSheet) {
        onPreviousStep()
    }

    Scaffold(
        modifier = Modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            Surface(
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(horizontal = 20.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = state.election?.title.orEmpty(),
                                style = MaterialTheme.typography.titleMedium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = if (positions.isNotEmpty()) {
                                    stringResource(
                                        R.string.ballot_step_progress,
                                        state.currentStepIndex + 1,
                                        positions.size
                                    )
                                } else {
                                    ""
                                },
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            if (state.countdownText.isNotBlank()) {
                                CountdownChip(
                                    label = state.countdownText,
                                    isUrgent = state.isCountdownUrgent
                                )
                            }
                            IconButton(
                                onClick = onSignOut,
                                modifier = Modifier.testTag("ballot_sign_out_button")
                            ) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Outlined.Logout,
                                    contentDescription = stringResource(R.string.results_sign_out)
                                )
                            }
                        }
                    }
                    if (positions.isNotEmpty()) {
                        LinearProgressIndicator(
                            progress = { (state.currentStepIndex + 1).toFloat() / positions.size.toFloat() },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(CircleShape)
                        )
                    }
                }
            }
        },
        bottomBar = {
            if (currentPosition != null) {
                val draft = state.draftsByPosition[currentPosition.id] ?: PositionBallotDraft()
                val isStepComplete = draft.isComplete(currentPosition.candidates.size)
                val isLastStep = state.currentStepIndex >= positions.lastIndex

                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(horizontal = 20.dp, vertical = 14.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (state.currentStepIndex > 0) {
                            OutlinedButton(
                                onClick = onPreviousStep,
                                shape = MaterialTheme.shapes.medium,
                                modifier = Modifier
                                    .height(50.dp)
                                    .testTag("ballot_previous_button")
                            ) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                                    contentDescription = null,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(stringResource(R.string.ballot_previous))
                            }
                        }

                        Button(
                            onClick = onNextOrReview,
                            enabled = isStepComplete && !state.isSubmittingBallot,
                            shape = MaterialTheme.shapes.medium,
                            modifier = Modifier
                                .weight(1f)
                                .height(50.dp)
                                .testTag("ballot_next_or_review_button")
                        ) {
                            Text(
                                text = if (isLastStep) {
                                    stringResource(R.string.ballot_review)
                                } else {
                                    stringResource(R.string.ballot_next)
                                }
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Icon(
                                imageVector = if (isLastStep) Icons.Outlined.VerifiedUser else Icons.AutoMirrored.Outlined.ArrowForward,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            if (currentPosition == null) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Text(
                        text = "No ballot positions configured yet.",
                        style = MaterialTheme.typography.titleMedium
                    )
                }
            } else {
                val draft = state.draftsByPosition[currentPosition.id] ?: PositionBallotDraft()

                LazyColumn(
                    modifier = Modifier
                        .fillMaxSize()
                        .widthIn(max = 600.dp)
                        .align(Alignment.TopCenter),
                    contentPadding = PaddingValues(horizontal = 20.dp, vertical = 20.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                text = currentPosition.title,
                                style = MaterialTheme.typography.headlineMedium,
                                color = MaterialTheme.colorScheme.onBackground
                            )
                            if (currentPosition.description.isNotBlank()) {
                                Text(
                                    text = currentPosition.description,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = stringResource(R.string.ballot_rank_instruction),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.weight(1f)
                                )
                                if (draft.rankedCandidateIds.isNotEmpty() || draft.isAbstain) {
                                    TextButton(
                                        onClick = { onClearRanks(currentPosition.id) },
                                        modifier = Modifier.testTag("clear_ranks_button")
                                    ) {
                                        Icon(
                                            imageVector = Icons.Outlined.Refresh,
                                            contentDescription = null,
                                            modifier = Modifier.size(16.dp)
                                        )
                                        Spacer(modifier = Modifier.width(4.dp))
                                        Text(stringResource(R.string.ballot_clear_ranks))
                                    }
                                }
                            }
                        }
                    }

                    item {
                        AnimatedVisibility(visible = state.ballotError != null) {
                            Surface(
                                shape = MaterialTheme.shapes.small,
                                color = MaterialTheme.colorScheme.errorContainer
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(12.dp),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.ErrorOutline,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.error
                                    )
                                    Text(
                                        text = state.ballotError.orEmpty(),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onErrorContainer
                                    )
                                }
                            }
                        }
                    }

                    items(currentPosition.candidates, key = { it.id }) { candidate ->
                        val rankIndex = draft.rankedCandidateIds.indexOf(candidate.id)
                        val rankNumber = if (rankIndex >= 0) rankIndex + 1 else null
                        CandidateRankCard(
                            candidate = candidate,
                            rankNumber = rankNumber,
                            isDimmed = draft.isAbstain,
                            onClick = { onToggleCandidateRank(currentPosition.id, candidate.id) }
                        )
                    }

                    item {
                        Spacer(modifier = Modifier.height(4.dp))
                        AbstainCard(
                            isSelected = draft.isAbstain,
                            onClick = { onToggleAbstain(currentPosition.id) }
                        )
                    }
                }
            }
        }
    }

    if (state.showReviewSheet) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { if (!state.isSubmittingBallot) onDismissReview() },
            sheetState = sheetState,
            containerColor = MaterialTheme.colorScheme.surface
        ) {
            BallotReviewContent(
                positions = state.positions,
                drafts = state.draftsByPosition,
                isSubmitting = state.isSubmittingBallot,
                onCastFinalBallot = onCastFinalBallot,
                onCancel = onDismissReview
            )
        }
    }
}

@Composable
private fun CandidateRankCard(
    candidate: CandidateInfo,
    rankNumber: Int?,
    isDimmed: Boolean,
    onClick: () -> Unit
) {
    val isRanked = rankNumber != null
    val borderColor by animateColorAsState(
        targetValue = if (isRanked) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
        animationSpec = spring(),
        label = "candidateBorder"
    )
    val cardColor by animateColorAsState(
        targetValue = if (isRanked) {
            MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.28f)
        } else {
            MaterialTheme.colorScheme.surface
        },
        animationSpec = spring(),
        label = "candidateSurface"
    )

    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .minimumInteractiveComponentSize()
            .clip(MaterialTheme.shapes.medium)
            .clickable(onClick = onClick)
            .testTag("candidate_card_${candidate.id}"),
        shape = MaterialTheme.shapes.medium,
        color = if (isDimmed) MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f) else cardColor,
        border = BorderStroke(if (isRanked) 2.dp else 1.dp, borderColor)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Rank Pill
            Surface(
                modifier = Modifier.size(42.dp),
                shape = CircleShape,
                color = if (isRanked) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Text(
                        text = if (rankNumber != null) ordinalLabel(rankNumber) else "—",
                        style = MaterialTheme.typography.labelLarge.copy(fontFamily = MonoFontFamily),
                        fontWeight = FontWeight.Bold,
                        color = if (isRanked) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Text(
                    text = candidate.fullName,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                TeamBadge(team = candidate.team)
                if (candidate.platformSummary.isNotBlank()) {
                    Text(
                        text = candidate.platformSummary,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

@Composable
private fun AbstainCard(
    isSelected: Boolean,
    onClick: () -> Unit
) {
    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .minimumInteractiveComponentSize()
            .clip(MaterialTheme.shapes.medium)
            .clickable(onClick = onClick)
            .testTag("abstain_toggle"),
        shape = MaterialTheme.shapes.medium,
        color = if (isSelected) MaterialTheme.colorScheme.tertiaryContainer.copy(alpha = 0.55f) else MaterialTheme.colorScheme.surface,
        border = BorderStroke(
            width = if (isSelected) 2.dp else 1.dp,
            color = if (isSelected) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.outline
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Icon(
                imageVector = if (isSelected) Icons.Outlined.CheckCircle else Icons.Outlined.DoNotDisturbAlt,
                contentDescription = null,
                tint = if (isSelected) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.onSurfaceVariant
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.ballot_abstain_title),
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = stringResource(R.string.ballot_abstain_subtitle),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun BallotReviewContent(
    positions: List<PositionInfo>,
    drafts: Map<String, PositionBallotDraft>,
    isSubmitting: Boolean,
    onCastFinalBallot: () -> Unit,
    onCancel: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(horizontal = 20.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(
            text = stringResource(R.string.ballot_review_title),
            style = MaterialTheme.typography.headlineSmall
        )
        Surface(
            shape = MaterialTheme.shapes.small,
            color = MaterialTheme.colorScheme.tertiaryContainer.copy(alpha = 0.5f)
        ) {
            Text(
                text = stringResource(R.string.ballot_review_warning),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onTertiaryContainer,
                modifier = Modifier.padding(12.dp)
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            positions.forEach { pos ->
                val draft = drafts[pos.id] ?: PositionBallotDraft()
                val candidatesById = pos.candidates.associateBy { it.id }

                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text(
                            text = pos.title,
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                        if (draft.isAbstain) {
                            Text(
                                text = stringResource(R.string.ballot_abstained_label),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.tertiary,
                                fontWeight = FontWeight.SemiBold
                            )
                        } else {
                            draft.rankedCandidateIds.forEachIndexed { idx, cid ->
                                val cand = candidatesById[cid]
                                if (cand != null) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Text(
                                            text = ordinalLabel(idx + 1),
                                            style = MaterialTheme.typography.labelMedium.copy(fontFamily = MonoFontFamily),
                                            color = MaterialTheme.colorScheme.primary,
                                            fontWeight = FontWeight.Bold
                                        )
                                        Text(
                                            text = cand.fullName,
                                            style = MaterialTheme.typography.bodyMedium,
                                            modifier = Modifier.weight(1f)
                                        )
                                        if (cand.team != null) {
                                            Text(
                                                text = cand.team.shortCode,
                                                style = MaterialTheme.typography.labelSmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        HorizontalDivider(color = MaterialTheme.colorScheme.outline)

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            OutlinedButton(
                onClick = onCancel,
                enabled = !isSubmitting,
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .weight(1f)
                    .height(50.dp)
            ) {
                Text("Edit")
            }
            Button(
                onClick = onCastFinalBallot,
                enabled = !isSubmitting,
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .weight(2f)
                    .height(50.dp)
                    .testTag("cast_final_ballot_button")
            ) {
                if (isSubmitting) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(18.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.onPrimary
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(stringResource(R.string.ballot_casting))
                } else {
                    Text(stringResource(R.string.ballot_cast_button))
                }
            }
        }
        Spacer(modifier = Modifier.height(8.dp))
    }
}

private fun ordinalLabel(rank: Int): String = when {
    rank % 100 in 11..13 -> "${rank}th"
    rank % 10 == 1 -> "${rank}st"
    rank % 10 == 2 -> "${rank}nd"
    rank % 10 == 3 -> "${rank}rd"
    else -> "${rank}th"
}
