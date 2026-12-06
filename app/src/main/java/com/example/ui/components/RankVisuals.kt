package com.example.ui.components

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.model.CandidateInfo
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.MonoFontFamily
import com.example.ui.theme.Rank1AccentDark
import com.example.ui.theme.Rank1AccentLight
import com.example.ui.theme.Rank1OnAccentDark
import com.example.ui.theme.Rank1OnAccentLight
import com.example.ui.theme.Rank1SurfaceTintDark
import com.example.ui.theme.Rank1SurfaceTintLight
import com.example.ui.theme.Rank2AccentDark
import com.example.ui.theme.Rank2AccentLight
import com.example.ui.theme.Rank2OnAccentDark
import com.example.ui.theme.Rank2OnAccentLight
import com.example.ui.theme.Rank2SurfaceTintDark
import com.example.ui.theme.Rank2SurfaceTintLight
import com.example.ui.theme.Rank3AccentDark
import com.example.ui.theme.Rank3AccentLight
import com.example.ui.theme.Rank3OnAccentDark
import com.example.ui.theme.Rank3OnAccentLight
import com.example.ui.theme.Rank3SurfaceTintDark
import com.example.ui.theme.Rank3SurfaceTintLight
import com.example.ui.theme.RankOtherAccentDark
import com.example.ui.theme.RankOtherAccentLight
import com.example.ui.theme.RankOtherOnAccentDark
import com.example.ui.theme.RankOtherOnAccentLight
import com.example.ui.theme.RankOtherSurfaceTintDark
import com.example.ui.theme.RankOtherSurfaceTintLight
import com.example.ui.theme.TABULAR_NUMERALS

@Immutable
data class RankTierStyle(
    val accent: Color,
    val onAccent: Color,
    val surfaceTint: Color
)

@Composable
fun rankTierStyle(rank: Int): RankTierStyle {
    val isDark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    return when (rank) {
        1 -> if (isDark) {
            RankTierStyle(Rank1AccentDark, Rank1OnAccentDark, Rank1SurfaceTintDark)
        } else {
            RankTierStyle(Rank1AccentLight, Rank1OnAccentLight, Rank1SurfaceTintLight)
        }
        2 -> if (isDark) {
            RankTierStyle(Rank2AccentDark, Rank2OnAccentDark, Rank2SurfaceTintDark)
        } else {
            RankTierStyle(Rank2AccentLight, Rank2OnAccentLight, Rank2SurfaceTintLight)
        }
        3 -> if (isDark) {
            RankTierStyle(Rank3AccentDark, Rank3OnAccentDark, Rank3SurfaceTintDark)
        } else {
            RankTierStyle(Rank3AccentLight, Rank3OnAccentLight, Rank3SurfaceTintLight)
        }
        else -> if (isDark) {
            RankTierStyle(RankOtherAccentDark, RankOtherOnAccentDark, RankOtherSurfaceTintDark)
        } else {
            RankTierStyle(RankOtherAccentLight, RankOtherOnAccentLight, RankOtherSurfaceTintLight)
        }
    }
}

fun ordinalSuffix(rank: Int): String = when {
    rank % 100 in 11..13 -> "th"
    rank % 10 == 1 -> "st"
    rank % 10 == 2 -> "nd"
    rank % 10 == 3 -> "rd"
    else -> "th"
}

fun ordinalLabel(rank: Int): String = "$rank${ordinalSuffix(rank)}"

/**
 * Interactive live ranking strip displaying all rank slots (1st, 2nd, 3rd, ...)
 * so voters immediately recognize their selected order and which rank comes next.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RankingOrderTracker(
    candidates: List<CandidateInfo>,
    rankedCandidateIds: List<String>,
    onRemoveRankedCandidate: (candidateId: String) -> Unit,
    modifier: Modifier = Modifier
) {
    val totalCount = candidates.size
    if (totalCount == 0) return

    val rankedCount = rankedCandidateIds.size
    val isComplete = rankedCount >= totalCount
    val nextRank = (rankedCount + 1).coerceAtMost(totalCount)
    val nextTier = rankTierStyle(nextRank)
    val candidatesById = candidates.associateBy { it.id }

    Surface(
        modifier = modifier
            .fillMaxWidth()
            .testTag("ranking_order_tracker"),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(
            width = BotoDimens.BorderThin,
            color = if (isComplete) {
                MaterialTheme.colorScheme.secondary.copy(alpha = 0.55f)
            } else {
                MaterialTheme.colorScheme.outline.copy(alpha = 0.85f)
            }
        )
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = stringResource(R.string.ballot_ranking_order_title),
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = stringResource(R.string.ballot_ranking_progress, rankedCount, totalCount),
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontFamily = MonoFontFamily,
                            fontFeatureSettings = TABULAR_NUMERALS
                        ),
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                // Right-side next-rank prompt or completion pill
                val pillBg = if (isComplete) {
                    MaterialTheme.colorScheme.secondaryContainer
                } else {
                    nextTier.surfaceTint
                }
                val pillBorder = if (isComplete) {
                    MaterialTheme.colorScheme.secondary.copy(alpha = 0.45f)
                } else {
                    nextTier.accent.copy(alpha = 0.5f)
                }
                val pillInk = if (isComplete) {
                    MaterialTheme.colorScheme.secondary
                } else {
                    nextTier.accent
                }

                Surface(
                    shape = CircleShape,
                    color = pillBg,
                    border = BorderStroke(BotoDimens.BorderThin, pillBorder)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        if (isComplete) {
                            Icon(
                                imageVector = Icons.Outlined.CheckCircle,
                                contentDescription = null,
                                tint = pillInk,
                                modifier = Modifier.size(13.dp)
                            )
                        }
                        Text(
                            text = if (isComplete) {
                                stringResource(R.string.ballot_ranking_all_done)
                            } else {
                                stringResource(R.string.ballot_ranking_next_pick, ordinalLabel(nextRank))
                            },
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontFamily = MonoFontFamily,
                                fontFeatureSettings = TABULAR_NUMERALS
                            ),
                            fontWeight = FontWeight.Bold,
                            color = pillInk
                        )
                    }
                }
            }

            // Visual slot chips for every rank position 1..totalCount
            if (totalCount > 6) {
                LazyRow(
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("ranking_slots_horizontal_row"),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(totalCount, key = { idx -> idx + 1 }) { idx ->
                        val rank = idx + 1
                        val candidateId = rankedCandidateIds.getOrNull(idx)
                        val candidate = candidateId?.let { candidatesById[it] }
                        val isNextSlot = !isComplete && rank == nextRank
                        RankOrderSlotChip(
                            rank = rank,
                            candidate = candidate,
                            isNextSlot = isNextSlot,
                            onRemove = {
                                if (candidate != null) {
                                    onRemoveRankedCandidate(candidate.id)
                                }
                            }
                        )
                    }
                }
            } else {
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    for (rank in 1..totalCount) {
                        val candidateId = rankedCandidateIds.getOrNull(rank - 1)
                        val candidate = candidateId?.let { candidatesById[it] }
                        val isNextSlot = !isComplete && rank == nextRank
                        RankOrderSlotChip(
                            rank = rank,
                            candidate = candidate,
                            isNextSlot = isNextSlot,
                            onRemove = {
                                if (candidate != null) {
                                    onRemoveRankedCandidate(candidate.id)
                                }
                            }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RankOrderSlotChip(
    rank: Int,
    candidate: CandidateInfo?,
    isNextSlot: Boolean,
    onRemove: () -> Unit
) {
    val tier = rankTierStyle(rank)
    val isFilled = candidate != null
    val ordinal = ordinalLabel(rank)
    val removeCd = candidate?.let {
        stringResource(R.string.ballot_remove_rank_cd, it.fullName, ordinal)
    }

    val containerColor by animateColorAsState(
        targetValue = when {
            isFilled -> tier.surfaceTint
            isNextSlot -> tier.surfaceTint.copy(alpha = 0.45f)
            else -> MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)
        },
        animationSpec = spring(),
        label = "slotBg_$rank"
    )
    val borderColor by animateColorAsState(
        targetValue = when {
            isFilled -> tier.accent.copy(alpha = 0.75f)
            isNextSlot -> tier.accent.copy(alpha = 0.55f)
            else -> MaterialTheme.colorScheme.outline.copy(alpha = 0.65f)
        },
        animationSpec = spring(),
        label = "slotBorder_$rank"
    )

    Surface(
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .then(
                if (isFilled) {
                    Modifier
                        .semantics { if (removeCd != null) contentDescription = removeCd }
                        .clickable(onClick = onRemove)
                        .testTag("rank_slot_filled_$rank")
                } else {
                    Modifier.testTag("rank_slot_empty_$rank")
                }
            ),
        shape = RoundedCornerShape(10.dp),
        color = containerColor,
        border = BorderStroke(
            width = if (isFilled || isNextSlot) 1.25.dp else BotoDimens.BorderThin,
            color = borderColor
        )
    ) {
        Row(
            modifier = Modifier.padding(
                start = 4.dp,
                end = if (isFilled) 8.dp else 10.dp,
                top = 4.dp,
                bottom = 4.dp
            ),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            // Solid ordinal pill inside the slot
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(7.dp))
                    .background(
                        when {
                            isFilled -> tier.accent
                            isNextSlot -> tier.accent.copy(alpha = 0.2f)
                            else -> MaterialTheme.colorScheme.outline.copy(alpha = 0.4f)
                        }
                    )
                    .padding(horizontal = 7.dp, vertical = 3.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    text = ordinal,
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontFamily = MonoFontFamily,
                        fontFeatureSettings = TABULAR_NUMERALS
                    ),
                    fontWeight = FontWeight.ExtraBold,
                    color = when {
                        isFilled -> tier.onAccent
                        isNextSlot -> tier.accent
                        else -> MaterialTheme.colorScheme.onSurfaceVariant
                    }
                )
            }

            if (candidate != null) {
                Text(
                    text = candidate.fullName,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = 124.dp)
                )
                Icon(
                    imageVector = Icons.Rounded.Close,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.85f),
                    modifier = Modifier.size(14.dp)
                )
            } else {
                Text(
                    text = if (isNextSlot) {
                        stringResource(R.string.ballot_slot_open)
                    } else {
                        "—"
                    },
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = if (isNextSlot) FontWeight.Medium else FontWeight.Normal,
                    color = if (isNextSlot) {
                        tier.accent
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f)
                    }
                )
            }
        }
    }
}

/**
 * High-visibility rank medallion for candidate cards.
 * Displays bold rank numeral + ordinal suffix (with star accent for 1st choice) when ranked,
 * or a subtle next-rank hint when unranked.
 */
@Composable
fun RankMedallionBadge(
    rankNumber: Int?,
    nextRankHint: Int?,
    isDimmed: Boolean,
    modifier: Modifier = Modifier
) {
    val isRanked = rankNumber != null
    val activeTier = rankNumber?.let { rankTierStyle(it) }
    val nextTier = nextRankHint?.let { rankTierStyle(it) }

    val badgeScale by animateFloatAsState(
        targetValue = if (isRanked) 1f else 0.94f,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioMediumBouncy,
            stiffness = Spring.StiffnessMedium
        ),
        label = "rankMedallionScale"
    )

    val containerColor by animateColorAsState(
        targetValue = when {
            activeTier != null -> activeTier.accent
            isDimmed -> MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)
            else -> MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.75f)
        },
        animationSpec = spring(),
        label = "rankMedallionColor"
    )

    val borderStroke = when {
        activeTier != null -> null
        !isDimmed && nextTier != null -> BorderStroke(
            width = BotoDimens.BorderThin,
            color = nextTier.accent.copy(alpha = 0.35f)
        )
        else -> BorderStroke(
            width = BotoDimens.BorderThin,
            color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.65f)
        )
    }

    val shape = RoundedCornerShape(14.dp)
    Surface(
        modifier = modifier
            .size(54.dp)
            .scale(badgeScale),
        shape = shape,
        color = containerColor,
        border = borderStroke
    ) {
        Box(
            modifier = if (activeTier != null) {
                Modifier.background(
                    Brush.verticalGradient(
                        colors = listOf(
                            Color.White.copy(alpha = 0.16f),
                            Color.Transparent
                        )
                    )
                )
            } else {
                Modifier
            },
            contentAlignment = Alignment.Center
        ) {
            AnimatedContent(
                targetState = rankNumber,
                transitionSpec = {
                    (fadeIn(spring()) + scaleIn(initialScale = 0.75f, animationSpec = spring()))
                        .togetherWith(fadeOut(spring()) + scaleOut(targetScale = 0.75f))
                },
                label = "rankMedallionContent"
            ) { currentRank ->
                if (currentRank != null) {
                    val tier = rankTierStyle(currentRank)
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        if (currentRank == 1) {
                            Icon(
                                imageVector = Icons.Rounded.Star,
                                contentDescription = null,
                                tint = tier.onAccent,
                                modifier = Modifier.size(12.dp)
                            )
                        }
                        Row(
                            verticalAlignment = Alignment.Bottom,
                            horizontalArrangement = Arrangement.Center
                        ) {
                            Text(
                                text = currentRank.toString(),
                                style = MaterialTheme.typography.titleLarge.copy(
                                    fontFamily = MonoFontFamily,
                                    fontFeatureSettings = TABULAR_NUMERALS,
                                    fontSize = if (currentRank == 1) 20.sp else 22.sp,
                                    lineHeight = 22.sp
                                ),
                                fontWeight = FontWeight.Black,
                                color = tier.onAccent
                            )
                            Text(
                                text = ordinalSuffix(currentRank).uppercase(),
                                style = MaterialTheme.typography.labelSmall.copy(
                                    fontFamily = MonoFontFamily,
                                    fontSize = 10.sp,
                                    lineHeight = 12.sp
                                ),
                                fontWeight = FontWeight.ExtraBold,
                                color = tier.onAccent.copy(alpha = 0.9f),
                                modifier = Modifier.padding(bottom = 2.dp, start = 1.dp)
                            )
                        }
                    }
                } else {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        if (!isDimmed && nextRankHint != null) {
                            Text(
                                text = "+${ordinalLabel(nextRankHint)}",
                                style = MaterialTheme.typography.labelSmall.copy(
                                    fontFamily = MonoFontFamily,
                                    fontFeatureSettings = TABULAR_NUMERALS,
                                    fontSize = 11.sp
                                ),
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.85f)
                            )
                        } else {
                            Text(
                                text = "—",
                                style = MaterialTheme.typography.titleMedium.copy(
                                    fontFamily = MonoFontFamily
                                ),
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.55f)
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * Uppercase choice tier badge (e.g. "★ 1ST CHOICE", "2ND CHOICE") rendered inside ranked cards.
 */
@Composable
fun RankChoiceChip(
    rank: Int,
    modifier: Modifier = Modifier
) {
    val tier = rankTierStyle(rank)
    Surface(
        modifier = modifier,
        shape = CircleShape,
        color = tier.accent.copy(alpha = 0.16f),
        border = BorderStroke(BotoDimens.BorderThin, tier.accent.copy(alpha = 0.55f))
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(3.dp)
        ) {
            if (rank == 1) {
                Icon(
                    imageVector = Icons.Rounded.Star,
                    contentDescription = null,
                    tint = tier.accent,
                    modifier = Modifier.size(11.dp)
                )
            }
            Text(
                text = stringResource(R.string.ballot_choice_badge, ordinalLabel(rank).uppercase()),
                style = MaterialTheme.typography.labelSmall.copy(
                    fontFamily = MonoFontFamily,
                    fontFeatureSettings = TABULAR_NUMERALS,
                    fontSize = 10.sp,
                    letterSpacing = 0.5.sp
                ),
                fontWeight = FontWeight.ExtraBold,
                color = tier.accent
            )
        }
    }
}

/**
 * Proportional visual priority bar indicating the relative BOTO ranking weight of the picked rank.
 */
@Composable
fun RankPreferenceBar(
    rank: Int,
    totalCandidates: Int,
    modifier: Modifier = Modifier
) {
    val tier = rankTierStyle(rank)
    val safeTotal = totalCandidates.coerceAtLeast(1)
    val targetFraction = ((safeTotal - rank + 1).toFloat() / safeTotal.toFloat()).coerceIn(0.18f, 1f)
    val animatedFraction by animateFloatAsState(
        targetValue = targetFraction,
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioNoBouncy,
            stiffness = Spring.StiffnessMediumLow
        ),
        label = "rankPreferenceFill"
    )

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(5.dp)
            .clip(CircleShape)
            .background(tier.accent.copy(alpha = 0.16f))
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(animatedFraction)
                .fillMaxHeight()
                .clip(CircleShape)
                .background(
                    Brush.horizontalGradient(
                        colors = listOf(
                            tier.accent,
                            tier.accent.copy(alpha = 0.72f)
                        )
                    )
                )
        )
    }
}

/**
 * Compact color-coded ordinal pill for the final ballot confirmation sheet.
 */
@Composable
fun CompactReviewRankBadge(
    rank: Int,
    modifier: Modifier = Modifier
) {
    val tier = rankTierStyle(rank)
    Surface(
        modifier = modifier.width(42.dp),
        shape = RoundedCornerShape(8.dp),
        color = tier.accent
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (rank == 1) {
                Icon(
                    imageVector = Icons.Rounded.Star,
                    contentDescription = null,
                    tint = tier.onAccent,
                    modifier = Modifier.size(10.dp)
                )
                Spacer(modifier = Modifier.width(2.dp))
            }
            Text(
                text = ordinalLabel(rank),
                style = MaterialTheme.typography.labelSmall.copy(
                    fontFamily = MonoFontFamily,
                    fontFeatureSettings = TABULAR_NUMERALS
                ),
                fontWeight = FontWeight.ExtraBold,
                color = tier.onAccent
            )
        }
    }
}
