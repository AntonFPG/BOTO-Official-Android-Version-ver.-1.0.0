package com.example.data

import android.annotation.SuppressLint
import android.content.Context
import android.provider.Settings
import java.security.MessageDigest
import java.util.UUID

/**
 * Provides a stable, privacy-preserving SHA-256 device hash and a local fail-closed lock cache.
 *
 * Uses [Settings.Secure.ANDROID_ID] (scoped per device, OS user, and app signing key on Android 8+),
 * so the binding persists across app reinstalls and cleared app data as long as the APK keeps the
 * same signing certificate. Falls back to an install-scoped UUID only if ANDROID_ID is unavailable.
 */
class DeviceIdentityProvider(context: Context) {

    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getDeviceHash(): String {
        val rawId = resolveStableDeviceId()
        return hashDeviceId(rawId)
    }

    fun getLockedVoterUid(electionId: String): String? {
        if (electionId.isBlank()) return null
        return prefs.getString("$KEY_LOCK_PREFIX$electionId", null)?.takeIf { it.isNotBlank() }
    }

    fun recordLockedVoterUid(electionId: String, uid: String) {
        if (electionId.isBlank()) return
        if (uid.isBlank()) {
            prefs.edit().remove("$KEY_LOCK_PREFIX$electionId").apply()
        } else {
            prefs.edit().putString("$KEY_LOCK_PREFIX$electionId", uid).apply()
        }
    }

    fun clearLockedVoterUid(electionId: String) {
        if (electionId.isBlank()) return
        prefs.edit().remove("$KEY_LOCK_PREFIX$electionId").apply()
    }

    fun clearAllLocks() {
        prefs.edit().clear().apply()
    }

    @SuppressLint("HardwareIds")
    private fun resolveStableDeviceId(): String {
        val androidId = try {
            Settings.Secure.getString(appContext.contentResolver, Settings.Secure.ANDROID_ID)
        } catch (_: Exception) {
            null
        }?.trim().orEmpty()

        // Filter out blank values and the legacy broken emulator constant.
        if (androidId.isNotBlank() && androidId != "9774d56d682e549c") {
            return "aid:$androidId"
        }

        val existingFallback = prefs.getString(KEY_FALLBACK_UUID, null)?.takeIf { it.isNotBlank() }
        if (existingFallback != null) {
            return "uuid:$existingFallback"
        }

        val created = UUID.randomUUID().toString()
        prefs.edit().putString(KEY_FALLBACK_UUID, created).apply()
        return "uuid:$created"
    }

    companion object {
        private const val PREFS_NAME = "boto_device_binding_prefs"
        private const val KEY_FALLBACK_UUID = "fallback_install_uuid"
        private const val KEY_LOCK_PREFIX = "locked_uid_"
        private const val DOMAIN_PREFIX = "boto-device-v1:"

        fun hashDeviceId(rawDeviceId: String): String {
            val digest = MessageDigest.getInstance("SHA-256")
                .digest("$DOMAIN_PREFIX$rawDeviceId".toByteArray(Charsets.UTF_8))
            return digest.joinToString("") { "%02x".format(it) }
        }
    }
}
