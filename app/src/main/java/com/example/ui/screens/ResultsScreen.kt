package com.example.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.CheckCircle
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
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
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
import com.example.ui.components.BotoPrimaryButton
import com.example.ui.components.BotoScrollableCenteredStage
import com.example.ui.components.BotoSecondaryButton
import com.example.ui.components.TeamBadge
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.BotoSpacing
import com.example.ui.theme.MonoFontFamily
import com.example.ui.util.TimeUtils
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
        .coerceAtLeast(88.dp)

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
                    CircularProgressIndicator(modifier = Modifier.align(Alignment.Center))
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

        FloatingResultsHeader(
            electionTitle = electionTitle,
            voterEmail = state.signedInEmail,
            isUnlocked = isUnlocked,
            onLogoutClick = { onShowLogoutDialog(true) },
            modifier = Modifier
                .align(Alignment.TopCenter)
                .fillMaxWidth()
                .widthIn(max = BotoDimens.MaxContentWidth)
                .onSizeChanged { floatingHeaderHeightPx = it.height }
        )
    }
}

@Composable
private fun FloatingResultsHeader(
    electionTitle: String,
    voterEmail: String?,
    isUnlocked: Boolean,
    onLogoutClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Box(
        modifier = modifier
            .statusBarsPadding()
            .padding(horizontal = BotoSpacing.Medium, vertical = BotoSpacing.Small)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .testTag("results_floating_header"),
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surface.copy(alpha = 0.96f),
            tonalElevation = 3.dp,
            shadowElevation = 6.dp,
            border = BorderStroke(
                BotoDimens.BorderThin,
                MaterialTheme.colorScheme.outline.copy(alpha = 0.65f)
            )
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(
                        start = BotoSpacing.Medium,
                        end = BotoSpacing.Small,
                        top = 10.dp,
                        bottom = 10.dp
                    ),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(3.dp)
                ) {
                    Text(
                        text = electionTitle.ifBlank { stringResource(R.string.app_name) },
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(6.dp)
                                .clip(CircleShape)
                                .background(
                                    if (isUnlocked) {
                                        MaterialTheme.colorScheme.secondary
                                    } else {
                                        MaterialTheme.colorScheme.tertiary
                                    }
                                )
                        )
                        Text(
                            text = if (isUnlocked) {
                                stringResource(R.string.results_unlocked_title)
                            } else {
                                stringResource(R.string.results_locked_title)
                            },
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Medium,
                            color = if (isUnlocked) {
                                MaterialTheme.colorScheme.secondary
                            } else {
                                MaterialTheme.colorScheme.onSurfaceVariant
                            },
                            maxLines = 1
                        )
                        if (!voterEmail.isNullOrBlank()) {
                            Text(
                                text = "·",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f)
                            )
                            Text(
                                text = voterEmail,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false)
                            )
                        }
                    }
                }

                Surface(
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)
                ) {
                    IconButton(
                        onClick = onLogoutClick,
                        modifier = Modifier
                            .minimumInteractiveComponentSize()
                            .testTag("switch_voter_button")
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.Logout,
                            contentDescription = stringResource(R.string.results_logout),
                            tint = MaterialTheme.colorScheme.onSurface,
                            modifier = Modifier.size(BotoDimens.IconMedium)
                        )
                    }
                }
            }
        }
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
            tonalElevation = 6.dp,
            border = BorderStroke(
                BotoDimens.BorderThin,
                MaterialTheme.colorScheme.outline.copy(alpha = 0.6f)
            )
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(BotoSpacing.Large),
                verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
            ) {
                Surface(
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.7f)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Schedule,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = stringResource(R.string.results_closes_in_badge, remainingWindowText),
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = MonoFontFamily),
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }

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
                            .defaultMinSize(minHeight = 48.dp)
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
            tonalElevation = 6.dp,
            border = BorderStroke(
                BotoDimens.BorderThin,
                MaterialTheme.colorScheme.outline.copy(alpha = 0.6f)
            )
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(BotoSpacing.Large),
                verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
            ) {
                Surface(
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.75f)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.WarningAmber,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.error,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = stringResource(R.string.results_end_confirm_badge),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Medium,
                            color = MaterialTheme.colorScheme.onErrorContainer
                        )
                    }
                }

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
                                strokeWidth = BotoDimens.BorderSelected,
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

    BotoScrollableCenteredStage(
        modifier = modifier.padding(top = topOverlayPadding),
        maxCardWidth = BotoDimens.MaxFormWidth,
        horizontalPadding = BotoSpacing.Medium,
        verticalPadding = BotoSpacing.Large,
        applySystemInsets = false
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.large,
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(BotoSpacing.Large),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
            ) {
                Surface(
                    shape = CircleShape,
                    color = if (hasVoted) {
                        MaterialTheme.colorScheme.secondaryContainer
                    } else {
                        MaterialTheme.colorScheme.primaryContainer
                    },
                    modifier = Modifier.size(BotoDimens.AvatarBadgeSize)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = if (hasVoted) Icons.Outlined.CheckCircle else Icons.Outlined.LockClock,
                            contentDescription = null,
                            tint = if (hasVoted) {
                                MaterialTheme.colorScheme.secondary
                            } else {
                                MaterialTheme.colorScheme.primary
                            },
                            modifier = Modifier.size(BotoDimens.IconLarge)
                        )
                    }
                }

                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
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
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = MaterialTheme.shapes.medium,
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
                        border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
                    ) {
                        Column(
                            modifier = Modifier.padding(BotoSpacing.Medium),
                            verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small),
                                verticalAlignment = Alignment.Top
                            ) {
                                Text(
                                    text = stringResource(R.string.results_receipt_label),
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.weight(1f)
                                )
                                Text(
                                    text = voter.receiptCode.orEmpty(),
                                    style = MaterialTheme.typography.labelLarge.copy(fontFamily = MonoFontFamily),
                                    color = MaterialTheme.colorScheme.secondary,
                                    fontWeight = FontWeight.Bold,
                                    textAlign = TextAlign.End
                                )
                            }
                            if (!voter.votedAt.isNullOrBlank()) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small),
                                    verticalAlignment = Alignment.Top
                                ) {
                                    Text(
                                        text = stringResource(R.string.results_cast_at_label),
                                        style = MaterialTheme.typography.labelMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Text(
                                        text = TimeUtils.formatFriendlyTimestamp(voter.votedAt),
                                        style = MaterialTheme.typography.bodySmall,
                                        textAlign = TextAlign.End
                                    )
                                }
                            }
                        }
                    }
                }

                if (state.countdownText.isNotBlank()) {
                    Surface(
                        shape = MaterialTheme.shapes.medium,
                        color = MaterialTheme.colorScheme.tertiaryContainer.copy(alpha = 0.55f),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(BotoSpacing.Medium),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
                        ) {
                            Text(
                                text = stringResource(R.string.results_unlocks_in),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onTertiaryContainer,
                                textAlign = TextAlign.Center
                            )
                            Text(
                                text = state.countdownText,
                                style = MaterialTheme.typography.headlineMedium.copy(fontFamily = MonoFontFamily),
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
        verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
    ) {
        // Overview Summary Strip
        if (overview != null) {
            item {
                Surface(
                    shape = MaterialTheme.shapes.large,
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
                ) {
                    BoxWithConstraints(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(BotoSpacing.Medium)
                    ) {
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
                                horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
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
                Surface(
                    shape = MaterialTheme.shapes.large,
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(BotoSpacing.Medium),
                        verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                    ) {
                        Text(
                            text = stringResource(R.string.results_team_standings),
                            style = MaterialTheme.typography.titleMedium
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
        verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
    ) {
        Text(
            text = value,
            style = MaterialTheme.typography.titleLarge.copy(fontFamily = MonoFontFamily),
            color = MaterialTheme.colorScheme.primary,
            textAlign = TextAlign.Center
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center
        )
    }
}

@Composable
private fun TeamStandingChip(team: TeamStanding) {
    val accent = parseSafeTeamColor(team.colorHex, MaterialTheme.colorScheme.primary)
    Surface(
        shape = MaterialTheme.shapes.small,
        color = accent.copy(alpha = 0.12f),
        border = BorderStroke(BotoDimens.BorderThin, accent.copy(alpha = 0.35f))
    ) {
        Row(
            modifier = Modifier.padding(horizontal = BotoSpacing.Small, vertical = BotoSpacing.XSmall),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
        ) {
            Box(
                modifier = Modifier
                    .size(BotoSpacing.Small)
                    .clip(CircleShape)
                    .background(accent)
            )
            Text(
                text = "${team.shortCode} • ${team.seatsWon} won",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.SemiBold
            )
            Text(
                text = String.format(Locale.US, "(%.3f)", team.avgBotoScore),
                style = MaterialTheme.typography.labelSmall.copy(fontFamily = MonoFontFamily),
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
    Surface(
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(BotoSpacing.Medium),
            verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)) {
                Text(
                    text = position.title,
                    style = MaterialTheme.typography.titleLarge
                )
                Text(
                    text = "${position.validBallots} valid ballots • ${position.abstentions} abstentions",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            position.candidates.forEach { candidate ->
                val isWinner = candidate.botoRank <= position.maxWinners
                CandidateResultRow(candidate = candidate, isWinner = isWinner)
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)

            TextButton(
                onClick = onToggleExpand,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("toggle_breakdown_${position.positionId}")
            ) {
                Text(
                    text = if (isExpanded) {
                        stringResource(R.string.results_hide_breakdown)
                    } else {
                        stringResource(R.string.results_show_breakdown)
                    }
                )
                Spacer(modifier = Modifier.width(BotoSpacing.XSmall))
                Icon(
                    imageVector = if (isExpanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
                    contentDescription = null
                )
            }

            AnimatedVisibility(visible = isExpanded) {
                Column(verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)) {
                    position.candidates.forEach { cand ->
                        CandidateBreakdownCard(candidate = cand)
                    }
                    ComparativeSummaryStrip(candidates = position.candidates)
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
            MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.42f)
        } else {
            MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)
        },
        border = BorderStroke(
            width = if (isWinner) BotoDimens.BorderSelected else BotoDimens.BorderThin,
            color = if (isWinner) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.outline
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(BotoSpacing.Medium),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
        ) {
            Surface(
                modifier = Modifier.size(BotoDimens.ResultRankPillSize),
                shape = CircleShape,
                color = if (isWinner) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.surfaceVariant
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
                            style = MaterialTheme.typography.labelMedium.copy(fontFamily = MonoFontFamily),
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
                ) {
                    Text(
                        text = candidate.fullName,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f, fill = false)
                    )
                    if (isWinner) {
                        Text(
                            text = "#${candidate.botoRank}",
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = MonoFontFamily),
                            color = MaterialTheme.colorScheme.secondary
                        )
                    }
                }
                TeamBadge(team = candidate.team)
            }

            Column(horizontalAlignment = Alignment.End) {
                Text(
                    text = String.format(Locale.US, "%.4f", candidate.botoScore),
                    style = MaterialTheme.typography.titleMedium.copy(fontFamily = MonoFontFamily),
                    color = if (isWinner) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.primary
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
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(BotoSpacing.Medium),
            verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)
        ) {
            Text(
                text = "${candidate.fullName} — Indicator Breakdown",
                style = MaterialTheme.typography.labelLarge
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
    Column(verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)) {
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
                style = MaterialTheme.typography.labelSmall.copy(fontFamily = MonoFontFamily)
            )
        }
        LinearProgressIndicator(
            progress = { value.toFloat().coerceIn(0f, 1f) },
            modifier = Modifier
                .fillMaxWidth()
                .height(BotoDimens.IndicatorBarHeight)
                .clip(CircleShape)
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ComparativeSummaryStrip(candidates: List<CandidateResult>) {
    if (candidates.isEmpty()) return
    val pluralityWinner = candidates.maxByOrNull { it.comparative.pluralityVotes }?.fullName ?: "—"
    val bordaWinner = candidates.maxByOrNull { it.comparative.bordaScore }?.fullName ?: "—"
    val approvalWinner = candidates.maxByOrNull { it.comparative.approvalVotes }?.fullName ?: "—"
    val copelandWinner = candidates.maxByOrNull { it.comparative.copelandScore }?.fullName ?: "—"
    val irvWinner = candidates.firstOrNull { it.comparative.isIrvWinner }?.fullName ?: "—"

    Column(verticalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall)) {
        Text(
            text = stringResource(R.string.results_comparative_methods),
            style = MaterialTheme.typography.labelLarge
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small),
            verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
        ) {
            MethodPill("Plurality", pluralityWinner)
            MethodPill("Borda", bordaWinner)
            MethodPill("Approval", approvalWinner)
            MethodPill("Copeland", copelandWinner)
            MethodPill("IRV", irvWinner)
        }
    }
}

@Composable
private fun MethodPill(method: String, winner: String) {
    Surface(
        shape = MaterialTheme.shapes.extraSmall,
        color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.5f)
    ) {
        Text(
            text = "$method: $winner",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onPrimaryContainer,
            modifier = Modifier.padding(horizontal = BotoSpacing.Small, vertical = BotoSpacing.XSmall)
        )
    }
}
