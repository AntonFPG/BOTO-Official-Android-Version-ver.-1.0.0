package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Refresh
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
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.BotoSpacing

@Composable
fun DeviceLockedScreen(
    title: String,
    message: String,
    signedInEmail: String?,
    canRetry: Boolean,
    onRetry: () -> Unit,
    onSignOut: () -> Unit
) {
    BotoScrollableCenteredStage(maxCardWidth = BotoDimens.MaxGateCardWidth) {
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
                    color = MaterialTheme.colorScheme.errorContainer,
                    modifier = Modifier.size(BotoDimens.AvatarBadgeSize)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Outlined.Lock,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onErrorContainer,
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

                if (!signedInEmail.isNullOrBlank()) {
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = MaterialTheme.shapes.small,
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f),
                        border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
                    ) {
                        Text(
                            text = signedInEmail,
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = BotoSpacing.Medium, vertical = BotoSpacing.Small)
                        )
                    }
                }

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
