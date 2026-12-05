package com.example.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val ObsidianDarkColorScheme = darkColorScheme(
    primary = ObsidianPrimary,
    onPrimary = ObsidianOnPrimary,
    primaryContainer = ObsidianPrimaryContainer,
    onPrimaryContainer = ObsidianOnPrimaryContainer,
    secondary = VerifiedEmeraldDark,
    onSecondary = VerifiedEmeraldOnDark,
    secondaryContainer = VerifiedEmeraldContainerDark,
    onSecondaryContainer = VerifiedEmeraldOnContainerDark,
    tertiary = NoticeAmberDark,
    onTertiary = NoticeAmberOnDark,
    tertiaryContainer = NoticeAmberContainerDark,
    onTertiaryContainer = NoticeAmberOnContainerDark,
    background = ObsidianBackground,
    onBackground = ObsidianInkPrimary,
    surface = ObsidianSurface,
    onSurface = ObsidianInkPrimary,
    surfaceVariant = ObsidianSurfaceVariant,
    onSurfaceVariant = ObsidianInkSecondary,
    outline = ObsidianOutline,
    outlineVariant = ObsidianOutlineStrong,
    error = AlertCrimsonDark,
    onError = AlertCrimsonOnDark,
    errorContainer = AlertCrimsonContainerDark,
    onErrorContainer = AlertCrimsonOnContainerDark
)

private val ChalkLightColorScheme = lightColorScheme(
    primary = ChalkPrimary,
    onPrimary = ChalkOnPrimary,
    primaryContainer = ChalkPrimaryContainer,
    onPrimaryContainer = ChalkOnPrimaryContainer,
    secondary = VerifiedEmeraldLight,
    onSecondary = Color.White,
    secondaryContainer = VerifiedEmeraldContainerLight,
    onSecondaryContainer = VerifiedEmeraldOnContainerLight,
    tertiary = NoticeAmberLight,
    onTertiary = Color.White,
    tertiaryContainer = NoticeAmberContainerLight,
    onTertiaryContainer = NoticeAmberOnContainerLight,
    background = ChalkBackground,
    onBackground = ChalkInkPrimary,
    surface = ChalkSurface,
    onSurface = ChalkInkPrimary,
    surfaceVariant = ChalkSurfaceVariant,
    onSurfaceVariant = ChalkInkSecondary,
    outline = ChalkOutline,
    outlineVariant = ChalkOutlineStrong,
    error = AlertCrimsonLight,
    onError = Color.White,
    errorContainer = AlertCrimsonContainerLight,
    onErrorContainer = AlertCrimsonOnContainerLight
)

@Composable
fun BotoVoteTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) ObsidianDarkColorScheme else ChalkLightColorScheme

    MaterialTheme(
        colorScheme = colorScheme,
        typography = BotoTypography,
        shapes = BotoShapes,
        content = content
    )
}
