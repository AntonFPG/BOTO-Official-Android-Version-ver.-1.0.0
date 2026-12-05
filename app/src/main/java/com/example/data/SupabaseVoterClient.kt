package com.example.data

import com.example.BuildConfig
import com.example.model.BallotPositionSubmission
import com.example.model.BoothContextResponse
import com.example.model.CastBallotResponse
import com.example.model.OfficialResultsResponse
import com.example.model.VoterAuthResponse
import com.squareup.moshi.Moshi
import com.squareup.moshi.Types
import com.squareup.moshi.kotlin.reflect.KotlinJsonAdapterFactory
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

class SupabaseConfigMissingException :
    IllegalStateException("Supabase URL or Publishable/anon key is not configured yet.")

class SupabaseVoterClient {

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .build()

    private val moshi: Moshi = Moshi.Builder()
        .addLast(KotlinJsonAdapterFactory())
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private val supabaseUrl: String
        get() = BuildConfig.SUPABASE_URL.trim().trimEnd('/')

    private val supabaseAnonKey: String
        get() = BuildConfig.SUPABASE_ANON_KEY.trim()

    fun isConfigured(): Boolean {
        return supabaseUrl.startsWith("https://") &&
            !supabaseUrl.contains("YOUR_PROJECT_REF") &&
            supabaseAnonKey.isNotBlank() &&
            !supabaseAnonKey.contains("YOUR_SUPABASE")
    }

    suspend fun authenticateVoterKey(
        voterKey: String,
        source: String
    ): Result<VoterAuthResponse> = withContext(Dispatchers.IO) {
        if (!isConfigured()) {
            return@withContext Result.failure(SupabaseConfigMissingException())
        }

        val payload = JSONObject()
            .put("voter_key", voterKey.trim())
            .put("source", source)
            .toString()

        val request = Request.Builder()
            .url("$supabaseUrl/functions/v1/voter-auth")
            .addHeader("apikey", supabaseAnonKey)
            .addHeader("Authorization", "Bearer $supabaseAnonKey")
            .addHeader("Content-Type", "application/json")
            .post(payload.toRequestBody(jsonMediaType))
            .build()

        executeJson(request, VoterAuthResponse::class.java)
    }

    suspend fun fetchBoothContext(voterJwt: String): Result<BoothContextResponse> =
        withContext(Dispatchers.IO) {
            if (!isConfigured()) {
                return@withContext Result.failure(SupabaseConfigMissingException())
            }
            val request = Request.Builder()
                .url("$supabaseUrl/rest/v1/rpc/get_voter_booth_context")
                .addHeader("apikey", supabaseAnonKey)
                .addHeader("Authorization", "Bearer $voterJwt")
                .addHeader("Content-Type", "application/json")
                .post("{}".toRequestBody(jsonMediaType))
                .build()

            executeJson(request, BoothContextResponse::class.java)
        }

    suspend fun castRankedBallot(
        voterJwt: String,
        electionId: String,
        submissions: List<BallotPositionSubmission>
    ): Result<CastBallotResponse> = withContext(Dispatchers.IO) {
        if (!isConfigured()) {
            return@withContext Result.failure(SupabaseConfigMissingException())
        }

        val listType = Types.newParameterizedType(List::class.java, BallotPositionSubmission::class.java)
        val ballotsJson = moshi.adapter<List<BallotPositionSubmission>>(listType).toJson(submissions)

        val payload = JSONObject()
            .put("p_election_id", electionId)
            .put("p_ballots", JSONArray(ballotsJson))
            .toString()

        val request = Request.Builder()
            .url("$supabaseUrl/rest/v1/rpc/cast_ranked_ballot")
            .addHeader("apikey", supabaseAnonKey)
            .addHeader("Authorization", "Bearer $voterJwt")
            .addHeader("Content-Type", "application/json")
            .post(payload.toRequestBody(jsonMediaType))
            .build()

        executeJson(request, CastBallotResponse::class.java)
    }

    suspend fun fetchOfficialResults(
        voterJwt: String,
        electionId: String
    ): Result<OfficialResultsResponse> = withContext(Dispatchers.IO) {
        if (!isConfigured()) {
            return@withContext Result.failure(SupabaseConfigMissingException())
        }

        val payload = JSONObject()
            .put("p_election_id", electionId)
            .toString()

        val request = Request.Builder()
            .url("$supabaseUrl/rest/v1/rpc/get_official_boto_results")
            .addHeader("apikey", supabaseAnonKey)
            .addHeader("Authorization", "Bearer $voterJwt")
            .addHeader("Content-Type", "application/json")
            .post(payload.toRequestBody(jsonMediaType))
            .build()

        executeJson(request, OfficialResultsResponse::class.java)
    }

    private fun <T> executeJson(request: Request, clazz: Class<T>): Result<T> {
        return try {
            client.newCall(request).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (raw.isBlank()) {
                    return Result.failure(IOException("Empty server response (HTTP ${response.code})."))
                }
                val parsed = moshi.adapter(clazz).fromJson(raw)
                if (parsed == null) {
                    Result.failure(IOException("Unable to parse server response."))
                } else {
                    Result.success(parsed)
                }
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
