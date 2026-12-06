package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.example.data.FirebaseVoterRepository
import com.example.ui.BotoNavHost
import com.example.ui.VoterViewModel
import com.example.ui.authStateFlow
import com.example.ui.screens.GoogleGateScreen
import com.example.ui.theme.BotoVoteTheme
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.FirebaseFirestore

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            BotoVoteTheme {
                AppNavigation()
            }
        }
    }
}

@Composable
fun AppNavigation(auth: FirebaseAuth = Firebase.auth) {
    val currentUser by auth.authStateFlow().collectAsStateWithLifecycle(initialValue = auth.currentUser)
    var authRefreshCount by remember { mutableIntStateOf(0) }
    var signInSessionId by rememberSaveable { mutableIntStateOf(0) }
    val user = remember(currentUser, authRefreshCount) { currentUser ?: auth.currentUser }

    LaunchedEffect(user?.uid) {
        if (user == null) {
            // Bump session epoch on sign-out so re-signing into any prior account
            // creates a fresh VoterViewModel and re-verifies server device_holds.
            signInSessionId++
        }
    }

    if (user == null) {
        GoogleGateScreen(onAuthSuccess = { authRefreshCount++ })
    } else {
        val uid = user.uid
        val vmKey = "${uid}_$signInSessionId"
        key(vmKey) {
            val voterViewModel: VoterViewModel = viewModel(
                key = vmKey,
                factory = viewModelFactory {
                    initializer {
                        val app = checkNotNull(this[APPLICATION_KEY]) {
                            "APPLICATION_KEY missing from CreationExtras"
                        }
                        val databaseId = app.getString(R.string.firestore_database_id)
                        val db = FirebaseFirestore.getInstance(databaseId)
                        VoterViewModel(
                            repository = FirebaseVoterRepository(context = app, db = db),
                            currentUserId = uid,
                            signedInEmail = user.email,
                            savedStateHandle = createSavedStateHandle()
                        )
                    }
                }
            )
            val uiState by voterViewModel.uiState.collectAsStateWithLifecycle()
            BotoNavHost(state = uiState, viewModel = voterViewModel)
        }
    }
}
