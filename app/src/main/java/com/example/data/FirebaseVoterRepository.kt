package com.example.data

import android.content.Context
import android.util.Log
import com.example.BuildConfig
import com.example.R
import com.example.ui.util.TimeUtils
import com.example.model.BallotPositionSubmission
import com.example.model.BallotSubmissionDoc
import com.example.model.BoothContextResponse
import com.example.model.BotoWeights
import com.example.model.CandidateDoc
import com.example.model.CandidateInfo
import com.example.model.CastBallotResponse
import com.example.model.DeviceHoldDoc
import com.example.model.DeviceHoldStatus
import com.example.model.ElectionDoc
import com.example.model.ElectionInfo
import com.example.model.OfficialResultsResponse
import com.example.model.PositionDoc
import com.example.model.PositionInfo
import com.example.model.ResultsOverview
import com.example.model.TeamDoc
import com.example.model.TeamInfo
import com.example.model.VoterKeyDoc
import com.example.model.VoterStatusInfo
import com.google.firebase.Firebase
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Source
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

class FirebaseVoterRepository(
    private val db: FirebaseFirestore,
    private val deviceHashProvider: () -> String,
    private val localLockWriter: (String, String) -> Unit = { _, _ -> },
    private val auth: FirebaseAuth = Firebase.auth,
    private val rebindDeviceCaller: (suspend (String, String) -> Result<Unit>)? = null,
    private val serverTimeProvider: suspend () -> Long? = ::fetchAuthoritativeServerTimeMs
) {
    constructor(
        context: Context,
        db: FirebaseFirestore = FirebaseFirestore.getInstance(
            context.applicationContext.getString(R.string.firestore_database_id)
        ),
        deviceIdentityProvider: DeviceIdentityProvider = DeviceIdentityProvider(context.applicationContext)
    ) : this(
        db = db,
        deviceHashProvider = { deviceIdentityProvider.getDeviceHash() },
        localLockWriter = { electionId, uid -> deviceIdentityProvider.recordLockedVoterUid(electionId, uid) },
        auth = Firebase.auth,
        rebindDeviceCaller = null,
        serverTimeProvider = ::fetchAuthoritativeServerTimeMs
    )

    private val random = SecureRandom()

    private fun requireUserId(): String {
        return auth.currentUser?.uid
            ?: throw IllegalStateException("Please sign in with Google before accessing election data.")
    }

    suspend fun checkDeviceHold(currentUserId: String): Result<DeviceHoldStatus> {
        val myDeviceHash = deviceHashProvider()
        val holdPath = "device_holds/$myDeviceHash"
        return try {
            val uid = auth.currentUser?.uid
            if (uid.isNullOrBlank() || uid != currentUserId) {
                return Result.failure(IllegalStateException("Please sign in with Google to verify device status."))
            }
            val holdSnap = db.collection("device_holds")
                .document(myDeviceHash)
                .get(Source.SERVER)
                .await()
            if (!holdSnap.exists()) {
                return Result.success(DeviceHoldStatus.Clear)
            }
            val holdDoc = holdSnap.toObject(
                DeviceHoldDoc::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ) ?: return Result.failure(IllegalStateException("Unable to read device hold record."))

            if (!holdDoc.active) {
                return Result.success(DeviceHoldStatus.Clear)
            }

            // Never trust the device clock when deciding whether a hold has expired.
            val serverNowMs = serverTimeProvider()
                ?: return Result.failure(
                    IllegalStateException("Unable to verify server time offline. Connect to the internet and try again.")
                )
            val holdUntilMs = holdDoc.holdUntil?.toDate()?.time
            if (holdUntilMs != null && serverNowMs > holdUntilMs) {
                if (holdDoc.uid == currentUserId) {
                    runCatching {
                        db.collection("device_holds").document(myDeviceHash).update(
                            mapOf(
                                "active" to false,
                                "updatedAt" to FieldValue.serverTimestamp()
                            )
                        ).await()
                    }
                }
                return Result.success(DeviceHoldStatus.Clear)
            }

            if (holdDoc.uid == currentUserId) {
                Result.success(
                    DeviceHoldStatus.OwnedActive(
                        electionId = holdDoc.electionId,
                        holdUntil = holdDoc.holdUntil
                    )
                )
            } else {
                Result.success(
                    DeviceHoldStatus.BlockedByOther(
                        electionId = holdDoc.electionId,
                        message = MSG_DEVICE_HOLD_OTHER_VOTER
                    )
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.GET, holdPath)
            val friendly = when ((e as? FirebaseFirestoreException)?.code) {
                FirebaseFirestoreException.Code.UNAVAILABLE ->
                    "Unable to verify device hold status offline. Connect to the internet and try again."
                else -> e.localizedMessage ?: "Unable to verify device status. Please retry."
            }
            Result.failure(IllegalStateException(friendly, e))
        }
    }

    suspend fun findClaimedSession(currentUserId: String): Result<BoothContextResponse?> {
        var currentPath = "device_holds"
        var currentOp = OperationType.GET
        return try {
            val uid = auth.currentUser?.uid
            if (uid.isNullOrBlank() || uid != currentUserId) {
                return Result.success(null)
            }
            val myDeviceHash = deviceHashProvider()

            // 1. Authoritative server-side device hold check before opening any scanner or session
            val holdResult = checkDeviceHold(currentUserId)
            val holdStatus = holdResult.getOrElse { err ->
                return Result.failure(err)
            }
            if (holdStatus is DeviceHoldStatus.BlockedByOther) {
                Log.w("VoterAuth", "Device held by another voter for election=${holdStatus.electionId}")
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = CODE_DEVICE_HOLD_OTHER_VOTER,
                        message = holdStatus.message
                    )
                )
            }

            // 2. Load this voter's claimed keys and vote claims from server
            currentPath = "voter_keys"
            currentOp = OperationType.LIST
            val keysSnap = db.collection("voter_keys")
                .whereEqualTo("scannedByUid", currentUserId)
                .get(Source.SERVER)
                .await()
            val validKeys = keysSnap.documents.mapNotNull { snap ->
                snap.toObject(VoterKeyDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                    ?.takeIf { it.status != "revoked" }
            }
            if (validKeys.isEmpty()) {
                return Result.success(null)
            }

            currentPath = "vote_claims"
            currentOp = OperationType.LIST
            val claimsSnap = db.collection("vote_claims")
                .whereEqualTo("uid", currentUserId)
                .get(Source.SERVER)
                .await()
            val claimsByElection = claimsSnap.documents.associateBy { it.getString("electionId").orEmpty() }

            // If this voter owns an active hold on this device, resume that election's results first
            if (holdStatus is DeviceHoldStatus.OwnedActive) {
                val heldKey = validKeys.firstOrNull { it.electionId == holdStatus.electionId }
                if (heldKey != null) {
                    val heldClaim = claimsByElection[heldKey.electionId]
                    if (heldClaim?.getTimestamp("resultsEndedAt") == null) {
                        val resumeCtx = resolveVotedSession(heldKey, heldClaim, currentUserId, myDeviceHash)
                        if (resumeCtx != null) return resumeCtx
                    }
                }
            }

            // Resume any active in-progress ballot (status == "scanned") only if this device
            // is not already locked to another voter in that election.
            for (scannedKey in validKeys.filter { it.status == "scanned" }) {
                val lockSnap = db.collection("device_locks")
                    .document("${scannedKey.electionId}_$myDeviceHash")
                    .get(Source.SERVER)
                    .await()
                val lockedUid = lockSnap.getString("uid")
                if (lockSnap.exists() && !lockedUid.isNullOrBlank() && lockedUid != currentUserId) {
                    // Another voter already cast in this election on this device; do not trap
                    // the current voter on login so they can still scan keys for other elections.
                    continue
                }
                return loadBoothContext(keyDoc = scannedKey)
            }

            // Otherwise check voted keys whose results view has not ended and has not expired by server time
            val serverNowMs = serverTimeProvider()
            for (votedKey in validKeys.filter { it.status == "voted" }) {
                val claimSnap = claimsByElection[votedKey.electionId]
                if (claimSnap?.getTimestamp("resultsEndedAt") != null) {
                    continue
                }
                val isResetPending = votedKey.resetPending || (claimSnap?.getBoolean("resetPending") == true)
                if (!isResetPending) {
                    val lockSnap = db.collection("device_locks")
                        .document("${votedKey.electionId}_$myDeviceHash")
                        .get(Source.SERVER)
                        .await()
                    val lockedUid = lockSnap.getString("uid")
                    if (lockSnap.exists() && !lockedUid.isNullOrBlank() && lockedUid != currentUserId) {
                        // This device is locked to another voter for that prior election; skip
                        // auto-resuming it so the user can open the scanner for other elections.
                        continue
                    }
                }
                if (!isResetPending && serverNowMs != null) {
                    val electionSnap = runCatching {
                        db.collection("elections").document(votedKey.electionId).get(Source.SERVER).await()
                    }.getOrNull()
                    val elec = electionSnap?.toObject(
                        ElectionDoc::class.java,
                        DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                    )
                    if (elec != null) {
                        val windowMinutes = elec.resultsWindowMinutes.takeIf { it in 10L..525600L } ?: 1440L
                        val endsAtMs = elec.endsAt?.toDate()?.time
                        if (endsAtMs != null && serverNowMs > endsAtMs + windowMinutes * 60_000L) {
                            continue
                        }
                    }
                }
                val resumeCtx = resolveVotedSession(votedKey, claimSnap, currentUserId, myDeviceHash)
                if (resumeCtx != null) return resumeCtx
            }

            Result.success(null)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, currentOp, currentPath)
            val friendly = when ((e as? FirebaseFirestoreException)?.code) {
                FirebaseFirestoreException.Code.UNAVAILABLE ->
                    "Unable to verify voter and device status offline. Connect to the internet and try again."
                else -> e.localizedMessage ?: "Unable to verify voter session. Please retry."
            }
            Result.failure(IllegalStateException(friendly, e))
        }
    }

    private suspend fun resolveVotedSession(
        keyDoc: VoterKeyDoc,
        claimSnap: DocumentSnapshot?,
        currentUserId: String,
        myDeviceHash: String
    ): Result<BoothContextResponse?>? {
        val currentDeviceLockSnap = db.collection("device_locks")
            .document("${keyDoc.electionId}_$myDeviceHash")
            .get(Source.SERVER)
            .await()
        if (currentDeviceLockSnap.exists()) {
            val lockedUid = currentDeviceLockSnap.getString("uid")
            if (!lockedUid.isNullOrBlank() && lockedUid != currentUserId) {
                localLockWriter(keyDoc.electionId, lockedUid)
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = CODE_DEVICE_LOCKED_OTHER_VOTER,
                        message = MSG_DEVICE_LOCKED_OTHER_VOTER
                    )
                )
            }
        } else {
            localLockWriter(keyDoc.electionId, "")
        }

        val isResetPending = keyDoc.resetPending || (claimSnap?.getBoolean("resetPending") == true)
        if (isResetPending) {
            val rebindResult = invokeBindDeviceAfterReset(keyDoc.electionId, keyDoc.keyHash, myDeviceHash)
            if (rebindResult.isFailure) {
                val err = rebindResult.exceptionOrNull()
                if (err is DeviceLockConflictException) {
                    return Result.success(
                        BoothContextResponse(
                            ok = false,
                            code = CODE_DEVICE_LOCKED_OTHER_VOTER,
                            message = err.message ?: MSG_DEVICE_LOCKED_OTHER_VOTER
                        )
                    )
                }
                return Result.failure(
                    err ?: IllegalStateException("Unable to bind replacement device.")
                )
            }
            localLockWriter(keyDoc.electionId, currentUserId)
            return loadBoothContext(
                keyDoc = keyDoc.copy(deviceHash = myDeviceHash, resetPending = false)
            )
        }

        val boundDeviceHash = keyDoc.deviceHash?.takeIf { it.isNotBlank() }
            ?: claimSnap?.getString("deviceHash")

        if (boundDeviceHash != myDeviceHash) {
            Log.w("VoterAuth", "Session blocked: voted on another device for uid=$currentUserId")
            return Result.success(
                BoothContextResponse(
                    ok = false,
                    code = CODE_VOTED_OTHER_DEVICE,
                    message = MSG_VOTED_OTHER_DEVICE
                )
            )
        }
        localLockWriter(keyDoc.electionId, currentUserId)
        return loadBoothContext(keyDoc = keyDoc)
    }

    suspend fun verifyAndClaimVoterKey(rawKey: String, source: String): Result<BoothContextResponse> {
        val keyHash = normalizeAndHashKey(rawKey)
        if (keyHash.isBlank()) {
            return Result.success(
                BoothContextResponse(
                    ok = false,
                    code = "INVALID_FORMAT",
                    message = "Enter or scan a valid voter pass key."
                )
            )
        }
        val keyPath = "voter_keys/$keyHash"
        var currentPath = "device_holds"
        var currentOp = OperationType.GET
        return try {
            val uid = requireUserId()
            val myDeviceHash = deviceHashProvider()
            if (BuildConfig.DEBUG) {
                Log.d("VoterAuth", "Verifying key hash=${keyHash.take(12)}... source=$source uid=$uid")
            }

            // Check server-side device hold before reading or claiming any voter key
            val holdResult = checkDeviceHold(uid)
            val holdStatus = holdResult.getOrElse { err ->
                return Result.failure(err)
            }
            if (holdStatus is DeviceHoldStatus.BlockedByOther) {
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = CODE_DEVICE_HOLD_OTHER_VOTER,
                        message = holdStatus.message
                    )
                )
            }

            currentPath = keyPath
            currentOp = OperationType.GET
            val keySnap = db.collection("voter_keys").document(keyHash).get(Source.SERVER).await()
            if (!keySnap.exists()) {
                Log.w("VoterAuth", "Key not found in Firestore: $keyPath")
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = "KEY_NOT_FOUND",
                        message = "Voter key not recognized. Check your QR pass and try again."
                    )
                )
            }

            var keyDoc = keySnap.toObject(VoterKeyDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                ?: return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = "DECODE_ERROR",
                        message = "Could not read voter pass record."
                    )
                )

            if (keyDoc.status == "revoked") {
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = "KEY_REVOKED",
                        message = keyDoc.revokedReason?.takeIf { it.isNotBlank() }
                            ?: "This voter key has been revoked by an administrator."
                    )
                )
            }

            if ((keyDoc.status == "scanned" || keyDoc.status == "voted") &&
                !keyDoc.scannedByUid.isNullOrBlank() &&
                keyDoc.scannedByUid != uid
            ) {
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = "CLAIMED_BY_OTHER",
                        message = "This voter key has already been claimed by another Google account."
                    )
                )
            }

            if (keyDoc.status == "voted" && !keyDoc.resetPending && keyDoc.deviceHash != myDeviceHash) {
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = CODE_VOTED_OTHER_DEVICE,
                        message = MSG_VOTED_OTHER_DEVICE
                    )
                )
            }

            // Check server-side device lock for this election before allowing QR/manual login
            currentPath = "device_locks/${keyDoc.electionId}_$myDeviceHash"
            currentOp = OperationType.GET
            val deviceLockSnap = db.collection("device_locks")
                .document("${keyDoc.electionId}_$myDeviceHash")
                .get(Source.SERVER)
                .await()
            if (deviceLockSnap.exists()) {
                val lockedUid = deviceLockSnap.getString("uid")
                if (!lockedUid.isNullOrBlank() && lockedUid != uid) {
                    localLockWriter(keyDoc.electionId, lockedUid)
                    return Result.success(
                        BoothContextResponse(
                            ok = false,
                            code = CODE_DEVICE_LOCKED_OTHER_VOTER,
                            message = MSG_DEVICE_LOCKED_OTHER_VOTER
                        )
                    )
                }
            } else {
                localLockWriter(keyDoc.electionId, "")
            }

            // Check whether this Google account already voted (or ended results) in this election
            currentPath = "vote_claims"
            currentOp = OperationType.LIST
            val existingClaim = db.collection("vote_claims")
                .whereEqualTo("uid", uid)
                .get(Source.SERVER)
                .await()
                .documents
                .firstOrNull { it.getString("electionId") == keyDoc.electionId }
            if (existingClaim != null) {
                if (existingClaim.getTimestamp("resultsEndedAt") != null) {
                    return Result.success(
                        BoothContextResponse(
                            ok = false,
                            code = "RESULTS_ALREADY_ENDED",
                            message = "You have already voted and ended your results view for this election."
                        )
                    )
                }
                val isResetPending = keyDoc.resetPending || (existingClaim.getBoolean("resetPending") == true)
                if (isResetPending) {
                    val rebindResult = invokeBindDeviceAfterReset(keyDoc.electionId, keyHash, myDeviceHash)
                    if (rebindResult.isFailure) {
                        val err = rebindResult.exceptionOrNull()
                        if (err is DeviceLockConflictException) {
                            return Result.success(
                                BoothContextResponse(
                                    ok = false,
                                    code = CODE_DEVICE_LOCKED_OTHER_VOTER,
                                    message = err.message ?: MSG_DEVICE_LOCKED_OTHER_VOTER
                                )
                            )
                        }
                        return Result.failure(
                            err ?: IllegalStateException("Unable to bind replacement device.")
                        )
                    }
                    localLockWriter(keyDoc.electionId, uid)
                    keyDoc = keyDoc.copy(deviceHash = myDeviceHash, resetPending = false)
                } else {
                    val claimDeviceHash = existingClaim.getString("deviceHash")
                    if (claimDeviceHash != myDeviceHash) {
                        return Result.success(
                            BoothContextResponse(
                                ok = false,
                                code = CODE_VOTED_OTHER_DEVICE,
                                message = MSG_VOTED_OTHER_DEVICE
                            )
                        )
                    }
                }
            }

            currentPath = "elections/${keyDoc.electionId}"
            currentOp = OperationType.GET
            val electionSnap = db.collection("elections").document(keyDoc.electionId).get(Source.SERVER).await()
            if (!electionSnap.exists()) {
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = "ELECTION_NOT_FOUND",
                        message = "Associated election was not found."
                    )
                )
            }
            val electionDoc = electionSnap.toObject(
                ElectionDoc::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ) ?: return Result.success(
                BoothContextResponse(ok = false, message = "Unable to read election metadata.")
            )

            if (electionDoc.status == "draft") {
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = "ELECTION_DRAFT",
                        message = "This election has not opened yet. Ask the admin to click Open Polls."
                    )
                )
            }

            val nowMs = serverTimeProvider() ?: System.currentTimeMillis()
            val endsAtMs = electionDoc.endsAt?.toDate()?.time
            val isDeadlinePassed = electionDoc.status == "closed" || (endsAtMs != null && nowMs >= endsAtMs)

            // Per-QR expiration applies ONLY to unscanned passes. Once registered/scanned by a voter,
            // the pass remains valid until the election itself closes (endsAt).
            if (keyDoc.status == "unused") {
                val keyExpiresAtMs = keyDoc.expiresAt?.toDate()?.time
                if (keyExpiresAtMs != null && nowMs >= keyExpiresAtMs) {
                    val formattedExpiry = TimeUtils.formatFriendlyTimestamp(keyDoc.expiresAt.toIsoString())
                    return Result.success(
                        BoothContextResponse(
                            ok = false,
                            code = "KEY_EXPIRED",
                            message = "This QR pass expired at $formattedExpiry. Ask an election commissioner for a new pass."
                        )
                    )
                }
                if (isDeadlinePassed) {
                    return Result.success(
                        BoothContextResponse(
                            ok = false,
                            code = "POLLS_CLOSED",
                            message = "Polls have closed for this election. Unscanned QR passes can no longer be used."
                        )
                    )
                }
            }

            if (keyDoc.status == "unused" && !isDeadlinePassed && electionDoc.status == "active") {
                currentPath = "$keyPath (claim batch)"
                currentOp = OperationType.WRITE
                val logId = "log_${UUID.randomUUID().toString().replace("-", "").take(20)}"
                val voterEmail = auth.currentUser?.email?.takeIf { it.isNotBlank() }?.take(200)
                val voterName = auth.currentUser?.displayName?.takeIf { it.isNotBlank() }?.take(200)
                db.runBatch { batch ->
                    batch.update(
                        db.collection("voter_keys").document(keyHash),
                        buildMap {
                            put("status", "scanned")
                            put("scannedByUid", uid)
                            put("scannedAt", FieldValue.serverTimestamp())
                            put("deviceHash", myDeviceHash)
                            if (voterEmail != null) put("voterEmail", voterEmail)
                            if (voterName != null) put("voterName", voterName)
                            put("updatedAt", FieldValue.serverTimestamp())
                        }
                    )
                    batch.set(
                        db.collection("audit_logs").document(logId),
                        mapOf(
                            "electionId" to keyDoc.electionId,
                            "actorType" to "voter",
                            "actorUid" to uid,
                            "eventType" to "VOTER_KEY_SCANNED",
                            "details" to mapOf(
                                "keyPrefix" to keyDoc.keyPrefix,
                                "source" to source,
                                "deviceHashPrefix" to myDeviceHash.take(12)
                            ),
                            "createdAt" to FieldValue.serverTimestamp()
                        )
                    )
                }.await()
                keyDoc = keyDoc.copy(status = "scanned", scannedByUid = uid, deviceHash = myDeviceHash)
                if (BuildConfig.DEBUG) {
                    Log.d("VoterAuth", "Claimed voter key $keyPath for election=${keyDoc.electionId}")
                }
            }

            loadBoothContext(keyDoc = keyDoc, preloadedElection = electionDoc)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, currentOp, currentPath)
            val fbEx = e as? FirebaseFirestoreException
            if (fbEx?.code == FirebaseFirestoreException.Code.PERMISSION_DENIED) {
                val refreshedKey = runCatching {
                    db.collection("voter_keys").document(keyHash).get(Source.SERVER).await()
                        .toObject(VoterKeyDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                }.getOrNull()
                if (refreshedKey != null) {
                    if (refreshedKey.status == "revoked") {
                        return Result.success(
                            BoothContextResponse(
                                ok = false,
                                code = "KEY_REVOKED",
                                message = refreshedKey.revokedReason?.takeIf { it.isNotBlank() }
                                    ?: "This voter key has been revoked by an administrator."
                            )
                        )
                    }
                    val expiresAtMs = refreshedKey.expiresAt?.toDate()?.time
                    val serverNowMs = serverTimeProvider() ?: System.currentTimeMillis()
                    if (refreshedKey.status == "unused" && expiresAtMs != null && serverNowMs >= expiresAtMs) {
                        val formattedExpiry = TimeUtils.formatFriendlyTimestamp(refreshedKey.expiresAt.toIsoString())
                        return Result.success(
                            BoothContextResponse(
                                ok = false,
                                code = "KEY_EXPIRED",
                                message = "This QR pass expired at $formattedExpiry. Ask an election commissioner for a new pass."
                            )
                        )
                    }
                }
            }
            val friendly = when (fbEx?.code) {
                FirebaseFirestoreException.Code.PERMISSION_DENIED ->
                    "Verification blocked by server security rules (pass expired, revoked, device/voter bound, or polls closed)."
                FirebaseFirestoreException.Code.UNAVAILABLE ->
                    "Network unavailable while verifying voter pass. Connect to the internet and try again."
                else -> e.localizedMessage ?: "Unable to verify voter key."
            }
            Result.failure(IllegalStateException(friendly, e))
        }
    }

    suspend fun loadBoothContext(
        keyDoc: VoterKeyDoc,
        preloadedElection: ElectionDoc? = null
    ): Result<BoothContextResponse> {
        val electionId = keyDoc.electionId
        var currentPath = "elections/$electionId"
        var currentOp = OperationType.GET
        return try {
            val uid = requireUserId()
            val myDeviceHash = deviceHashProvider()
            val electionDoc = preloadedElection ?: run {
                val snap = db.collection("elections").document(electionId).get(Source.SERVER).await()
                snap.toObject(ElectionDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                    ?: return Result.success(
                        BoothContextResponse(ok = false, message = "Election not found.")
                    )
            }

            if (electionDoc.status == "draft") {
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = "ELECTION_DRAFT",
                        message = "This election has not opened yet. Ask the admin to click Open Polls."
                    )
                )
            }

            // Check device lock before exposing booth/receipt
            currentPath = "device_locks/${electionId}_$myDeviceHash"
            currentOp = OperationType.GET
            val lockSnap = db.collection("device_locks").document("${electionId}_$myDeviceHash").get(Source.SERVER).await()
            if (lockSnap.exists()) {
                val lockedUid = lockSnap.getString("uid")
                if (!lockedUid.isNullOrBlank() && lockedUid != uid) {
                    localLockWriter(electionId, lockedUid)
                    return Result.success(
                        BoothContextResponse(
                            ok = false,
                            code = CODE_DEVICE_LOCKED_OTHER_VOTER,
                            message = MSG_DEVICE_LOCKED_OTHER_VOTER
                        )
                    )
                }
            } else {
                localLockWriter(electionId, "")
            }

            // Check whether this Google account already has an immutable vote claim for this election
            currentPath = "vote_claims"
            currentOp = OperationType.LIST
            val claimSnap = db.collection("vote_claims")
                .whereEqualTo("uid", uid)
                .get(Source.SERVER)
                .await()
                .documents
                .firstOrNull { it.getString("electionId") == electionId }
            if (claimSnap?.getTimestamp("resultsEndedAt") != null) {
                return Result.success(
                    BoothContextResponse(
                        ok = false,
                        code = "RESULTS_ALREADY_ENDED",
                        message = "You have already voted and ended your results view for this election."
                    )
                )
            }
            val hasVoted = claimSnap != null || keyDoc.status == "voted"
            var resolvedDeviceHash = keyDoc.deviceHash
            var resolvedResetPending = keyDoc.resetPending
            if (hasVoted) {
                val isResetPending = keyDoc.resetPending || (claimSnap?.getBoolean("resetPending") == true)
                if (isResetPending) {
                    val rebindResult = invokeBindDeviceAfterReset(electionId, keyDoc.keyHash, myDeviceHash)
                    if (rebindResult.isFailure) {
                        val err = rebindResult.exceptionOrNull()
                        if (err is DeviceLockConflictException) {
                            return Result.success(
                                BoothContextResponse(
                                    ok = false,
                                    code = CODE_DEVICE_LOCKED_OTHER_VOTER,
                                    message = err.message ?: MSG_DEVICE_LOCKED_OTHER_VOTER
                                )
                            )
                        }
                        return Result.failure(
                            err ?: IllegalStateException("Unable to bind replacement device.")
                        )
                    }
                    resolvedDeviceHash = myDeviceHash
                    resolvedResetPending = false
                } else {
                    val boundDeviceHash = keyDoc.deviceHash?.takeIf { it.isNotBlank() }
                        ?: claimSnap?.getString("deviceHash")
                    if (boundDeviceHash != myDeviceHash) {
                        return Result.success(
                            BoothContextResponse(
                                ok = false,
                                code = CODE_VOTED_OTHER_DEVICE,
                                message = MSG_VOTED_OTHER_DEVICE
                            )
                        )
                    }
                }
                localLockWriter(electionId, uid)
            }
            val effectiveStatus = if (hasVoted) "voted" else keyDoc.status

            val visibleStatuses = listOf("active", "closed")
            currentPath = "elections/$electionId/teams"
            currentOp = OperationType.LIST
            val teamsSnap = db.collection("elections").document(electionId)
                .collection("teams")
                .whereEqualTo("electionId", electionId)
                .whereIn("electionStatus", visibleStatuses)
                .get()
                .await()

            currentPath = "elections/$electionId/positions"
            currentOp = OperationType.LIST
            val positionsSnap = db.collection("elections").document(electionId)
                .collection("positions")
                .whereEqualTo("electionId", electionId)
                .whereIn("electionStatus", visibleStatuses)
                .get()
                .await()

            currentPath = "elections/$electionId/candidates"
            currentOp = OperationType.LIST
            val candidatesSnap = db.collection("elections").document(electionId)
                .collection("candidates")
                .whereEqualTo("electionId", electionId)
                .whereIn("electionStatus", visibleStatuses)
                .get()
                .await()

            val teams = teamsSnap.toObjects(TeamDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                .sortedBy { it.sortOrder }
                .map {
                    TeamInfo(
                        id = it.id,
                        name = it.name,
                        shortCode = it.shortCode,
                        colorHex = it.colorHex,
                        tagline = it.tagline
                    )
                }
            val teamsById = teams.associateBy { it.id }

            val candidatesByPos = candidatesSnap
                .toObjects(CandidateDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                .sortedBy { it.sortOrder }
                .map { cand ->
                    cand.positionId to CandidateInfo(
                        id = cand.id,
                        fullName = cand.fullName,
                        platformSummary = cand.platformSummary,
                        sortOrder = cand.sortOrder.toInt(),
                        team = cand.teamId?.let { teamsById[it] }
                    )
                }
                .groupBy({ it.first }, { it.second })

            val positions = positionsSnap
                .toObjects(PositionDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                .sortedBy { it.sortOrder }
                .map { pos ->
                    PositionInfo(
                        id = pos.id,
                        title = pos.title,
                        description = pos.description,
                        maxWinners = pos.maxWinners.toInt(),
                        sortOrder = pos.sortOrder.toInt(),
                        candidates = candidatesByPos[pos.id].orEmpty()
                    )
                }

            if (BuildConfig.DEBUG) {
                Log.d(
                    "VoterAuth",
                    "Loaded booth context election=$electionId status=$effectiveStatus positions=${positions.size}"
                )
            }

            val serverNowTs = serverTimeProvider()?.let { Timestamp(Date(it)) } ?: Timestamp.now()
            val electionInfo = electionDoc.toElectionInfo(serverNowTs.toDate().time)
            val voterInfo = VoterStatusInfo(
                keyHash = keyDoc.keyHash,
                keyPrefix = keyDoc.keyPrefix,
                labelOrGroup = keyDoc.labelOrGroup,
                status = effectiveStatus,
                votedAt = keyDoc.votedAt.toIsoStringOrNull(),
                receiptCode = keyDoc.receiptCode,
                deviceHash = resolvedDeviceHash,
                resetPending = resolvedResetPending,
                expiresAt = keyDoc.expiresAt.toIsoStringOrNull()
            )

            Result.success(
                BoothContextResponse(
                    ok = true,
                    serverNow = serverNowTs.toIsoString(),
                    voter = voterInfo,
                    election = electionInfo,
                    teams = teams,
                    positions = positions
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, currentOp, currentPath)
            val friendly = when ((e as? FirebaseFirestoreException)?.code) {
                FirebaseFirestoreException.Code.PERMISSION_DENIED ->
                    "Firestore permission denied loading booth at $currentPath."
                else -> e.localizedMessage ?: "Unable to load ballot booth."
            }
            Result.failure(IllegalStateException(friendly, e))
        }
    }

    suspend fun castRankedBallot(
        keyHash: String,
        election: ElectionInfo,
        submissions: List<BallotPositionSubmission>
    ): Result<CastBallotResponse> {
        val claimId = "${election.id}_${auth.currentUser?.uid.orEmpty()}"
        val ballotPath = "ballot_submissions/$claimId"
        return try {
            val uid = requireUserId()
            require(keyHash.isNotBlank()) { "Voter pass hash is missing." }
            require(submissions.isNotEmpty()) { "Ballot must contain at least one position." }

            val myDeviceHash = deviceHashProvider()

            val electionSnap = db.collection("elections").document(election.id).get(Source.SERVER).await()
            val freshElection = electionSnap.toObject(
                ElectionDoc::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ) ?: return Result.success(
                CastBallotResponse(ok = false, message = "Election record could not be loaded.")
            )

            val endsAtTs = freshElection.endsAt ?: election.endsAtTimestamp
                ?: return Result.success(
                    CastBallotResponse(ok = false, message = "Election deadline is not configured.")
                )

            if (freshElection.status != "active") {
                return Result.success(
                    CastBallotResponse(
                        ok = false,
                        code = "POLLS_NOT_ACTIVE",
                        message = "Polls are currently ${freshElection.status}."
                    )
                )
            }

            // Fast pre-check so duplicate Google account votes surface cleanly
            val existingClaim = db.collection("vote_claims").document("${election.id}_$uid").get(Source.SERVER).await()
            if (existingClaim.exists()) {
                val boundDeviceHash = existingClaim.getString("deviceHash")
                if (boundDeviceHash != myDeviceHash) {
                    return Result.success(
                        CastBallotResponse(
                            ok = false,
                            code = CODE_VOTED_OTHER_DEVICE,
                            message = MSG_VOTED_OTHER_DEVICE
                        )
                    )
                }
                val existingKey = db.collection("voter_keys").document(keyHash).get(Source.SERVER).await()
                    .toObject(VoterKeyDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                localLockWriter(election.id, uid)
                return Result.success(
                    CastBallotResponse(
                        ok = false,
                        code = "ALREADY_VOTED",
                        message = "A ballot has already been recorded for this account.",
                        receiptCode = existingKey?.receiptCode,
                        votedAt = existingKey?.votedAt.toIsoStringOrNull(),
                        endsAt = endsAtTs.toIsoString()
                    )
                )
            }

            val existingDeviceLock = db.collection("device_locks").document("${election.id}_$myDeviceHash").get(Source.SERVER).await()
            if (existingDeviceLock.exists()) {
                val lockedUid = existingDeviceLock.getString("uid")
                if (!lockedUid.isNullOrBlank() && lockedUid != uid) {
                    localLockWriter(election.id, lockedUid)
                    return Result.success(
                        CastBallotResponse(
                            ok = false,
                            code = CODE_DEVICE_LOCKED_OTHER_VOTER,
                            message = MSG_DEVICE_LOCKED_OTHER_VOTER
                        )
                    )
                }
            }

            val receiptCode = generateReceiptCode()
            val logId = "log_${UUID.randomUUID().toString().replace("-", "").take(20)}"
            val docId = "${election.id}_$uid"
            val lockId = "${election.id}_$myDeviceHash"
            val entriesPayload = submissions.map { sub ->
                mapOf(
                    "positionId" to sub.positionId,
                    "abstain" to sub.isAbstain,
                    "rankedCandidateIds" to sub.rankedCandidateIds
                )
            }

            val voterEmail = auth.currentUser?.email?.takeIf { it.isNotBlank() }?.take(200)
            val voterName = auth.currentUser?.displayName?.takeIf { it.isNotBlank() }?.take(200)
            val resultsWindowMinutes = freshElection.resultsWindowMinutes
                .takeIf { it in 10L..525600L } ?: 1440L
            val holdUntilTs = Timestamp(
                endsAtTs.seconds + resultsWindowMinutes * 60L,
                endsAtTs.nanoseconds
            )

            // Atomic 6-write batch: vote_claims + device_locks + device_holds + ballot_submissions + voter_keys + audit_logs
            db.runBatch { batch ->
                batch.set(
                    db.collection("vote_claims").document(docId),
                    mapOf(
                        "electionId" to election.id,
                        "uid" to uid,
                        "keyHash" to keyHash,
                        "deviceHash" to myDeviceHash,
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                )
                batch.set(
                    db.collection("device_locks").document(lockId),
                    mapOf(
                        "electionId" to election.id,
                        "uid" to uid,
                        "keyHash" to keyHash,
                        "deviceHash" to myDeviceHash,
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                )
                batch.set(
                    db.collection("device_holds").document(myDeviceHash),
                    mapOf(
                        "uid" to uid,
                        "electionId" to election.id,
                        "holdUntil" to holdUntilTs,
                        "active" to true,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
                batch.set(
                    db.collection("ballot_submissions").document(docId),
                    mapOf(
                        "electionId" to election.id,
                        "unlocksAt" to endsAtTs,
                        "entries" to entriesPayload,
                        "submittedAt" to FieldValue.serverTimestamp()
                    )
                )
                batch.update(
                    db.collection("voter_keys").document(keyHash),
                    buildMap {
                        put("status", "voted")
                        put("scannedByUid", uid)
                        put("votedAt", FieldValue.serverTimestamp())
                        put("receiptCode", receiptCode)
                        put("deviceHash", myDeviceHash)
                        if (voterEmail != null) put("voterEmail", voterEmail)
                        if (voterName != null) put("voterName", voterName)
                        put("updatedAt", FieldValue.serverTimestamp())
                    }
                )
                batch.set(
                    db.collection("audit_logs").document(logId),
                    mapOf(
                        "electionId" to election.id,
                        "actorType" to "voter",
                        "actorUid" to uid,
                        "eventType" to "BALLOT_CAST",
                        "details" to mapOf(
                            "receiptCode" to receiptCode,
                            "deviceHashPrefix" to myDeviceHash.take(12)
                        ),
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                )
            }.await()

            localLockWriter(election.id, uid)

            Result.success(
                CastBallotResponse(
                    ok = true,
                    receiptCode = receiptCode,
                    votedAt = Timestamp.now().toIsoString(),
                    endsAt = endsAtTs.toIsoString()
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, ballotPath)
            val friendly = when ((e as? FirebaseFirestoreException)?.code) {
                FirebaseFirestoreException.Code.PERMISSION_DENIED ->
                    "Ballot submission rejected (device or voter already locked, voting window closed, or revoked pass)."
                FirebaseFirestoreException.Code.UNAVAILABLE ->
                    "Network unavailable. Connect to the internet to submit your ballot."
                else -> e.localizedMessage ?: "Unable to record ballot."
            }
            Result.failure(IllegalStateException(friendly, e))
        }
    }

    suspend fun endResultsEarly(electionId: String, trigger: String = "manual"): Result<Unit> {
        val uid = requireUserId()
        val myDeviceHash = deviceHashProvider()
        val claimId = "${electionId}_$uid"
        val logId = "log_${UUID.randomUUID().toString().replace("-", "").take(20)}"
        return try {
            val existingClaim = db.collection("vote_claims")
                .whereEqualTo("uid", uid)
                .get(Source.SERVER)
                .await()
                .documents
                .firstOrNull { it.getString("electionId") == electionId }
            val shouldStampClaim = existingClaim != null && existingClaim.getTimestamp("resultsEndedAt") == null

            val holdSnap = db.collection("device_holds")
                .document(myDeviceHash)
                .get(Source.SERVER)
                .await()
            val shouldReleaseHold = holdSnap.exists() &&
                holdSnap.getString("uid") == uid &&
                holdSnap.getBoolean("active") == true

            db.runBatch { batch ->
                if (shouldStampClaim) {
                    batch.update(
                        db.collection("vote_claims").document(claimId),
                        mapOf("resultsEndedAt" to FieldValue.serverTimestamp())
                    )
                }
                if (shouldReleaseHold) {
                    batch.update(
                        db.collection("device_holds").document(myDeviceHash),
                        mapOf(
                            "active" to false,
                            "updatedAt" to FieldValue.serverTimestamp()
                        )
                    )
                }
                batch.set(
                    db.collection("audit_logs").document(logId),
                    mapOf(
                        "electionId" to electionId,
                        "actorType" to "voter",
                        "actorUid" to uid,
                        "eventType" to "results_ended_early",
                        "details" to mapOf(
                            "electionId" to electionId,
                            "trigger" to trigger,
                            "holdReleased" to shouldReleaseHold,
                            "deviceHashPrefix" to myDeviceHash.take(12)
                        ),
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                )
            }.await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, "device_holds/$myDeviceHash")
            Result.failure(e)
        }
    }

    suspend fun fetchOfficialResults(electionId: String): Result<OfficialResultsResponse> {
        val path = "elections/$electionId"
        return try {
            requireUserId()
            val electionSnap = try {
                db.collection("elections").document(electionId).get(Source.SERVER).await()
            } catch (_: Exception) {
                db.collection("elections").document(electionId).get().await()
            }
            val electionDoc = electionSnap.toObject(
                ElectionDoc::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ) ?: return Result.success(
                OfficialResultsResponse(ok = false, message = "Election not found.")
            )

            val serverNowMs = serverTimeProvider() ?: System.currentTimeMillis()
            val serverNowTs = Timestamp(Date(serverNowMs))
            val electionInfo = electionDoc.toElectionInfo(serverNowMs)
            val endsAtMs = electionDoc.endsAt?.toDate()?.time
            val shouldBeUnlocked = electionDoc.status == "closed" || (endsAtMs != null && serverNowMs >= endsAtMs)

            if (!shouldBeUnlocked) {
                return Result.success(
                    OfficialResultsResponse(
                        ok = true,
                        unlocked = false,
                        serverNow = serverNowTs.toIsoString(),
                        endsAt = electionInfo.endsAt,
                        electionTitle = electionInfo.title,
                        election = electionInfo
                    )
                )
            }

            val submissionsSnap = try {
                db.collection("ballot_submissions")
                    .whereEqualTo("electionId", electionId)
                    .whereLessThanOrEqualTo("unlocksAt", serverNowTs)
                    .get()
                    .await()
            } catch (e: FirebaseFirestoreException) {
                if (e.code == FirebaseFirestoreException.Code.PERMISSION_DENIED) {
                    try {
                        val skewedNow = Timestamp(Date(serverNowMs - 5000L))
                        db.collection("ballot_submissions")
                            .whereEqualTo("electionId", electionId)
                            .whereLessThanOrEqualTo("unlocksAt", skewedNow)
                            .get()
                            .await()
                    } catch (retryEx: FirebaseFirestoreException) {
                        if (retryEx.code == FirebaseFirestoreException.Code.PERMISSION_DENIED) {
                            return Result.success(
                                OfficialResultsResponse(
                                    ok = true,
                                    unlocked = false,
                                    serverNow = serverNowTs.toIsoString(),
                                    endsAt = electionInfo.endsAt,
                                    electionTitle = electionInfo.title,
                                    election = electionInfo
                                )
                            )
                        }
                        throw retryEx
                    }
                } else {
                    throw e
                }
            }

            val submissions = submissionsSnap.toObjects(
                BallotSubmissionDoc::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            )

            val visibleStatuses = listOf("active", "closed")
            val teams = db.collection("elections").document(electionId)
                .collection("teams")
                .whereEqualTo("electionId", electionId)
                .whereIn("electionStatus", visibleStatuses)
                .get()
                .await()
                .toObjects(TeamDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                .sortedBy { it.sortOrder }
                .map {
                    TeamInfo(
                        id = it.id,
                        name = it.name,
                        shortCode = it.shortCode,
                        colorHex = it.colorHex,
                        tagline = it.tagline
                    )
                }
            val teamsById = teams.associateBy { it.id }

            val candidatesByPos = db.collection("elections").document(electionId)
                .collection("candidates")
                .whereEqualTo("electionId", electionId)
                .whereIn("electionStatus", visibleStatuses)
                .get()
                .await()
                .toObjects(CandidateDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                .sortedBy { it.sortOrder }
                .map { cand ->
                    cand.positionId to CandidateInfo(
                        id = cand.id,
                        fullName = cand.fullName,
                        platformSummary = cand.platformSummary,
                        sortOrder = cand.sortOrder.toInt(),
                        team = cand.teamId?.let { teamsById[it] }
                    )
                }
                .groupBy({ it.first }, { it.second })

            val positions = db.collection("elections").document(electionId)
                .collection("positions")
                .whereEqualTo("electionId", electionId)
                .whereIn("electionStatus", visibleStatuses)
                .get()
                .await()
                .toObjects(PositionDoc::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                .sortedBy { it.sortOrder }
                .map { pos ->
                    PositionInfo(
                        id = pos.id,
                        title = pos.title,
                        description = pos.description,
                        maxWinners = pos.maxWinners.toInt(),
                        sortOrder = pos.sortOrder.toInt(),
                        candidates = candidatesByPos[pos.id].orEmpty()
                    )
                }

            val (positionResults, teamStandings) = withContext(Dispatchers.Default) {
                val allEntriesByPos = submissions
                    .flatMap { sub -> sub.entries.distinctBy { it.positionId } }
                    .groupBy { it.positionId }

                val computedPositions = positions.map { pos ->
                    BotoMathEngine.computePositionResults(
                        position = pos,
                        positionEntries = allEntriesByPos[pos.id].orEmpty(),
                        weights = electionInfo.weights
                    )
                }

                val computedTeams = BotoMathEngine.computeTeamStandings(teams, computedPositions)
                computedPositions to computedTeams
            }
            val ballotsCast = submissions.size

            Result.success(
                OfficialResultsResponse(
                    ok = true,
                    unlocked = true,
                    serverNow = serverNowTs.toIsoString(),
                    endsAt = electionInfo.endsAt,
                    electionTitle = electionInfo.title,
                    election = electionInfo,
                    overview = ResultsOverview(
                        totalEligibleKeys = ballotsCast,
                        scannedKeys = 0,
                        ballotsCast = ballotsCast,
                        turnoutPercent = if (ballotsCast > 0) 100.0 else 0.0
                    ),
                    teamStandings = teamStandings,
                    positions = positionResults
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.GET, path)
            Result.failure(e)
        }
    }

    private suspend fun invokeBindDeviceAfterReset(
        electionId: String,
        keyHash: String,
        deviceHash: String
    ): Result<Unit> {
        rebindDeviceCaller?.let { return it(electionId, deviceHash) }
        return callBindDeviceAfterReset(electionId, keyHash, deviceHash)
    }

    private suspend fun callBindDeviceAfterReset(
        electionId: String,
        keyHashParam: String,
        deviceHash: String
    ): Result<Unit> {
        val uid = auth.currentUser?.uid
            ?: return Result.failure(IllegalStateException("Please sign in to bind your replacement device."))
        val lockId = "${electionId}_$deviceHash"
        val claimId = "${electionId}_$uid"
        val currentPath = "device_locks/$lockId (rebind batch)"

        return try {
            val existingLock = db.collection("device_locks").document(lockId).get(Source.SERVER).await()
            if (existingLock.exists()) {
                val lockedUid = existingLock.getString("uid")
                if (!lockedUid.isNullOrBlank() && lockedUid != uid) {
                    localLockWriter(electionId, lockedUid)
                    return Result.failure(DeviceLockConflictException(MSG_DEVICE_LOCKED_OTHER_VOTER))
                }
            }

            val resolvedKeyHash = keyHashParam.takeIf { it.isNotBlank() }
                ?: db.collection("vote_claims").document(claimId).get(Source.SERVER).await()
                    .getString("keyHash")
                    .orEmpty()
            if (resolvedKeyHash.isBlank()) {
                return Result.failure(
                    IllegalStateException("Voter pass record is missing for replacement device binding.")
                )
            }

            val logId = "log_${UUID.randomUUID().toString().replace("-", "").take(20)}"
            db.runBatch { batch ->
                batch.set(
                    db.collection("device_locks").document(lockId),
                    mapOf(
                        "electionId" to electionId,
                        "uid" to uid,
                        "keyHash" to resolvedKeyHash,
                        "deviceHash" to deviceHash,
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                )
                batch.update(
                    db.collection("voter_keys").document(resolvedKeyHash),
                    mapOf(
                        "deviceHash" to deviceHash,
                        "resetPending" to false,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
                batch.update(
                    db.collection("vote_claims").document(claimId),
                    mapOf(
                        "deviceHash" to deviceHash,
                        "resetPending" to false
                    )
                )
                batch.set(
                    db.collection("audit_logs").document(logId),
                    mapOf(
                        "electionId" to electionId,
                        "actorType" to "voter",
                        "actorUid" to uid,
                        "eventType" to "device_rebound_after_reset",
                        "details" to mapOf(
                            "action" to "device_rebound_after_reset",
                            "electionId" to electionId,
                            "voterUid" to uid,
                            "newDeviceHashPrefix" to deviceHash.take(8)
                        ),
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                )
            }.await()

            Log.d("VoterAuth", "Bound replacement device via atomic Spark batch")
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, currentPath)
            val fbEx = e as? FirebaseFirestoreException
            if (fbEx?.code == FirebaseFirestoreException.Code.PERMISSION_DENIED) {
                val conflictUid = runCatching {
                    db.collection("device_locks").document(lockId).get(Source.SERVER).await().getString("uid")
                }.getOrNull()
                if (!conflictUid.isNullOrBlank() && conflictUid != uid) {
                    localLockWriter(electionId, conflictUid)
                    return Result.failure(DeviceLockConflictException(MSG_DEVICE_LOCKED_OTHER_VOTER))
                }
            }
            val friendly = when (fbEx?.code) {
                FirebaseFirestoreException.Code.UNAVAILABLE ->
                    "Unable to reach server to bind replacement device. Connect to the internet and retry."
                FirebaseFirestoreException.Code.PERMISSION_DENIED ->
                    "Replacement device binding was rejected by server security rules. Verify your device reset is still pending."
                else -> e.localizedMessage ?: "Unable to bind replacement device."
            }
            Result.failure(IllegalStateException(friendly, e))
        }
    }

    private fun generateReceiptCode(): String {
        val alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        val sb = StringBuilder("RCPT-")
        repeat(8) {
            sb.append(alphabet[random.nextInt(alphabet.length)])
        }
        return sb.toString()
    }

    class DeviceLockConflictException(message: String) : IllegalStateException(message)

    companion object {
        const val CODE_VOTED_OTHER_DEVICE = "VOTED_OTHER_DEVICE"
        const val CODE_DEVICE_LOCKED_OTHER_VOTER = "DEVICE_LOCKED_OTHER_VOTER"
        const val CODE_DEVICE_HOLD_OTHER_VOTER = "DEVICE_HOLD_OTHER_VOTER"
        const val MSG_VOTED_OTHER_DEVICE = "This voter has already voted on another device."
        const val MSG_DEVICE_LOCKED_OTHER_VOTER =
            "This device has already been used to record a ballot by another voter in this election."
        const val MSG_DEVICE_HOLD_OTHER_VOTER =
            "This device is holding results for another voter."

        suspend fun fetchAuthoritativeServerTimeMs(): Long? = withContext(Dispatchers.IO) {
            var connection: HttpURLConnection? = null
            try {
                connection = (URL("https://firestore.googleapis.com/").openConnection() as HttpURLConnection).apply {
                    requestMethod = "HEAD"
                    connectTimeout = 5_000
                    readTimeout = 5_000
                    useCaches = false
                }
                connection.connect()
                val dateMs = connection.date
                if (dateMs > 0L) dateMs else null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w("VoterAuth", "Failed to fetch authoritative server time: ${e.message}")
                null
            } finally {
                connection?.disconnect()
            }
        }

        fun normalizeAndHashKey(rawInput: String): String {
            val cleaned = rawInput.trim()
                .removePrefix("BOTO1:")
                .removePrefix("boto1:")
                .trim()
                .uppercase(Locale.US)
            if (cleaned.length < 8) return ""
            val digest = MessageDigest.getInstance("SHA-256").digest(cleaned.toByteArray(Charsets.UTF_8))
            return digest.joinToString("") { "%02x".format(it) }
        }
    }
}

private fun ElectionDoc.toElectionInfo(nowMs: Long = System.currentTimeMillis()): ElectionInfo {
    val endsIso = endsAt.toIsoStringOrNull().orEmpty()
    val endsMs = endsAt?.toDate()?.time
    val unlocked = status == "closed" || (endsMs != null && nowMs >= endsMs)
    return ElectionInfo(
        id = id,
        title = title,
        description = description,
        status = status,
        startsAt = startsAt.toIsoStringOrNull().orEmpty(),
        endsAt = endsIso,
        endsAtTimestamp = endsAt,
        resultsWindowMinutes = resultsWindowMinutes.takeIf { it in 10L..525600L } ?: 1440L,
        resultsUnlocked = unlocked,
        weights = BotoWeights(
            mss = weightMss,
            cs = weightCs,
            pss = weightPss,
            wcs = weightWcs,
            wri = weightWri
        )
    )
}

private fun Timestamp?.toIsoStringOrNull(): String? = this?.toIsoString()

private fun Timestamp.toIsoString(): String {
    val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }
    return sdf.format(this.toDate())
}
