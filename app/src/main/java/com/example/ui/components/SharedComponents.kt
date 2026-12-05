package com.example.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.model.TeamInfo
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.BotoSpacing
import com.example.ui.theme.MonoFontFamily
import com.example.ui.theme.TABULAR_NUMERALS
import com.example.ui.util.parseSafeTeamColor

/**
 * Unified floating pill header used across authenticated screens so top chrome,
 * status dots, monospace identifiers, and edge-to-edge status bar insets stay identical.
 */
@Composable
fun BotoFloatingHeader(
    title: String,
    modifier: Modifier = Modifier,
    statusLabel: String? = null,
    statusDotColor: Color? = null,
    statusTextColor: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    secondaryMeta: String? = null,
    monoBadge: String? = null,
    progress: Float? = null,
    headerTestTag: String? = null,
    trailingContent: (@Composable RowScope.() -> Unit)? = null
) {
    val animatedProgress by animateFloatAsState(
        targetValue = (progress ?: 0f).coerceIn(0f, 1f),
        animationSpec = spring(),
        label = "floatingHeaderProgress"
    )

    Box(
        modifier = modifier
            .statusBarsPadding()
            .padding(horizontal = BotoSpacing.Medium, vertical = BotoSpacing.Small)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .then(if (headerTestTag != null) Modifier.testTag(headerTestTag) else Modifier),
            shape = RoundedCornerShape(BotoDimens.FloatingHeaderRadius),
            color = MaterialTheme.colorScheme.surface.copy(alpha = 0.96f),
            tonalElevation = 2.dp,
            shadowElevation = 6.dp,
            border = BorderStroke(
                BotoDimens.BorderThin,
                MaterialTheme.colorScheme.outline.copy(alpha = 0.75f)
            )
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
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
                            text = title.ifBlank { stringResource(R.string.app_name) },
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )

                        if (!monoBadge.isNullOrBlank()) {
                            Text(
                                text = monoBadge,
                                style = MaterialTheme.typography.labelSmall.copy(
                                    fontFamily = MonoFontFamily,
                                    fontFeatureSettings = TABULAR_NUMERALS
                                ),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }

                        val hasStatus = !statusLabel.isNullOrBlank()
                        val hasSecondary = !secondaryMeta.isNullOrBlank()
                        if (hasStatus || hasSecondary) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                if (statusDotColor != null) {
                                    Box(
                                        modifier = Modifier
                                            .size(6.dp)
                                            .clip(CircleShape)
                                            .background(statusDotColor)
                                    )
                                }
                                if (hasStatus) {
                                    Text(
                                        text = statusLabel.orEmpty(),
                                        style = MaterialTheme.typography.labelSmall.copy(
                                            fontFamily = MaterialTheme.typography.labelMedium.fontFamily
                                        ),
                                        fontWeight = FontWeight.Medium,
                                        color = statusTextColor,
                                        maxLines = 1
                                    )
                                }
                                if (hasStatus && hasSecondary) {
                                    Text(
                                        text = "·",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.55f)
                                    )
                                }
                                if (hasSecondary) {
                                    Text(
                                        text = secondaryMeta.orEmpty(),
                                        style = MaterialTheme.typography.labelSmall.copy(
                                            fontFamily = MaterialTheme.typography.labelMedium.fontFamily
                                        ),
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f, fill = false)
                                    )
                                }
                            }
                        }
                    }

                    if (trailingContent != null) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.XSmall),
                            content = trailingContent
                        )
                    }
                }

                if (progress != null) {
                    LinearProgressIndicator(
                        progress = { animatedProgress },
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(BotoDimens.ProgressBarHeight),
                        color = MaterialTheme.colorScheme.primary,
                        trackColor = MaterialTheme.colorScheme.surfaceVariant,
                        strokeCap = StrokeCap.Butt
                    )
                }
            }
        }
    }
}

/**
 * Circular tonal icon button enforcing 48dp minimum touch targets with subtle hairline depth.
 */
@Composable
fun BotoTonalIconButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    tint: Color = MaterialTheme.colorScheme.onSurface
) {
    Surface(
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.7f),
        border = BorderStroke(
            BotoDimens.BorderThin,
            MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)
        )
    ) {
        IconButton(
            onClick = onClick,
            enabled = enabled,
            modifier = modifier.minimumInteractiveComponentSize()
        ) {
            Icon(
                imageVector = icon,
                contentDescription = contentDescription,
                tint = if (enabled) tint else tint.copy(alpha = 0.38f),
                modifier = Modifier.size(BotoDimens.IconMedium)
            )
        }
    }
}

/**
 * Floating bottom dock matching [BotoFloatingHeader], anchored safely above system navigation bars.
 */
@Composable
fun BotoFloatingBottomDock(
    modifier: Modifier = Modifier,
    content: @Composable RowScope.() -> Unit
) {
    Box(
        modifier = modifier
            .navigationBarsPadding()
            .padding(horizontal = BotoSpacing.Medium, vertical = BotoSpacing.Small)
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(BotoDimens.FloatingHeaderRadius),
            color = MaterialTheme.colorScheme.surface.copy(alpha = 0.96f),
            tonalElevation = 2.dp,
            shadowElevation = 6.dp,
            border = BorderStroke(
                BotoDimens.BorderThin,
                MaterialTheme.colorScheme.outline.copy(alpha = 0.75f)
            )
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(BotoSpacing.Small),
                horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small),
                verticalAlignment = Alignment.CenterVertically,
                content = content
            )
        }
    }
}

/**
 * Clean hairline-bordered surface container used for primary cards across all screens.
 */
@Composable
fun BotoSectionCard(
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = PaddingValues(BotoSpacing.Large),
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(
            BotoDimens.BorderThin,
            MaterialTheme.colorScheme.outline.copy(alpha = 0.85f)
        )
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(contentPadding),
            content = content
        )
    }
}

/**
 * Compact status / metadata pill with optional live dot or leading icon.
 */
@Composable
fun BotoStatusPill(
    text: String,
    modifier: Modifier = Modifier,
    containerColor: Color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.75f),
    contentColor: Color = MaterialTheme.colorScheme.onSurfaceVariant,
    dotColor: Color? = null,
    leadingIcon: ImageVector? = null,
    useMonospace: Boolean = true
) {
    Surface(
        modifier = modifier,
        shape = CircleShape,
        color = containerColor,
        border = BorderStroke(
            BotoDimens.BorderThin,
            MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)
        )
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            if (dotColor != null) {
                Box(
                    modifier = Modifier
                        .size(6.dp)
                        .clip(CircleShape)
                        .background(dotColor)
                )
            }
            if (leadingIcon != null) {
                Icon(
                    imageVector = leadingIcon,
                    contentDescription = null,
                    tint = contentColor,
                    modifier = Modifier.size(14.dp)
                )
            }
            Text(
                text = text,
                style = if (useMonospace) {
                    MaterialTheme.typography.labelSmall.copy(
                        fontFamily = MonoFontFamily,
                        fontFeatureSettings = TABULAR_NUMERALS
                    )
                } else {
                    MaterialTheme.typography.labelMedium
                },
                color = contentColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
fun BotoPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    isLoading: Boolean = false,
    loadingText: String = text,
    trailingIcon: ImageVector? = null
) {
    Button(
        onClick = onClick,
        enabled = enabled && !isLoading,
        shape = MaterialTheme.shapes.medium,
        elevation = ButtonDefaults.buttonElevation(
            defaultElevation = 0.dp,
            pressedElevation = 0.dp,
            disabledElevation = 0.dp
        ),
        colors = ButtonDefaults.buttonColors(
            containerColor = MaterialTheme.colorScheme.primary,
            contentColor = MaterialTheme.colorScheme.onPrimary,
            disabledContainerColor = MaterialTheme.colorScheme.surfaceVariant,
            disabledContentColor = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f)
        ),
        contentPadding = PaddingValues(
            horizontal = BotoSpacing.Medium,
            vertical = BotoDimens.ButtonVerticalPadding
        ),
        modifier = modifier.defaultMinSize(minHeight = BotoDimens.ButtonMinHeight)
    ) {
        if (isLoading) {
            CircularProgressIndicator(
                modifier = Modifier.size(BotoDimens.IconMedium),
                strokeWidth = 2.dp,
                color = MaterialTheme.colorScheme.onPrimary
            )
            Spacer(modifier = Modifier.width(BotoSpacing.Small))
            Text(
                text = loadingText,
                style = MaterialTheme.typography.labelLarge,
                textAlign = TextAlign.Center
            )
        } else {
            Text(
                text = text,
                style = MaterialTheme.typography.labelLarge,
                textAlign = TextAlign.Center
            )
            if (trailingIcon != null) {
                Spacer(modifier = Modifier.width(BotoSpacing.Small))
                Icon(
                    imageVector = trailingIcon,
                    contentDescription = null,
                    modifier = Modifier.size(BotoDimens.IconMedium)
                )
            }
        }
    }
}

@Composable
fun BotoSecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    leadingIcon: ImageVector? = null
) {
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(
            BotoDimens.BorderThin,
            if (enabled) {
                MaterialTheme.colorScheme.outlineVariant
            } else {
                MaterialTheme.colorScheme.outline.copy(alpha = 0.5f)
            }
        ),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = MaterialTheme.colorScheme.surface,
            contentColor = MaterialTheme.colorScheme.onSurface
        ),
        contentPadding = PaddingValues(
            horizontal = BotoSpacing.Medium,
            vertical = BotoDimens.ButtonVerticalPadding
        ),
        modifier = modifier.defaultMinSize(minHeight = BotoDimens.ButtonMinHeight)
    ) {
        if (leadingIcon != null) {
            Icon(
                imageVector = leadingIcon,
                contentDescription = null,
                modifier = Modifier.size(BotoDimens.IconMedium)
            )
            Spacer(modifier = Modifier.width(BotoSpacing.Small))
        }
        Text(
            text = text,
            style = MaterialTheme.typography.labelLarge,
            textAlign = TextAlign.Center
        )
    }
}

@Composable
fun BotoErrorBanner(
    message: String,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.small,
        color = MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.75f),
        border = BorderStroke(
            BotoDimens.BorderThin,
            MaterialTheme.colorScheme.error.copy(alpha = 0.35f)
        )
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = Icons.Outlined.ErrorOutline,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.error,
                modifier = Modifier.size(BotoDimens.IconMedium)
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onErrorContainer,
                modifier = Modifier.weight(1f)
            )
        }
    }
}

/**
 * Vertically scrollable container that centers content on tall viewports while gracefully
 * scrolling on small screens, landscape, or large font scaling. Optional subtle top radial
 * atmosphere elevates entry and status screens without distracting visual noise.
 */
@Composable
fun BotoScrollableCenteredStage(
    modifier: Modifier = Modifier,
    maxCardWidth: Dp = BotoDimens.MaxGateCardWidth,
    horizontalPadding: Dp = BotoSpacing.Large,
    verticalPadding: Dp = BotoSpacing.Large,
    applySystemInsets: Boolean = true,
    showAtmosphere: Boolean = false,
    content: @Composable ColumnScope.() -> Unit
) {
    val glowColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.055f)
    val atmosphereModifier = if (showAtmosphere) {
        Modifier.drawBehind {
            drawRect(
                brush = Brush.radialGradient(
                    colors = listOf(glowColor, Color.Transparent),
                    center = Offset(size.width * 0.5f, size.height * 0.14f),
                    radius = size.maxDimension * 0.65f
                )
            )
        }
    } else {
        Modifier
    }

    val baseModifier = if (applySystemInsets) {
        modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .then(atmosphereModifier)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
    } else {
        modifier
            .fillMaxSize()
            .then(atmosphereModifier)
    }

    BoxWithConstraints(modifier = baseModifier) {
        val minStageHeight = maxHeight
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .heightIn(min = minStageHeight)
                .padding(horizontal = horizontalPadding, vertical = verticalPadding),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = maxCardWidth),
                horizontalAlignment = Alignment.CenterHorizontally,
                content = content
            )
        }
    }
}

@Composable
fun TeamBadge(
    team: TeamInfo?,
    modifier: Modifier = Modifier
) {
    val accent = parseSafeTeamColor(
        team?.colorHex,
        MaterialTheme.colorScheme.onSurfaceVariant
    )
    val label = if (team != null) {
        "${team.shortCode} · ${team.name}"
    } else {
        stringResource(R.string.ballot_independent_team)
    }

    Surface(
        modifier = modifier,
        shape = CircleShape,
        color = accent.copy(alpha = 0.10f),
        border = BorderStroke(BotoDimens.BorderThin, accent.copy(alpha = 0.28f))
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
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
                text = label,
                style = MaterialTheme.typography.labelSmall.copy(
                    fontFamily = MaterialTheme.typography.labelMedium.fontFamily
                ),
                fontWeight = FontWeight.Medium,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.88f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
fun CountdownChip(
    label: String,
    isUrgent: Boolean = false,
    modifier: Modifier = Modifier
) {
    val containerColor = if (isUrgent) {
        MaterialTheme.colorScheme.tertiaryContainer.copy(alpha = 0.85f)
    } else {
        MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.8f)
    }
    val contentColor = if (isUrgent) {
        MaterialTheme.colorScheme.onTertiaryContainer
    } else {
        MaterialTheme.colorScheme.onSurfaceVariant
    }

    Surface(
        modifier = modifier,
        shape = CircleShape,
        color = containerColor,
        border = BorderStroke(
            BotoDimens.BorderThin,
            if (isUrgent) {
                MaterialTheme.colorScheme.tertiary.copy(alpha = 0.4f)
            } else {
                MaterialTheme.colorScheme.outline.copy(alpha = 0.45f)
            }
        )
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            Icon(
                imageVector = Icons.Outlined.Schedule,
                contentDescription = null,
                tint = contentColor,
                modifier = Modifier.size(13.dp)
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall.copy(
                    fontFamily = MonoFontFamily,
                    fontFeatureSettings = TABULAR_NUMERALS
                ),
                color = contentColor,
                maxLines = 1
            )
        }
    }
}
