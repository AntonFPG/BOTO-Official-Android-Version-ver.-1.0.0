package com.example.ui.screens

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.view.WindowManager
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
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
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
import com.example.ui.components.BotoErrorBanner
import com.example.ui.components.BotoFloatingBottomDock
import com.example.ui.components.BotoFloatingHeader
import com.example.ui.components.BotoPrimaryButton
import com.example.ui.components.BotoSecondaryButton
import com.example.ui.components.BotoStatusPill
import com.example.ui.components.BotoTonalIconButton
import com.example.ui.components.CompactReviewRankBadge
import com.example.ui.components.CountdownChip
import com.example.ui.components.RankChoiceChip
import com.example.ui.components.RankMedallionBadge
import com.example.ui.components.RankPreferenceBar
import com.example.ui.components.RankingOrderTracker
import com.example.ui.components.TeamBadge
import com.example.ui.components.rankTierStyle
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.BotoSpacing

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun BallotScreen(
    state: VoterUiState,
    onToggleCandidateRank: (positionId: String, candidateId: String) -> Unit,
    onMoveCandidateRank: (positionId: String, candidateId: String, delta: Int) -> Unit,
    onToggleAbstain: (positionId: String) -> Unit,
    onClearRanks: (positionId: String) -> Unit,
    onPreviousStep: () -> Unit,
    onNextOrReview: () -> Unit,
    onDismissReview: () -> Unit,
    onCastFinalBallot: () -> Unit,
    onSignOut: () -> Unit
) {
    val context = LocalContext.current
    DisposableEffect(context) {
        val window = context.findHostActivity()?.window
        window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose {
            window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    val positions = state.positions
    val currentPosition = positions.getOrNull(state.currentStepIndex)

    BackHandler(enabled = state.currentStepIndex > 0 && !state.showReviewSheet) {
        onPreviousStep()
    }

    var floatingHeaderHeightPx by remember { mutableIntStateOf(0) }
    var floatingDockHeightPx by remember { mutableIntStateOf(0) }
    val density = LocalDensity.current
    val headerOffsetDp = with(density) { floatingHeaderHeightPx.toDp() }
        .coerceAtLeast(BotoDimens.FloatingHeaderFallbackOffset)
    val dockOffsetDp = with(density) { floatingDockHeightPx.toDp() }
        .coerceAtLeast(BotoDimens.FloatingDockFallbackOffset)

    val stepProgressText = if (positions.isNotEmpty()) {
        stringResource(R.string.ballot_step_progress, state.currentStepIndex + 1, positions.size)
    } else {
        null
    }
    val electionIdBadge = state.election?.id
        ?.takeIf { it.isNotBlank() }
        ?.let { stringResource(R.string.ballot_election_id_format, it) }
    val stepFraction = if (positions.isNotEmpty()) {
        (state.currentStepIndex + 1).toFloat() / positions.size.toFloat()
    } else {
        null
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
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
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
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
                    start = BotoSpacing.Medium,
                    end = BotoSpacing.Medium,
                    top = headerOffsetDp + BotoSpacing.Small,
                    bottom = dockOffsetDp + BotoSpacing.Large
                ),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                item {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = BotoSpacing.XSmall),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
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
                            AnimatedVisibility(
                                visible = draft.rankedCandidateIds.isNotEmpty() || draft.isAbstain
                            ) {
                                TextButton(
                                    onClick = { onClearRanks(currentPosition.id) },
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                    modifier = Modifier
                                        .defaultMinSize(minHeight = BotoDimens.TouchTargetMin)
                                        .testTag("clear_ranks_button")
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.Refresh,
                                        contentDescription = null,
                                        modifier = Modifier.size(BotoDimens.IconSmall)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = stringResource(R.string.ballot_clear_ranks),
                                        style = MaterialTheme.typography.labelMedium
                                    )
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

                item(key = "ranking_tracker_${currentPosition.id}") {
                    AnimatedVisibility(
                        visible = !draft.isAbstain && currentPosition.candidates.isNotEmpty()
                    ) {
                        RankingOrderTracker(
                            candidates = currentPosition.candidates,
                            rankedCandidateIds = draft.rankedCandidateIds,
                            onRemoveRankedCandidate = { candidateId ->
                                onToggleCandidateRank(currentPosition.id, candidateId)
                            }
                        )
                    }
                }

                val nextRankHint = if (
                    !draft.isAbstain &&
                    draft.rankedCandidateIds.size < currentPosition.candidates.size
                ) {
                    draft.rankedCandidateIds.size + 1
                } else {
                    null
                }

                items(currentPosition.candidates, key = { it.id }) { candidate ->
                    val rankIndex = draft.rankedCandidateIds.indexOf(candidate.id)
                    val rankNumber = if (rankIndex >= 0) rankIndex + 1 else null
                    val rankedCount = draft.rankedCandidateIds.size
                    CandidateRankCard(
                        candidate = candidate,
                        rankNumber = rankNumber,
                        rankedCount = rankedCount,
                        nextRankHint = nextRankHint,
                        totalCandidates = currentPosition.candidates.size,
                        isDimmed = draft.isAbstain,
                        onClick = { onToggleCandidateRank(currentPosition.id, candidate.id) },
                        onMoveUp = { onMoveCandidateRank(currentPosition.id, candidate.id, -1) },
                        onMoveDown = { onMoveCandidateRank(currentPosition.id, candidate.id, 1) }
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

        // Unified Floating Pill Header with Election ID and integrated slim progress bar
        BotoFloatingHeader(
            title = state.election?.title.orEmpty(),
            monoBadge = electionIdBadge,
            statusLabel = stepProgressText,
            statusDotColor = if (positions.isNotEmpty()) MaterialTheme.colorScheme.primary else null,
            progress = stepFraction,
            headerTestTag = "ballot_floating_header",
            trailingContent = {
                if (state.countdownText.isNotBlank()) {
                    CountdownChip(
                        label = state.countdownText,
                        isUrgent = state.isCountdownUrgent
                    )
                }
                BotoTonalIconButton(
                    icon = Icons.AutoMirrored.Outlined.Logout,
                    contentDescription = stringResource(R.string.results_logout),
                    onClick = onSignOut,
                    modifier = Modifier.testTag("ballot_sign_out_button")
                )
            },
            modifier = Modifier
                .align(Alignment.TopCenter)
                .fillMaxWidth()
                .widthIn(max = BotoDimens.MaxContentWidth)
                .onSizeChanged { floatingHeaderHeightPx = it.height }
        )

        // Floating Bottom Action Dock matching top header geometry
        if (currentPosition != null) {
            val draft = state.draftsByPosition[currentPosition.id] ?: PositionBallotDraft()
            val isStepComplete = draft.isComplete(currentPosition.candidates.size)
            val isLastStep = state.currentStepIndex >= positions.lastIndex

            BotoFloatingBottomDock(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .widthIn(max = BotoDimens.MaxContentWidth)
                    .onSizeChanged { floatingDockHeightPx = it.height }
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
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

    if (state.showReviewSheet) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { if (!state.isSubmittingBallot) onDismissReview() },
            sheetState = sheetState,
            containerColor = MaterialTheme.colorScheme.surface
        ) {
            BallotReviewContent(
                electionIdBadge = electionIdBadge,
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
    rankedCount: Int,
    nextRankHint: Int?,
    totalCandidates: Int,
    isDimmed: Boolean,
    onClick: () -> Unit,
    onMoveUp: () -> Unit,
    onMoveDown: () -> Unit
) {
    val isRanked = rankNumber != null
    val activeTier = rankNumber?.let { rankTierStyle(it) }

    val borderColor by animateColorAsState(
        targetValue = when {
            activeTier != null && !isDimmed -> activeTier.accent.copy(alpha = 0.85f)
            else -> MaterialTheme.colorScheme.outline.copy(alpha = 0.85f)
        },
        animationSpec = spring(),
        label = "candidateBorder"
    )
    val railColor by animateColorAsState(
        targetValue = when {
            activeTier != null && !isDimmed -> activeTier.accent
            else -> Color.Transparent
        },
        animationSpec = spring(),
        label = "candidateRail"
    )
    val tintStartColor by animateColorAsState(
        targetValue = when {
            activeTier != null && !isDimmed -> activeTier.surfaceTint.copy(alpha = 0.72f)
            isDimmed -> MaterialTheme.colorScheme.surface.copy(alpha = 0.45f)
            else -> MaterialTheme.colorScheme.surface
        },
        animationSpec = spring(),
        label = "candidateTintStart"
    )
    val baseSurfaceColor = if (isDimmed) {
        MaterialTheme.colorScheme.surface.copy(alpha = 0.45f)
    } else {
        MaterialTheme.colorScheme.surface
    }

    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .minimumInteractiveComponentSize()
            .clip(MaterialTheme.shapes.medium)
            .clickable(onClick = onClick)
            .testTag("candidate_card_${candidate.id}"),
        shape = MaterialTheme.shapes.medium,
        color = baseSurfaceColor,
        border = BorderStroke(
            if (isRanked && !isDimmed) 1.75.dp else BotoDimens.BorderThin,
            borderColor
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Min)
                .background(
                    Brush.horizontalGradient(
                        colors = listOf(tintStartColor, baseSurfaceColor)
                    )
                )
        ) {
            // Left vertical rank accent bar for instant scanability
            Box(
                modifier = Modifier
                    .width(if (isRanked && !isDimmed) 5.dp else 0.dp)
                    .fillMaxHeight()
                    .background(railColor)
            )

            Row(
                modifier = Modifier
                    .weight(1f)
                    .padding(horizontal = 14.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                RankMedallionBadge(
                    rankNumber = if (isDimmed) null else rankNumber,
                    nextRankHint = nextRankHint,
                    isDimmed = isDimmed
                )

                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = candidate.fullName,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = if (isRanked && !isDimmed) FontWeight.Bold else FontWeight.SemiBold,
                            color = if (isDimmed) {
                                MaterialTheme.colorScheme.onSurface.copy(alpha = 0.5f)
                            } else {
                                MaterialTheme.colorScheme.onSurface
                            },
                            modifier = Modifier.weight(1f)
                        )
                        if (rankNumber != null && !isDimmed) {
                            RankChoiceChip(rank = rankNumber)
                        }
                    }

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

                    AnimatedVisibility(visible = rankNumber != null && !isDimmed) {
                        if (rankNumber != null) {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                RankPreferenceBar(
                                    rank = rankNumber,
                                    totalCandidates = totalCandidates,
                                    modifier = Modifier.padding(top = 2.dp)
                                )
                                if (rankedCount > 1) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.End,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        IconButton(
                                            onClick = onMoveUp,
                                            enabled = rankNumber > 1,
                                            modifier = Modifier
                                                .minimumInteractiveComponentSize()
                                                .testTag("move_up_${candidate.id}")
                                        ) {
                                            Icon(
                                                imageVector = Icons.Outlined.KeyboardArrowUp,
                                                contentDescription = stringResource(
                                                    R.string.ballot_move_up_cd,
                                                    candidate.fullName
                                                ),
                                                tint = if (rankNumber > 1) {
                                                    activeTier?.accent ?: MaterialTheme.colorScheme.primary
                                                } else {
                                                    MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.35f)
                                                }
                                            )
                                        }
                                        IconButton(
                                            onClick = onMoveDown,
                                            enabled = rankNumber < rankedCount,
                                            modifier = Modifier
                                                .minimumInteractiveComponentSize()
                                                .testTag("move_down_${candidate.id}")
                                        ) {
                                            Icon(
                                                imageVector = Icons.Outlined.KeyboardArrowDown,
                                                contentDescription = stringResource(
                                                    R.string.ballot_move_down_cd,
                                                    candidate.fullName
                                                ),
                                                tint = if (rankNumber < rankedCount) {
                                                    activeTier?.accent ?: MaterialTheme.colorScheme.primary
                                                } else {
                                                    MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.35f)
                                                }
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
    }
}

private tailrec fun Context.findHostActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findHostActivity()
    else -> null
}

@Composable
private fun AbstainCard(
    isSelected: Boolean,
    onClick: () -> Unit
) {
    val borderColor by animateColorAsState(
        targetValue = if (isSelected) {
            MaterialTheme.colorScheme.tertiary
        } else {
            MaterialTheme.colorScheme.outline.copy(alpha = 0.75f)
        },
        animationSpec = spring(),
        label = "abstainBorder"
    )
    val containerColor by animateColorAsState(
        targetValue = if (isSelected) {
            MaterialTheme.colorScheme.tertiaryContainer.copy(alpha = 0.45f)
        } else {
            MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.3f)
        },
        animationSpec = spring(),
        label = "abstainContainer"
    )

    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .minimumInteractiveComponentSize()
            .clip(MaterialTheme.shapes.medium)
            .clickable(onClick = onClick)
            .testTag("abstain_toggle"),
        shape = MaterialTheme.shapes.medium,
        color = containerColor,
        border = BorderStroke(
            width = if (isSelected) BotoDimens.BorderSelected else BotoDimens.BorderThin,
            color = borderColor
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = BotoSpacing.Medium, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Surface(
                modifier = Modifier.size(BotoDimens.RankPillSize),
                shape = CircleShape,
                color = if (isSelected) {
                    MaterialTheme.colorScheme.tertiary.copy(alpha = 0.16f)
                } else {
                    MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f)
                }
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = if (isSelected) Icons.Outlined.CheckCircle else Icons.Outlined.DoNotDisturbAlt,
                        contentDescription = null,
                        tint = if (isSelected) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(BotoDimens.IconMedium)
                    )
                }
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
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
    electionIdBadge: String?,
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
            .padding(horizontal = BotoSpacing.Large, vertical = BotoSpacing.Small),
        verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (!electionIdBadge.isNullOrBlank()) {
                BotoStatusPill(text = electionIdBadge)
            }
            Text(
                text = stringResource(R.string.ballot_review_title),
                style = MaterialTheme.typography.headlineSmall,
                color = MaterialTheme.colorScheme.onSurface
            )
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f, fill = false)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.small,
                color = MaterialTheme.colorScheme.tertiaryContainer.copy(alpha = 0.45f),
                border = BorderStroke(
                    BotoDimens.BorderThin,
                    MaterialTheme.colorScheme.tertiary.copy(alpha = 0.3f)
                )
            ) {
                Text(
                    text = stringResource(R.string.ballot_review_warning),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onTertiaryContainer,
                    modifier = Modifier.padding(14.dp)
                )
            }

            positions.forEach { pos ->
                val draft = drafts[pos.id] ?: PositionBallotDraft()
                val candidatesById = pos.candidates.associateBy { it.id }

                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
                    border = BorderStroke(
                        BotoDimens.BorderThin,
                        MaterialTheme.colorScheme.outline.copy(alpha = 0.75f)
                    )
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(BotoSpacing.Medium),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = pos.title,
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        if (draft.isAbstain) {
                            Text(
                                text = stringResource(R.string.ballot_abstained_label),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.tertiary,
                                fontWeight = FontWeight.SemiBold
                            )
                        } else {
                            draft.rankedCandidateIds.forEachIndexed { idx, cid ->
                                val cand = candidatesById[cid]
                                if (cand != null) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        CompactReviewRankBadge(rank = idx + 1)
                                        Text(
                                            text = cand.fullName,
                                            style = MaterialTheme.typography.bodyMedium,
                                            fontWeight = if (idx == 0) FontWeight.SemiBold else FontWeight.Normal,
                                            color = MaterialTheme.colorScheme.onSurface,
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

        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.7f))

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
