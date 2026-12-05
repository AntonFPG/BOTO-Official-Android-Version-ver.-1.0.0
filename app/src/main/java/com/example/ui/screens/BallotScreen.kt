package com.example.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.DoNotDisturbAlt
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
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
import com.example.R
import com.example.model.CandidateInfo
import com.example.model.PositionBallotDraft
import com.example.model.PositionInfo
import com.example.ui.VoterUiState
import com.example.ui.components.BotoErrorBanner
import com.example.ui.components.BotoPrimaryButton
import com.example.ui.components.BotoSecondaryButton
import com.example.ui.components.CountdownChip
import com.example.ui.components.TeamBadge
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.BotoSpacing
import com.example.ui.theme.MonoFontFamily

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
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
                border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(horizontal = BotoSpacing.Medium, vertical = BotoSpacing.Small),
                    verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = state.election?.title.orEmpty(),
                                style = MaterialTheme.typography.titleMedium,
                                maxLines = 2,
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
                            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
                        ) {
                            if (state.countdownText.isNotBlank()) {
                                CountdownChip(
                                    label = state.countdownText,
                                    isUrgent = state.isCountdownUrgent
                                )
                            }
                            IconButton(
                                onClick = onSignOut,
                                modifier = Modifier
                                    .minimumInteractiveComponentSize()
                                    .testTag("ballot_sign_out_button")
                            ) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Outlined.Logout,
                                    contentDescription = stringResource(R.string.results_logout)
                                )
                            }
                        }
                    }
                    if (positions.isNotEmpty()) {
                        LinearProgressIndicator(
                            progress = { (state.currentStepIndex + 1).toFloat() / positions.size.toFloat() },
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(BotoDimens.ProgressBarHeight)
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
                    border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .navigationBarsPadding()
                            .padding(horizontal = BotoSpacing.Medium, vertical = BotoSpacing.Small)
                            .height(IntrinsicSize.Max),
                        horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (state.currentStepIndex > 0) {
                            BotoSecondaryButton(
                                text = stringResource(R.string.ballot_previous),
                                onClick = onPreviousStep,
                                leadingIcon = Icons.AutoMirrored.Outlined.ArrowBack,
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight()
                                    .testTag("ballot_previous_button")
                            )
                        }

                        BotoPrimaryButton(
                            text = if (isLastStep) {
                                stringResource(R.string.ballot_review)
                            } else {
                                stringResource(R.string.ballot_next)
                            },
                            onClick = onNextOrReview,
                            enabled = isStepComplete && !state.isSubmittingBallot,
                            trailingIcon = if (isLastStep) {
                                Icons.Outlined.VerifiedUser
                            } else {
                                Icons.AutoMirrored.Outlined.ArrowForward
                            },
                            modifier = Modifier
                                .weight(1.35f)
                                .fillMaxHeight()
                                .testTag("ballot_next_or_review_button")
                        )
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
                        .padding(BotoSpacing.XLarge),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Text(
                        text = stringResource(R.string.ballot_no_positions),
                        style = MaterialTheme.typography.titleMedium
                    )
                }
            } else {
                val draft = state.draftsByPosition[currentPosition.id] ?: PositionBallotDraft()

                LazyColumn(
                    modifier = Modifier
                        .fillMaxSize()
                        .widthIn(max = BotoDimens.MaxContentWidth)
                        .align(Alignment.TopCenter),
                    contentPadding = PaddingValues(
                        horizontal = BotoSpacing.Medium,
                        vertical = BotoSpacing.Medium
                    ),
                    verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                ) {
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)) {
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
                            FlowRow(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
                            ) {
                                Text(
                                    text = stringResource(R.string.ballot_rank_instruction),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.align(Alignment.CenterVertically)
                                )
                                if (draft.rankedCandidateIds.isNotEmpty() || draft.isAbstain) {
                                    TextButton(
                                        onClick = { onClearRanks(currentPosition.id) },
                                        modifier = Modifier
                                            .align(Alignment.CenterVertically)
                                            .defaultMinSize(minHeight = BotoDimens.TouchTargetMin)
                                            .testTag("clear_ranks_button")
                                    ) {
                                        Icon(
                                            imageVector = Icons.Outlined.Refresh,
                                            contentDescription = null,
                                            modifier = Modifier.size(BotoDimens.IconSmall)
                                        )
                                        Spacer(modifier = Modifier.width(BotoSpacing.XSmall))
                                        Text(stringResource(R.string.ballot_clear_ranks))
                                    }
                                }
                            }
                        }
                    }

                    item {
                        AnimatedVisibility(visible = state.ballotError != null) {
                            BotoErrorBanner(message = state.ballotError.orEmpty())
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
                        Spacer(modifier = Modifier.height(BotoSpacing.XSmall))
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
        border = BorderStroke(
            if (isRanked) BotoDimens.BorderSelected else BotoDimens.BorderThin,
            borderColor
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(BotoSpacing.Medium),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
        ) {
            // Rank Pill
            Surface(
                modifier = Modifier.size(BotoDimens.RankPillSize),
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
                verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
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
            width = if (isSelected) BotoDimens.BorderSelected else BotoDimens.BorderThin,
            color = if (isSelected) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.outline
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(BotoSpacing.Medium),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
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
            .imePadding()
            .padding(horizontal = BotoSpacing.Medium, vertical = BotoSpacing.Small),
        verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
    ) {
        Text(
            text = stringResource(R.string.ballot_review_title),
            style = MaterialTheme.typography.headlineSmall
        )

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
        ) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.small,
                color = MaterialTheme.colorScheme.tertiaryContainer.copy(alpha = 0.5f)
            ) {
                Text(
                    text = stringResource(R.string.ballot_review_warning),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onTertiaryContainer,
                    modifier = Modifier.padding(BotoSpacing.Medium)
                )
            }

            positions.forEach { pos ->
                val draft = drafts[pos.id] ?: PositionBallotDraft()
                val candidatesById = pos.candidates.associateBy { it.id }

                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
                    border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(BotoSpacing.Medium),
                        verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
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
                                        horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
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
            modifier = Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Max),
            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
        ) {
            BotoSecondaryButton(
                text = stringResource(R.string.ballot_edit_button),
                onClick = onCancel,
                enabled = !isSubmitting,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
            )
            BotoPrimaryButton(
                text = stringResource(R.string.ballot_cast_button),
                onClick = onCastFinalBallot,
                enabled = !isSubmitting,
                isLoading = isSubmitting,
                loadingText = stringResource(R.string.ballot_casting),
                modifier = Modifier
                    .weight(1.75f)
                    .fillMaxHeight()
                    .testTag("cast_final_ballot_button")
            )
        }
        Spacer(modifier = Modifier.height(BotoSpacing.Small))
    }
}

private fun ordinalLabel(rank: Int): String = when {
    rank % 100 in 11..13 -> "${rank}th"
    rank % 10 == 1 -> "${rank}st"
    rank % 10 == 2 -> "${rank}nd"
    rank % 10 == 3 -> "${rank}rd"
    else -> "${rank}th"
}
