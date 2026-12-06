package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import com.example.R
import com.example.ui.components.BotoPrimaryButton
import com.example.ui.components.BotoScrollableCenteredStage
import com.example.ui.components.BotoSecondaryButton
import com.example.ui.components.BotoSectionCard
import com.example.ui.components.BotoStatusPill
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.BotoSpacing
import com.example.ui.util.maskEmailForDisplay

@Composable
fun DeviceLockedScreen(
    title: String,
    message: String,
    signedInEmail: String?,
    canRetry: Boolean,
    onRetry: () -> Unit,
    onSignOut: () -> Unit
) {
    val badgeContainerColor = if (canRetry) {
        MaterialTheme.colorScheme.surfaceVariant
    } else {
        MaterialTheme.colorScheme.errorContainer.copy(alpha = 0.75f)
    }
    val badgeBorderColor = if (canRetry) {
        MaterialTheme.colorScheme.outlineVariant
    } else {
        MaterialTheme.colorScheme.error.copy(alpha = 0.35f)
    }
    val badgeIconTint = if (canRetry) {
        MaterialTheme.colorScheme.onSurface
    } else {
        MaterialTheme.colorScheme.error
    }

    BotoScrollableCenteredStage(
        maxCardWidth = BotoDimens.MaxGateCardWidth,
        horizontalPadding = BotoSpacing.Medium,
        verticalPadding = BotoSpacing.Large,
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
                    color = badgeContainerColor,
                    border = BorderStroke(BotoDimens.BorderThin, badgeBorderColor),
                    modifier = Modifier.size(BotoDimens.AvatarBadgeSize)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = if (canRetry) Icons.Outlined.WifiOff else Icons.Outlined.Lock,
                            contentDescription = null,
                            tint = badgeIconTint,
                            modifier = Modifier.size(BotoDimens.IconLarge)
                        )
                    }
                }

                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                ) {
                    Text(
                        text = title.ifBlank { "Access Locked" },
                        style = MaterialTheme.typography.headlineSmall,
                        color = MaterialTheme.colorScheme.onSurface,
                        textAlign = TextAlign.Center
                    )
                    Text(
                        text = message,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center
                    )
                }

                val maskedEmail = maskEmailForDisplay(signedInEmail)
                if (!maskedEmail.isNullOrBlank()) {
                    BotoStatusPill(
                        text = maskedEmail,
                        dotColor = if (canRetry) {
                            MaterialTheme.colorScheme.tertiary
                        } else {
                            MaterialTheme.colorScheme.error
                        },
                        useMonospace = false
                    )
                }

                HorizontalDivider(
                    color = MaterialTheme.colorScheme.outline.copy(alpha = 0.65f)
                )

                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                ) {
                    if (canRetry) {
                        BotoPrimaryButton(
                            text = stringResource(R.string.lock_retry_button),
                            onClick = onRetry,
                            trailingIcon = Icons.Outlined.Refresh,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("lock_retry_button")
                        )
                    }

                    BotoSecondaryButton(
                        text = stringResource(R.string.results_logout),
                        onClick = onSignOut,
                        leadingIcon = Icons.AutoMirrored.Outlined.Logout,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("lock_logout_button")
                    )
                }
            }
        }
    }
}
