package com.example.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.voterDataStore by preferencesDataStore(name = "boto_voter_session")

data class PersistedVoterSession(
    val accessToken: String,
    val electionId: String
)

class VoterSessionStore(private val context: Context) {

    private object Keys {
        val ACCESS_TOKEN = stringPreferencesKey("voter_access_token")
        val ELECTION_ID = stringPreferencesKey("voter_election_id")
    }

    val sessionFlow: Flow<PersistedVoterSession?> = context.voterDataStore.data.map { prefs ->
        val token = prefs[Keys.ACCESS_TOKEN]
        val electionId = prefs[Keys.ELECTION_ID]
        if (!token.isNullOrBlank() && !electionId.isNullOrBlank()) {
            PersistedVoterSession(accessToken = token, electionId = electionId)
        } else {
            null
        }
    }

    suspend fun getCurrentSession(): PersistedVoterSession? = sessionFlow.first()

    suspend fun saveSession(accessToken: String, electionId: String) {
        context.voterDataStore.edit { prefs ->
            prefs[Keys.ACCESS_TOKEN] = accessToken
            prefs[Keys.ELECTION_ID] = electionId
        }
    }

    suspend fun clearSession() {
        context.voterDataStore.edit { prefs ->
            prefs.remove(Keys.ACCESS_TOKEN)
            prefs.remove(Keys.ELECTION_ID)
        }
    }
}
