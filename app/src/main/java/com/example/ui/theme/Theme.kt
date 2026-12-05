package com.example.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val DarkColorScheme = darkColorScheme(
    primary = NightCivicBlue,
    onPrimary = CivicNavyDark,
    primaryContainer = NightCivicBlueContainer,
    onPrimaryContainer = CivicNavySoft,
    secondary = CivicEmeraldDark,
    onSecondary = Color(0xFF022C22),
    secondaryContainer = Color(0xFF064E3B),
    onSecondaryContainer = CivicEmeraldSoft,
    tertiary = CivicAmber,
    onTertiary = Color(0xFF451A03),
    tertiaryContainer = Color(0xFF78350F),
    onTertiaryContainer = CivicAmberSoft,
    background = NightBackground,
    onBackground = NightInkPrimary,
    surface = NightSurface,
    onSurface = NightInkPrimary,
    surfaceVariant = NightSurfaceVariant,
    onSurfaceVariant = NightInkSecondary,
    outline = NightOutline,
    outlineVariant = NightSurfaceVariant,
    error = Color(0xFFF87171),
    onError = Color(0xFF450A0A),
    errorContainer = Color(0xFF7F1D1D),
    onErrorContainer = CivicCrimsonSoft
)

private val LightColorScheme = lightColorScheme(
    primary = CivicNavy,
    onPrimary = Color.White,
    primaryContainer = CivicNavySoft,
    onPrimaryContainer = CivicNavyOnSoft,
    secondary = CivicEmerald,
    onSecondary = Color.White,
    secondaryContainer = CivicEmeraldSoft,
    onSecondaryContainer = Color(0xFF065F46),
    tertiary = CivicAmber,
    onTertiary = Color.White,
    tertiaryContainer = CivicAmberSoft,
    onTertiaryContainer = Color(0xFF92400E),
    background = PaperBackground,
    onBackground = InkPrimary,
    surface = PaperSurface,
    onSurface = InkPrimary,
    surfaceVariant = PaperSurfaceVariant,
    onSurfaceVariant = InkSecondary,
    outline = HairlineOutline,
    outlineVariant = HairlineStrong,
    error = CivicCrimson,
    onError = Color.White,
    errorContainer = CivicCrimsonSoft,
    onErrorContainer = Color(0xFF991B1B)
)

@Composable
fun BotoVoteTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme

    MaterialTheme(
        colorScheme = colorScheme,
        typography = BotoTypography,
        shapes = BotoShapes,
        content = content
    )
}
