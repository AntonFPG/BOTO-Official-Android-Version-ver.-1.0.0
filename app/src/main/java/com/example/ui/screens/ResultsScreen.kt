package com.example.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.LockClock
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.R
import com.example.model.CandidateResult
import com.example.model.OfficialResultsResponse
import com.example.model.PositionResults
import com.example.model.TeamStanding
import com.example.ui.VoterUiState
import com.example.ui.components.BotoErrorBanner
import com.example.ui.components.BotoFloatingHeader
import com.example.ui.components.BotoPrimaryButton
import com.example.ui.components.BotoScrollableCenteredStage
import com.example.ui.components.BotoSecondaryButton
import com.example.ui.components.BotoSectionCard
import com.example.ui.components.BotoStatusPill
import com.example.ui.components.BotoTonalIconButton
import com.example.ui.components.TeamBadge
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.BotoSpacing
import com.example.ui.theme.MonoFontFamily
import com.example.ui.theme.TABULAR_NUMERALS
import com.example.ui.util.TimeUtils
import com.example.ui.util.maskEmailForDisplay
import com.example.ui.util.parseSafeTeamColor
import java.util.Locale

@Composable
fun ResultsScreen(
    state: VoterUiState,
    onRefreshResults: () -> Unit,
    onTogglePositionBreakdown: (String) -> Unit,
    onSignOut: () -> Unit,
    onShowLogoutDialog: (Boolean) -> Unit,
    onShowEndResultsConfirmation: (Boolean) -> Unit,
    onEndResultsEarly: () -> Unit
) {
    val results = state.officialResults
    val isUnlocked = results?.unlocked == true
    val electionTitle = results?.election?.title
        ?: results?.electionTitle
        ?: state.election?.title.orEmpty()
    val remainingWindowText = state.resultsCloseCountdownText
        .ifBlank { state.countdownText }
        .ifBlank { stringResource(R.string.results_closes_soon) }

    if (state.showLogoutDialog) {
        ResultsSessionDialog(
            remainingWindowText = remainingWindowText,
            isBusy = state.isEndingResults,
            onDismiss = { onShowLogoutDialog(false) },
            onLogOut = {
                onShowLogoutDialog(false)
                onSignOut()
            },
            onRequestEndResults = { onShowEndResultsConfirmation(true) }
        )
    }

    if (state.showEndResultsConfirmation) {
        EndResultsConfirmDialog(
            isEnding = state.isEndingResults,
            onDismiss = { onShowEndResultsConfirmation(false) },
            onConfirmEnd = onEndResultsEarly
        )
    }

    var floatingHeaderHeightPx by remember { mutableIntStateOf(0) }
    val density = LocalDensity.current
    val floatingHeaderOffsetDp = with(density) { floatingHeaderHeightPx.toDp() }
        .coerceAtLeast(BotoDimens.FloatingHeaderFallbackOffset)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .navigationBarsPadding()
        ) {
            when {
                state.isLoadingResults && results == null -> {
                    CircularProgressIndicator(
                        strokeWidth = BotoDimens.BorderSelected,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.align(Alignment.Center)
                    )
                }

                !isUnlocked -> {
                    LockedReceiptView(
                        state = state,
                        onRefreshResults = onRefreshResults,
                        topOverlayPadding = floatingHeaderOffsetDp,
                        modifier = Modifier.fillMaxSize()
                    )
                }

                else -> {
                    UnlockedResultsView(
                        results = results,
                        expandedPositions = state.expandedBreakdownPositions,
                        onToggleBreakdown = onTogglePositionBreakdown,
                        topOverlayPadding = floatingHeaderOffsetDp,
                        modifier = Modifier
                            .fillMaxSize()
                            .widthIn(max = BotoDimens.MaxContentWidth)
                            .align(Alignment.TopCenter)
                    )
                }
            }
        }

        // Unified Floating Pill Header
        BotoFloatingHeader(
            title = electionTitle,
            statusLabel = if (isUnlocked) {
                stringResource(R.string.results_unlocked_title)
            } else {
                stringResource(R.string.results_locked_title)
            },
            statusDotColor = if (isUnlocked) {
                MaterialTheme.colorScheme.secondary
            } else {
                MaterialTheme.colorScheme.tertiary
            },
            statusTextColor = if (isUnlocked) {
                MaterialTheme.colorScheme.secondary
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            secondaryMeta = maskEmailForDisplay(state.signedInEmail),
            headerTestTag = "results_floating_header",
            trailingContent = {
                BotoTonalIconButton(
                    icon = Icons.AutoMirrored.Outlined.Logout,
                    contentDescription = stringResource(R.string.results_logout),
                    onClick = { onShowLogoutDialog(true) },
                    modifier = Modifier.testTag("switch_voter_button")
                )
            },
            modifier = Modifier
                .align(Alignment.TopCenter)
                .fillMaxWidth()
                .widthIn(max = BotoDimens.MaxContentWidth)
                .onSizeChanged { floatingHeaderHeightPx = it.height }
        )
    }
}

@Composable
private fun ResultsSessionDialog(
    remainingWindowText: String,
    isBusy: Boolean,
    onDismiss: () -> Unit,
    onLogOut: () -> Unit,
    onRequestEndResults: () -> Unit
) {
    Dialog(
        onDismissRequest = { if (!isBusy) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = BotoSpacing.Large)
                .widthIn(max = 400.dp)
                .testTag("results_logout_dialog"),
            shape = RoundedCornerShape(24.dp),
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 4.dp,
            border = BorderStroke(
                BotoDimens.BorderThin,
                MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f)
            )
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(BotoSpacing.Large),
                verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
            ) {
                BotoStatusPill(
                    text = stringResource(R.string.results_closes_in_badge, remainingWindowText),
                    leadingIcon = Icons.Outlined.Schedule
                )

                Column(verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)) {
                    Text(
                        text = stringResource(R.string.results_logout_dialog_title),
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = stringResource(R.string.results_logout_dialog_body, remainingWindowText),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                ) {
                    BotoPrimaryButton(
                        text = stringResource(R.string.results_logout),
                        onClick = onLogOut,
                        enabled = !isBusy,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("dialog_logout_button")
                    )

                    OutlinedButton(
                        onClick = onRequestEndResults,
                        enabled = !isBusy,
                        shape = MaterialTheme.shapes.medium,
                        border = BorderStroke(
                            BotoDimens.BorderThin,
                            MaterialTheme.colorScheme.error.copy(alpha = 0.45f)
                        ),
                        colors = ButtonDefaults.outlinedButtonColors(
                            contentColor = MaterialTheme.colorScheme.error
                        ),
                        contentPadding = PaddingValues(
                            horizontal = BotoSpacing.Medium,
                            vertical = BotoDimens.ButtonVerticalPadding
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .defaultMinSize(minHeight = BotoDimens.ButtonMinHeight)
                            .testTag("dialog_end_results_button")
                    ) {
                        Text(
                            text = stringResource(R.string.results_end_early_button),
                            style = MaterialTheme.typography.labelLarge,
                            textAlign = TextAlign.Center
                        )
                    }

                    TextButton(
                        onClick = onDismiss,
                        enabled = !isBusy,
                        colors = ButtonDefaults.textButtonColors(
                            contentColor = MaterialTheme.colorScheme.onSurfaceVariant
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .defaultMinSize(minHeight = BotoDimens.TouchTargetMin)
                            .testTag("dialog_cancel_button")
                    ) {
                        Text(
                            text = stringResource(R.string.results_cancel_button),
                            style = MaterialTheme.typography.labelLarge
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EndResultsConfirmDialog(
    isEnding: Boolean,
    onDismiss: () -> Unit,
    onConfirmEnd: () -> Unit
) {
    Dialog(
        onDismissRequest = { if (!isEnding) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = BotoSpacing.Large)
                .widthIn(max = 400.dp)
                .testTag("results_end_confirm_dialog"),
            shape = RoundedCornerShape(24.dp),
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 4.dp,
            border = BorderStroke(
                BotoDimens.BorderThin,
                MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f)
            )
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(BotoSpacing.Large),
                verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
            ) {
                BotoStatusPill(
                    text = stringResource(R.string.results_end_confirm_badge),
                    leadingIcon = Icons.Outlined.WarningAmber,
                    containerColor = MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.75f),
                    contentColor = MaterialTheme.colorScheme.onErrorContainer,
                    useMonospace = false
                )

                Column(verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)) {
                    Text(
                        text = stringResource(R.string.results_end_confirm_title),
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = stringResource(R.string.results_end_confirm_body),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                ) {
                    Button(
                        onClick = onConfirmEnd,
                        enabled = !isEnding,
                        shape = MaterialTheme.shapes.medium,
                        elevation = ButtonDefaults.buttonElevation(
                            defaultElevation = 0.dp,
                            pressedElevation = 0.dp
                        ),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = MaterialTheme.colorScheme.error,
                            contentColor = MaterialTheme.colorScheme.onError
                        ),
                        contentPadding = PaddingValues(
                            horizontal = BotoSpacing.Medium,
                            vertical = BotoDimens.ButtonVerticalPadding
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .defaultMinSize(minHeight = BotoDimens.ButtonMinHeight)
                            .testTag("dialog_confirm_end_results_button")
                    ) {
                        if (isEnding) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(BotoDimens.IconMedium),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.onError
                            )
                            Spacer(modifier = Modifier.width(BotoSpacing.Small))
                            Text(
                                text = stringResource(R.string.results_ending_progress),
                                style = MaterialTheme.typography.labelLarge
                            )
                        } else {
                            Text(
                                text = stringResource(R.string.results_end_confirm_button),
                                style = MaterialTheme.typography.labelLarge,
                                textAlign = TextAlign.Center
                            )
                        }
                    }

                    BotoSecondaryButton(
                        text = stringResource(R.string.results_back_button),
                        onClick = onDismiss,
                        enabled = !isEnding,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("dialog_back_button")
                    )
                }
            }
        }
    }
}

@Composable
private fun LockedReceiptView(
    state: VoterUiState,
    onRefreshResults: () -> Unit,
    topOverlayPadding: Dp,
    modifier: Modifier = Modifier
) {
    val voter = state.voterStatus
    val hasVoted = voter?.status == "voted"
    val electionId = state.officialResults?.election?.id ?: state.election?.id

    BotoScrollableCenteredStage(
        modifier = modifier.padding(top = topOverlayPadding),
        maxCardWidth = BotoDimens.MaxFormWidth,
        horizontalPadding = BotoSpacing.Medium,
        verticalPadding = BotoSpacing.Large,
        applySystemInsets = false,
        showAtmosphere = true
    ) {
        BotoSectionCard {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
            ) {
                Surface(
                    shape = CircleShape,
                    color = if (hasVoted) {
                        MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.75f)
                    } else {
                        MaterialTheme.colorScheme.surfaceVariant
                    },
                    border = BorderStroke(
                        BotoDimens.BorderThin,
                        if (hasVoted) {
                            MaterialTheme.colorScheme.secondary.copy(alpha = 0.35f)
                        } else {
                            MaterialTheme.colorScheme.outlineVariant
                        }
                    ),
                    modifier = Modifier.size(BotoDimens.AvatarBadgeSize)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = if (hasVoted) Icons.Outlined.CheckCircle else Icons.Outlined.LockClock,
                            contentDescription = null,
                            tint = if (hasVoted) {
                                MaterialTheme.colorScheme.secondary
                            } else {
                                MaterialTheme.colorScheme.onSurface
                            },
                            modifier = Modifier.size(BotoDimens.IconLarge)
                        )
                    }
                }

                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = if (hasVoted) {
                            stringResource(R.string.results_locked_title)
                        } else {
                            stringResource(R.string.results_window_closed_title)
                        },
                        style = MaterialTheme.typography.headlineSmall,
                        color = MaterialTheme.colorScheme.onSurface,
                        textAlign = TextAlign.Center
                    )
                    Text(
                        text = stringResource(R.string.results_locked_subtitle),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center
                    )
                }

                if (hasVoted && voter != null && !voter.receiptCode.isNullOrBlank()) {
                    val clipboardManager = LocalClipboardManager.current
                    var receiptCopied by remember(voter.receiptCode) { mutableStateOf(false) }
                    LaunchedEffect(receiptCopied) {
                        if (receiptCopied) {
                            kotlinx.coroutines.delay(2200L)
                            receiptCopied = false
                        }
                    }

                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = MaterialTheme.shapes.medium,
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
                        border = BorderStroke(
                            BotoDimens.BorderThin,
                            MaterialTheme.colorScheme.outline.copy(alpha = 0.75f)
                        )
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            ReceiptMetaRow(
                                label = stringResource(R.string.results_receipt_label),
                                value = voter.receiptCode.orEmpty(),
                                emphasizeValue = true
                            )
                            if (!voter.votedAt.isNullOrBlank()) {
                                HorizontalDivider(
                                    color = MaterialTheme.colorScheme.outline.copy(alpha = 0.55f)
                                )
                                ReceiptMetaRow(
                                    label = stringResource(R.string.results_cast_at_label),
                                    value = TimeUtils.formatFriendlyTimestamp(voter.votedAt)
                                )
                            }
                            if (!electionId.isNullOrBlank()) {
                                HorizontalDivider(
                                    color = MaterialTheme.colorScheme.outline.copy(alpha = 0.55f)
                                )
                                ReceiptMetaRow(
                                    label = stringResource(R.string.results_election_id_label),
                                    value = electionId
                                )
                            }
                            HorizontalDivider(
                                color = MaterialTheme.colorScheme.outline.copy(alpha = 0.55f)
                            )
                            TextButton(
                                onClick = {
                                    clipboardManager.setText(AnnotatedString(voter.receiptCode.orEmpty()))
                                    receiptCopied = true
                                },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .defaultMinSize(minHeight = BotoDimens.TouchTargetMin)
                                    .testTag("copy_receipt_button")
                            ) {
                                Icon(
                                    imageVector = if (receiptCopied) {
                                        Icons.Outlined.CheckCircle
                                    } else {
                                        Icons.Outlined.ContentCopy
                                    },
                                    contentDescription = null,
                                    modifier = Modifier.size(BotoDimens.IconSmall)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = stringResource(
                                        if (receiptCopied) {
                                            R.string.results_receipt_copied
                                        } else {
                                            R.string.results_copy_receipt
                                        }
                                    ),
                                    style = MaterialTheme.typography.labelMedium
                                )
                            }
                        }
                    }
                }

                if (state.countdownText.isNotBlank()) {
                    Surface(
                        shape = MaterialTheme.shapes.medium,
                        color = MaterialTheme.colorScheme.tertiaryContainer.copy(alpha = 0.45f),
                        border = BorderStroke(
                            BotoDimens.BorderThin,
                            MaterialTheme.colorScheme.tertiary.copy(alpha = 0.32f)
                        ),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(vertical = 14.dp, horizontal = BotoSpacing.Medium),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text(
                                text = stringResource(R.string.results_unlocks_in),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onTertiaryContainer,
                                textAlign = TextAlign.Center
                            )
                            Text(
                                text = state.countdownText,
                                style = MaterialTheme.typography.headlineMedium.copy(
                                    fontFamily = MonoFontFamily,
                                    fontFeatureSettings = TABULAR_NUMERALS
                                ),
                                color = MaterialTheme.colorScheme.onTertiaryContainer,
                                textAlign = TextAlign.Center
                            )
                        }
                    }
                }

                if (!state.resultsError.isNullOrBlank()) {
                    BotoErrorBanner(message = state.resultsError)
                }

                BotoPrimaryButton(
                    text = stringResource(R.string.results_refresh),
                    onClick = onRefreshResults,
                    enabled = !state.isLoadingResults,
                    isLoading = state.isLoadingResults,
                    loadingText = stringResource(R.string.results_refresh),
                    trailingIcon = Icons.Outlined.Refresh,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("refresh_results_button")
                )
            }
        }
    }
}

@Composable
private fun ReceiptMetaRow(
    label: String,
    value: String,
    emphasizeValue: Boolean = false
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f)
        )
        Text(
            text = value,
            style = if (emphasizeValue) {
                MaterialTheme.typography.labelLarge.copy(
                    fontFamily = MonoFontFamily,
                    fontFeatureSettings = TABULAR_NUMERALS
                )
            } else {
                MaterialTheme.typography.labelSmall.copy(
                    fontFamily = MonoFontFamily,
                    fontFeatureSettings = TABULAR_NUMERALS
                )
            },
            color = if (emphasizeValue) {
                MaterialTheme.colorScheme.secondary
            } else {
                MaterialTheme.colorScheme.onSurface
            },
            fontWeight = if (emphasizeValue) FontWeight.Bold else FontWeight.Medium,
            textAlign = TextAlign.End,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun UnlockedResultsView(
    results: OfficialResultsResponse,
    expandedPositions: Set<String>,
    onToggleBreakdown: (String) -> Unit,
    topOverlayPadding: Dp,
    modifier: Modifier = Modifier
) {
    val overview = results.overview
    val fontScale = LocalDensity.current.fontScale

    LazyColumn(
        modifier = modifier,
        contentPadding = PaddingValues(
            start = BotoSpacing.Medium,
            end = BotoSpacing.Medium,
            top = topOverlayPadding + BotoSpacing.Small,
            bottom = BotoSpacing.Large
        ),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Overview Summary Strip
        if (overview != null) {
            item {
                BotoSectionCard(contentPadding = PaddingValues(BotoSpacing.Medium)) {
                    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
                        val totalAbstentions = results.positions.sumOf { it.abstentions }
                        val stackOverview = maxWidth < 340.dp || fontScale >= 1.35f

                        if (stackOverview) {
                            FlowRow(
                                modifier = Modifier.fillMaxWidth(),
                                maxItemsInEachRow = 2,
                                horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Medium),
                                verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
                            ) {
                                OverviewMetric(
                                    label = stringResource(R.string.results_overview_turnout),
                                    value = "${overview.turnoutPercent}%",
                                    modifier = Modifier.weight(1f)
                                )
                                OverviewMetric(
                                    label = stringResource(R.string.results_overview_ballots),
                                    value = "${overview.ballotsCast}/${overview.totalEligibleKeys}",
                                    modifier = Modifier.weight(1f)
                                )
                                OverviewMetric(
                                    label = stringResource(R.string.results_overview_abstentions),
                                    value = totalAbstentions.toString(),
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        } else {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                OverviewMetric(
                                    label = stringResource(R.string.results_overview_turnout),
                                    value = "${overview.turnoutPercent}%",
                                    modifier = Modifier.weight(1f)
                                )
                                OverviewMetric(
                                    label = stringResource(R.string.results_overview_ballots),
                                    value = "${overview.ballotsCast}/${overview.totalEligibleKeys}",
                                    modifier = Modifier.weight(1f)
                                )
                                OverviewMetric(
                                    label = stringResource(R.string.results_overview_abstentions),
                                    value = totalAbstentions.toString(),
                                    modifier = Modifier.weight(1f)
                                )
                            }
                        }
                    }
                }
            }
        }

        // Team Standings Card
        if (results.teamStandings.isNotEmpty()) {
            item {
                BotoSectionCard(contentPadding = PaddingValues(BotoSpacing.Medium)) {
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = stringResource(R.string.results_team_standings),
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small),
                            verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                        ) {
                            results.teamStandings.forEach { team ->
                                TeamStandingChip(team = team)
                            }
                        }
                    }
                }
            }
        }

        // Position Official Rankings
        items(results.positions, key = { it.positionId }) { position ->
            PositionResultsCard(
                position = position,
                isExpanded = expandedPositions.contains(position.positionId),
                onToggleExpand = { onToggleBreakdown(position.positionId) }
            )
        }
    }
}

@Composable
private fun OverviewMetric(
    label: String,
    value: String,
    modifier: Modifier = Modifier
) {
    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp)
    ) {
        Text(
            text = value,
            style = MaterialTheme.typography.titleLarge.copy(
                fontFamily = MonoFontFamily,
                fontFeatureSettings = TABULAR_NUMERALS
            ),
            color = MaterialTheme.colorScheme.onSurface,
            textAlign = TextAlign.Center
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center
        )
    }
}

@Composable
private fun TeamStandingChip(team: TeamStanding) {
    val accent = parseSafeTeamColor(team.colorHex, MaterialTheme.colorScheme.primary)
    Surface(
        shape = CircleShape,
        color = accent.copy(alpha = 0.10f),
        border = BorderStroke(BotoDimens.BorderThin, accent.copy(alpha = 0.28f))
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(6.dp)
                    .clip(CircleShape)
                    .background(accent)
            )
            Text(
                text = "${team.shortCode} · ${team.seatsWon} won",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface
            )
            Text(
                text = String.format(Locale.US, "%.3f", team.avgBotoScore),
                style = MaterialTheme.typography.labelSmall.copy(
                    fontFamily = MonoFontFamily,
                    fontFeatureSettings = TABULAR_NUMERALS
                ),
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun PositionResultsCard(
    position: PositionResults,
    isExpanded: Boolean,
    onToggleExpand: () -> Unit
) {
    BotoSectionCard(contentPadding = PaddingValues(BotoSpacing.Medium)) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = position.title,
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = "${position.validBallots} valid ballots · ${position.abstentions} abstentions",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            position.candidates.forEach { candidate ->
                val isWinner = candidate.botoRank <= position.maxWinners
                CandidateResultRow(candidate = candidate, isWinner = isWinner)
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.65f))

            TextButton(
                onClick = onToggleExpand,
                colors = ButtonDefaults.textButtonColors(
                    contentColor = MaterialTheme.colorScheme.onSurfaceVariant
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .defaultMinSize(minHeight = BotoDimens.TouchTargetMin)
                    .testTag("toggle_breakdown_${position.positionId}")
            ) {
                Text(
                    text = if (isExpanded) {
                        stringResource(R.string.results_hide_breakdown)
                    } else {
                        stringResource(R.string.results_show_breakdown)
                    },
                    style = MaterialTheme.typography.labelMedium
                )
                Spacer(modifier = Modifier.width(6.dp))
                Icon(
                    imageVector = if (isExpanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
                    contentDescription = null,
                    modifier = Modifier.size(BotoDimens.IconMedium)
                )
            }

            AnimatedVisibility(visible = isExpanded) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    position.candidates.forEach { cand ->
                        CandidateBreakdownCard(candidate = cand)
                    }
                    ComparativeSummaryStrip(
                        candidates = position.candidates,
                        hasBallots = position.validBallots > 0
                    )
                }
            }
        }
    }
}

@Composable
private fun CandidateResultRow(
    candidate: CandidateResult,
    isWinner: Boolean
) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = if (isWinner) {
            MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.35f)
        } else {
            MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.4f)
        },
        border = BorderStroke(
            width = if (isWinner) BotoDimens.BorderSelected else BotoDimens.BorderThin,
            color = if (isWinner) {
                MaterialTheme.colorScheme.secondary.copy(alpha = 0.6f)
            } else {
                MaterialTheme.colorScheme.outline.copy(alpha = 0.7f)
            }
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Surface(
                modifier = Modifier.size(BotoDimens.ResultRankPillSize),
                shape = CircleShape,
                color = if (isWinner) {
                    MaterialTheme.colorScheme.secondary
                } else {
                    MaterialTheme.colorScheme.surface
                },
                border = if (isWinner) {
                    null
                } else {
                    BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outlineVariant)
                }
            ) {
                Box(contentAlignment = Alignment.Center) {
                    if (isWinner) {
                        Icon(
                            imageVector = Icons.Outlined.EmojiEvents,
                            contentDescription = stringResource(R.string.results_winner_badge),
                            tint = MaterialTheme.colorScheme.onSecondary,
                            modifier = Modifier.size(BotoDimens.IconMedium)
                        )
                    } else {
                        Text(
                            text = "#${candidate.botoRank}",
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontFamily = MonoFontFamily,
                                fontFeatureSettings = TABULAR_NUMERALS
                            ),
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = candidate.fullName,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.weight(1f, fill = false)
                    )
                    if (isWinner) {
                        Text(
                            text = "#${candidate.botoRank}",
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontFamily = MonoFontFamily,
                                fontFeatureSettings = TABULAR_NUMERALS
                            ),
                            color = MaterialTheme.colorScheme.secondary
                        )
                    }
                    if (candidate.isTied) {
                        Surface(
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.tertiaryContainer.copy(alpha = 0.75f),
                            border = BorderStroke(
                                BotoDimens.BorderThin,
                                MaterialTheme.colorScheme.tertiary.copy(alpha = 0.45f)
                            )
                        ) {
                            Text(
                                text = stringResource(R.string.results_tied_badge),
                                style = MaterialTheme.typography.labelSmall.copy(
                                    fontFamily = MonoFontFamily
                                ),
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onTertiaryContainer,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                            )
                        }
                    }
                }
                TeamBadge(team = candidate.team)
            }

            Column(horizontalAlignment = Alignment.End) {
                Text(
                    text = String.format(Locale.US, "%.4f", candidate.botoScore),
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontFamily = MonoFontFamily,
                        fontFeatureSettings = TABULAR_NUMERALS
                    ),
                    color = if (isWinner) {
                        MaterialTheme.colorScheme.secondary
                    } else {
                        MaterialTheme.colorScheme.onSurface
                    }
                )
                Text(
                    text = stringResource(R.string.results_boto_score_label),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun CandidateBreakdownCard(candidate: CandidateResult) {
    Surface(
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f),
        border = BorderStroke(
            BotoDimens.BorderThin,
            MaterialTheme.colorScheme.outline.copy(alpha = 0.55f)
        )
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(
                text = "${candidate.fullName} — Indicator Breakdown",
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface
            )
            IndicatorBar("MSS (Majority Support)", candidate.rawIndicators.mss)
            IndicatorBar("CS (Top-3 Consensus)", candidate.rawIndicators.cs)
            IndicatorBar("PSS (Preference Strength)", candidate.rawIndicators.pss)
            IndicatorBar("WCS (Competitiveness)", candidate.rawIndicators.wcs)
            IndicatorBar("WRI (Representation)", candidate.rawIndicators.wri)
        }
    }
}

@Composable
private fun IndicatorBar(label: String, value: Double) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f)
            )
            Text(
                text = String.format(Locale.US, "%.4f", value),
                style = MaterialTheme.typography.labelSmall.copy(
                    fontFamily = MonoFontFamily,
                    fontFeatureSettings = TABULAR_NUMERALS
                ),
                color = MaterialTheme.colorScheme.onSurface
            )
        }
        LinearProgressIndicator(
            progress = { value.toFloat().coerceIn(0f, 1f) },
            modifier = Modifier
                .fillMaxWidth()
                .height(BotoDimens.IndicatorBarHeight)
                .clip(CircleShape),
            color = MaterialTheme.colorScheme.primary,
            trackColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f),
            strokeCap = StrokeCap.Round
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ComparativeSummaryStrip(
    candidates: List<CandidateResult>,
    hasBallots: Boolean
) {
    if (candidates.isEmpty()) return
    val pluralityWinner = candidates.maxByOrNull { it.comparative.pluralityVotes }?.fullName ?: "—"
    val bordaWinner = candidates.maxByOrNull { it.comparative.bordaScore }?.fullName ?: "—"
    val approvalWinner = candidates.maxByOrNull { it.comparative.approvalVotes }?.fullName ?: "—"
    val copelandWinner = candidates.maxByOrNull { it.comparative.copelandScore }?.fullName ?: "—"
    val irvWinner = candidates.firstOrNull { it.comparative.isIrvWinner }?.fullName ?: "—"

    val pluralityRanks = remember(candidates, hasBallots) {
        if (!hasBallots) emptyMap()
        else computeCompetitionRanks(candidates) { it.comparative.pluralityVotes.toDouble() }
    }
    val bordaRanks = remember(candidates, hasBallots) {
        if (!hasBallots) emptyMap()
        else computeCompetitionRanks(candidates) { it.comparative.bordaScore }
    }
    val approvalRanks = remember(candidates, hasBallots) {
        if (!hasBallots) emptyMap()
        else computeCompetitionRanks(candidates) { it.comparative.approvalVotes.toDouble() }
    }
    val copelandRanks = remember(candidates, hasBallots) {
        if (!hasBallots) emptyMap()
        else computeCompetitionRanks(candidates) { it.comparative.copelandScore }
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            text = stringResource(R.string.results_comparative_methods),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurface
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            MethodPill("Plurality", pluralityWinner)
            MethodPill("Borda", bordaWinner)
            MethodPill("Approval", approvalWinner)
            MethodPill("Copeland", copelandWinner)
            MethodPill("IRV", irvWinner)
        }

        Surface(
            shape = MaterialTheme.shapes.small,
            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f),
            border = BorderStroke(
                BotoDimens.BorderThin,
                MaterialTheme.colorScheme.outline.copy(alpha = 0.55f)
            )
        ) {
            val scrollState = rememberScrollState()
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(scrollState)
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    ComparativeHeaderCell(
                        text = stringResource(R.string.results_comparative_candidate_col),
                        width = 112.dp,
                        align = TextAlign.Start
                    )
                    ComparativeHeaderCell(text = "Plurality", width = 80.dp)
                    ComparativeHeaderCell(text = "Borda", width = 80.dp)
                    ComparativeHeaderCell(text = "Approval", width = 80.dp)
                    ComparativeHeaderCell(text = "Copeland", width = 80.dp)
                    ComparativeHeaderCell(text = "IRV", width = 92.dp)
                }

                HorizontalDivider(
                    thickness = BotoDimens.BorderThin,
                    color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)
                )

                candidates.forEachIndexed { idx, candidate ->
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(vertical = 2.dp)
                    ) {
                        Text(
                            text = candidate.fullName,
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Medium,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.width(112.dp)
                        )
                        ComparativeValueCell(
                            rank = pluralityRanks[candidate.candidateId],
                            formattedValue = candidate.comparative.pluralityVotes.toString(),
                            hasBallots = hasBallots,
                            width = 80.dp
                        )
                        ComparativeValueCell(
                            rank = bordaRanks[candidate.candidateId],
                            formattedValue = formatCompactNumber(candidate.comparative.bordaScore),
                            hasBallots = hasBallots,
                            width = 80.dp
                        )
                        ComparativeValueCell(
                            rank = approvalRanks[candidate.candidateId],
                            formattedValue = candidate.comparative.approvalVotes.toString(),
                            hasBallots = hasBallots,
                            width = 80.dp
                        )
                        ComparativeValueCell(
                            rank = copelandRanks[candidate.candidateId],
                            formattedValue = formatCompactNumber(candidate.comparative.copelandScore),
                            hasBallots = hasBallots,
                            width = 80.dp
                        )
                        Text(
                            text = if (candidate.comparative.isIrvWinner) {
                                stringResource(R.string.results_comparative_irv_winner)
                            } else {
                                "—"
                            },
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontFamily = MonoFontFamily,
                                fontFeatureSettings = TABULAR_NUMERALS
                            ),
                            fontWeight = if (candidate.comparative.isIrvWinner) {
                                FontWeight.Bold
                            } else {
                                FontWeight.Normal
                            },
                            color = if (candidate.comparative.isIrvWinner) {
                                MaterialTheme.colorScheme.secondary
                            } else {
                                MaterialTheme.colorScheme.onSurfaceVariant
                            },
                            textAlign = TextAlign.End,
                            maxLines = 1,
                            modifier = Modifier.width(92.dp)
                        )
                    }
                    if (idx < candidates.lastIndex) {
                        HorizontalDivider(
                            thickness = BotoDimens.BorderThin,
                            color = MaterialTheme.colorScheme.outline.copy(alpha = 0.25f)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ComparativeHeaderCell(
    text: String,
    width: Dp,
    align: TextAlign = TextAlign.End
) {
    Text(
        text = text.uppercase(Locale.US),
        style = MaterialTheme.typography.labelSmall.copy(
            fontFamily = MonoFontFamily
        ),
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = align,
        maxLines = 1,
        modifier = Modifier.width(width)
    )
}

@Composable
private fun ComparativeValueCell(
    rank: Int?,
    formattedValue: String,
    hasBallots: Boolean,
    width: Dp
) {
    val label = if (hasBallots && rank != null) {
        "${formatOrdinalRank(rank)} ($formattedValue)"
    } else {
        formattedValue
    }
    Text(
        text = label,
        style = MaterialTheme.typography.labelSmall.copy(
            fontFamily = MonoFontFamily,
            fontFeatureSettings = TABULAR_NUMERALS
        ),
        fontWeight = if (hasBallots && rank == 1) FontWeight.Bold else FontWeight.Medium,
        color = if (hasBallots && rank == 1) {
            MaterialTheme.colorScheme.secondary
        } else {
            MaterialTheme.colorScheme.onSurface
        },
        textAlign = TextAlign.End,
        maxLines = 1,
        modifier = Modifier.width(width)
    )
}

private fun computeCompetitionRanks(
    candidates: List<CandidateResult>,
    scoreSelector: (CandidateResult) -> Double
): Map<String, Int> {
    return candidates.associate { candidate ->
        val score = scoreSelector(candidate)
        val strictlyHigher = candidates.count { scoreSelector(it) > score + 1e-9 }
        candidate.candidateId to (1 + strictlyHigher)
    }
}

private fun formatOrdinalRank(rank: Int): String {
    val mod100 = rank % 100
    if (mod100 in 11..13) return "${rank}th"
    return when (rank % 10) {
        1 -> "${rank}st"
        2 -> "${rank}nd"
        3 -> "${rank}rd"
        else -> "${rank}th"
    }
}

private fun formatCompactNumber(value: Double): String {
    return if (value % 1.0 == 0.0) {
        value.toInt().toString()
    } else {
        String.format(Locale.US, "%.1f", value)
    }
}

@Composable
private fun MethodPill(method: String, winner: String) {
    BotoStatusPill(
        text = "$method: $winner",
        useMonospace = false
    )
}
