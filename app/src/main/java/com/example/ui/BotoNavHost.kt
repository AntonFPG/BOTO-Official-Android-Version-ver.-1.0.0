package com.example.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.credentials.CredentialManager
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.example.R
import com.example.ui.screens.AuthScreen
import com.example.ui.screens.BallotScreen
import com.example.ui.screens.DeviceLockedScreen
import com.example.ui.screens.ResultsScreen
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.BotoSpacing

const val ROUTE_AUTH = "auth"
const val ROUTE_BALLOT = "ballot"
const val ROUTE_RESULTS = "results"
const val ROUTE_LOCKED = "locked"

@Composable
fun BotoNavHost(
    state: VoterUiState,
    viewModel: VoterViewModel
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val credentialManager = remember(context) { CredentialManager.create(context) }

    val handleSignOut: () -> Unit = {
        signOutGoogle(credentialManager = credentialManager, scope = scope)
    }

    val navController = rememberNavController()

    val targetRoute = when (state.destination) {
        VoterDestination.AUTH -> ROUTE_AUTH
        VoterDestination.BALLOT -> ROUTE_BALLOT
        VoterDestination.RESULTS -> ROUTE_RESULTS
        VoterDestination.LOCKED -> ROUTE_LOCKED
    }
    val initialRoute = remember { targetRoute }

    LaunchedEffect(targetRoute, state.isCheckingSession) {
        if (!state.isCheckingSession && navController.currentDestination?.route != targetRoute) {
            navController.navigate(targetRoute) {
                popUpTo(navController.graph.id) { inclusive = true }
                launchSingleTop = true
            }
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        NavHost(
            navController = navController,
            startDestination = initialRoute
        ) {
            composable(ROUTE_AUTH) {
                AuthScreen(
                    state = state,
                    onManualKeyChanged = viewModel::onManualKeyChanged,
                    onSubmitVoterKey = viewModel::submitVoterKey,
                    onVerifyDeviceHold = viewModel::verifyDeviceHoldBeforeScanner,
                    onSignOutGoogle = handleSignOut
                )
            }
            composable(ROUTE_BALLOT) {
                BallotScreen(
                    state = state,
                    onToggleCandidateRank = viewModel::toggleCandidateRank,
                    onMoveCandidateRank = viewModel::moveCandidateRank,
                    onToggleAbstain = viewModel::toggleAbstain,
                    onClearRanks = viewModel::clearPositionRanks,
                    onPreviousStep = viewModel::goToPreviousStep,
                    onNextOrReview = viewModel::goToNextStepOrReview,
                    onDismissReview = viewModel::dismissReviewSheet,
                    onCastFinalBallot = viewModel::castFinalBallot,
                    onSignOut = handleSignOut
                )
            }
            composable(ROUTE_RESULTS) {
                ResultsScreen(
                    state = state,
                    onRefreshResults = viewModel::refreshResults,
                    onTogglePositionBreakdown = viewModel::togglePositionBreakdown,
                    onSignOut = handleSignOut,
                    onShowLogoutDialog = viewModel::setShowLogoutDialog,
                    onShowEndResultsConfirmation = viewModel::setShowEndResultsConfirmation,
                    onEndResultsEarly = { viewModel.endResultsEarly("manual") }
                )
            }
            composable(ROUTE_LOCKED) {
                DeviceLockedScreen(
                    title = state.lockTitle,
                    message = state.lockMessage,
                    signedInEmail = state.signedInEmail,
                    canRetry = state.canRetrySessionCheck,
                    onRetry = viewModel::retrySessionVerification,
                    onSignOut = handleSignOut
                )
            }
        }

        if (state.isCheckingSession) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(MaterialTheme.colorScheme.background)
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .padding(BotoSpacing.Large),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
                ) {
                    CircularProgressIndicator(
                        strokeWidth = BotoDimens.BorderSelected,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Text(
                        text = stringResource(R.string.session_verifying),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
    }
}
