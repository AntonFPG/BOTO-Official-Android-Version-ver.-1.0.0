package com.example.ui.util

import androidx.compose.ui.graphics.Color
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

object TimeUtils {

    fun parseIsoMillis(isoString: String?): Long? {
        if (isoString.isNullOrBlank()) return null
        val trimmed = isoString.trim().replace(" ", "T")
        val regex = Regex(
            "^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2})(?:\\.(\\d+))?(Z|[+-]\\d{2}(?::?\\d{2})?)$"
        )
        val match = regex.matchEntire(trimmed)
        if (match != null) {
            val base = match.groupValues[1]
            val fracRaw = match.groupValues[2]
            val millisPart = fracRaw.padEnd(3, '0').take(3)
            val tzRaw = match.groupValues[3]
            val offsetMillis = when {
                tzRaw == "Z" -> 0L
                else -> {
                    val sign = if (tzRaw.startsWith("-")) -1L else 1L
                    val digits = tzRaw.substring(1).replace(":", "")
                    val hours = digits.take(2).toLongOrNull() ?: 0L
                    val mins = if (digits.length >= 4) digits.substring(2, 4).toLongOrNull() ?: 0L else 0L
                    sign * (hours * 3600_000L + mins * 60_000L)
                }
            }
            return try {
                val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }
                val parsed = sdf.parse("$base.$millisPart")
                parsed?.let { it.time - offsetMillis }
            } catch (_: Exception) {
                null
            }
        }
        return null
    }

    fun formatDurationRemaining(remainingMs: Long): String {
        if (remainingMs <= 0L) return "00:00:00"
        val totalSeconds = remainingMs / 1000L
        val days = totalSeconds / 86400L
        val hours = (totalSeconds % 86400L) / 3600L
        val minutes = (totalSeconds % 3600L) / 60L
        val seconds = totalSeconds % 60L
        return if (days > 0) {
            String.format(Locale.US, "%dd %02d:%02d:%02d", days, hours, minutes, seconds)
        } else {
            String.format(Locale.US, "%02d:%02d:%02d", hours, minutes, seconds)
        }
    }

    fun formatFriendlyTimestamp(isoString: String?): String {
        val millis = parseIsoMillis(isoString) ?: return isoString.orEmpty()
        val sdf = SimpleDateFormat("MMM d, yyyy • h:mm a", Locale.getDefault())
        return sdf.format(millis)
    }
}

fun parseSafeTeamColor(hex: String?, fallback: Color): Color {
    if (hex.isNullOrBlank()) return fallback
    return try {
        val clean = hex.trim().removePrefix("#")
        val colorInt = clean.toLong(16)
        Color((0xFF000000L or colorInt))
    } catch (_: Exception) {
        fallback
    }
}

fun maskEmailForDisplay(email: String?): String? {
    val trimmed = email?.trim()?.takeIf { it.isNotBlank() } ?: return null
    val atIndex = trimmed.indexOf('@')
    if (atIndex <= 0) {
        return if (trimmed.length <= 6) "${trimmed.take(2)}••••" else "${trimmed.take(6)}••••"
    }
    val local = trimmed.substring(0, atIndex)
    val visible = local.take(6)
    return "$visible••••"
}
