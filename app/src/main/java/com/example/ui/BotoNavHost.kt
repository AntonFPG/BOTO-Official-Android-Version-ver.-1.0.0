package com.example.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.credentials.CredentialManager
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.example.ui.screens.AuthScreen
import com.example.ui.screens.BallotScreen
import com.example.ui.screens.ResultsScreen

const val ROUTE_AUTH = "auth"
const val ROUTE_BALLOT = "ballot"
const val ROUTE_RESULTS = "results"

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

    if (state.isCheckingSession) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        return
    }

    val navController = rememberNavController()

    val targetRoute = when (state.destination) {
        VoterDestination.AUTH -> ROUTE_AUTH
        VoterDestination.BALLOT -> ROUTE_BALLOT
        VoterDestination.RESULTS -> ROUTE_RESULTS
    }
    val initialRoute = remember { targetRoute }

    LaunchedEffect(targetRoute) {
        if (navController.currentDestination?.route != targetRoute) {
            navController.navigate(targetRoute) {
                popUpTo(navController.graph.id) { inclusive = true }
                launchSingleTop = true
            }
        }
    }

    NavHost(
        navController = navController,
        startDestination = initialRoute
    ) {
        composable(ROUTE_AUTH) {
            AuthScreen(
                state = state,
                onManualKeyChanged = viewModel::onManualKeyChanged,
                onSubmitVoterKey = viewModel::submitVoterKey,
                onSignOutGoogle = handleSignOut
            )
        }
        composable(ROUTE_BALLOT) {
            BallotScreen(
                state = state,
                onToggleCandidateRank = viewModel::toggleCandidateRank,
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
                onSignOut = handleSignOut
            )
        }
    }
}
