package com.example.ui.screens

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.mlkit.vision.MlKitAnalyzer
import androidx.camera.view.CameraController
import androidx.camera.view.LifecycleCameraController
import androidx.camera.view.PreviewView
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.AddPhotoAlternate
import androidx.compose.material.icons.outlined.CameraAlt
import androidx.compose.material.icons.outlined.FlashOff
import androidx.compose.material.icons.outlined.FlashOn
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.example.R
import com.example.ui.VoterUiState
import com.example.ui.components.BotoErrorBanner
import com.example.ui.components.BotoFloatingHeader
import com.example.ui.components.BotoPrimaryButton
import com.example.ui.components.BotoSectionCard
import com.example.ui.components.BotoTonalIconButton
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.BotoSpacing
import com.example.ui.theme.MonoFontFamily
import com.example.ui.theme.ScannerBackdrop
import com.example.ui.theme.ScannerOverlayInk
import com.example.ui.util.maskEmailForDisplay
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun AuthScreen(
    state: VoterUiState,
    onManualKeyChanged: (String) -> Unit,
    onSubmitVoterKey: (key: String, source: String) -> Unit,
    onVerifyDeviceHold: () -> Unit,
    onSignOutGoogle: () -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val coroutineScope = rememberCoroutineScope()
    val qrNotFoundMessage = stringResource(R.string.auth_upload_qr_not_found)
    val qrReadErrorMessage = stringResource(R.string.auth_upload_qr_read_error)

    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        )
    }
    var permissionRequested by remember { mutableStateOf(false) }
    var isDecodingQrImage by remember { mutableStateOf(false) }
    var uploadQrError by remember { mutableStateOf<String?>(null) }
    var pendingUploadedQrKey by remember { mutableStateOf<String?>(null) }

    val permissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermission = granted
    }

    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        uploadQrError = null
        isDecodingQrImage = true
        coroutineScope.launch {
            val inputImageResult = withContext(Dispatchers.IO) {
                runCatching { InputImage.fromFilePath(context, uri) }
            }
            val inputImage = inputImageResult.getOrNull()
            if (inputImage == null) {
                isDecodingQrImage = false
                uploadQrError = qrReadErrorMessage
                return@launch
            }
            val options = BarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
                .build()
            val scanner = BarcodeScanning.getClient(options)
            scanner.process(inputImage)
                .addOnSuccessListener { barcodes ->
                    val rawValue = barcodes.firstOrNull { !it.rawValue.isNullOrBlank() }?.rawValue
                    if (!rawValue.isNullOrBlank()) {
                        uploadQrError = null
                        pendingUploadedQrKey = rawValue
                    } else {
                        uploadQrError = qrNotFoundMessage
                    }
                }
                .addOnFailureListener {
                    uploadQrError = qrReadErrorMessage
                }
                .addOnCompleteListener {
                    isDecodingQrImage = false
                    runCatching { scanner.close() }
                }
        }
    }

    val launchUploadQrPicker = {
        if (!isDecodingQrImage && !state.isAuthenticating && state.isDeviceHoldVerifiedClear) {
            uploadQrError = null
            photoPickerLauncher.launch(
                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
            )
        }
    }

    // Auto-submit decoded uploaded QR once ON_RESUME device-hold verification completes
    LaunchedEffect(pendingUploadedQrKey, state.isDeviceHoldVerifiedClear, state.isAuthenticating) {
        val queuedKey = pendingUploadedQrKey
        if (!queuedKey.isNullOrBlank() && state.isDeviceHoldVerifiedClear && !state.isAuthenticating) {
            pendingUploadedQrKey = null
            onSubmitVoterKey(queuedKey, "qr")
        }
    }

    // Re-verify server device hold and camera permission whenever returning to the scanner screen
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                hasCameraPermission = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.CAMERA
                ) == PackageManager.PERMISSION_GRANTED
                onVerifyDeviceHold()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    // Never request camera permission until the server device hold check has passed
    LaunchedEffect(state.isDeviceHoldVerifiedClear) {
        if (state.isDeviceHoldVerifiedClear && !hasCameraPermission && !permissionRequested) {
            permissionRequested = true
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    var floatingHeaderHeightPx by remember { mutableIntStateOf(0) }
    val density = LocalDensity.current
    val headerOffsetDp = with(density) { floatingHeaderHeightPx.toDp() }
        .coerceAtLeast(BotoDimens.FloatingHeaderFallbackOffset)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        BoxWithConstraints(
            modifier = Modifier
                .fillMaxSize()
                .navigationBarsPadding()
                .imePadding()
        ) {
            val scannerHeight = if (maxHeight < 520.dp) {
                BotoDimens.ScannerMinHeight
            } else {
                (maxHeight * 0.36f).coerceIn(
                    BotoDimens.ScannerMinHeight,
                    BotoDimens.ScannerMaxHeight
                )
            }

            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(
                        start = BotoSpacing.Medium,
                        end = BotoSpacing.Medium,
                        top = headerOffsetDp + BotoSpacing.Small,
                        bottom = BotoSpacing.Large
                    ),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .widthIn(max = BotoDimens.MaxFormWidth),
                    verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
                ) {
                    Text(
                        text = stringResource(R.string.auth_subtitle),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 2.dp)
                    )

                    // Precision QR Code Scanner Viewfinder
                    Surface(
                        modifier = if (hasCameraPermission && state.isDeviceHoldVerifiedClear) {
                            Modifier
                                .fillMaxWidth()
                                .height(scannerHeight)
                        } else {
                            Modifier
                                .fillMaxWidth()
                                .heightIn(min = scannerHeight)
                        },
                        shape = MaterialTheme.shapes.large,
                        color = ScannerBackdrop,
                        border = BorderStroke(
                            BotoDimens.BorderThin,
                            MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f)
                        )
                    ) {
                        if (!state.isDeviceHoldVerifiedClear) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(BotoSpacing.Large),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(
                                    BotoSpacing.Medium,
                                    Alignment.CenterVertically
                                )
                            ) {
                                CircularProgressIndicator(
                                    strokeWidth = BotoDimens.BorderSelected,
                                    color = ScannerOverlayInk
                                )
                                Text(
                                    text = stringResource(R.string.session_verifying),
                                    style = MaterialTheme.typography.labelMedium,
                                    color = ScannerOverlayInk.copy(alpha = 0.85f),
                                    textAlign = TextAlign.Center
                                )
                            }
                        } else if (hasCameraPermission) {
                            QrScannerViewport(
                                isBusy = state.isAuthenticating,
                                isDecodingQrImage = isDecodingQrImage,
                                authError = state.authError,
                                onQrDetected = { qrValue ->
                                    uploadQrError = null
                                    onSubmitVoterKey(qrValue, "qr")
                                },
                                onUploadQrClick = launchUploadQrPicker
                            )
                        } else {
                            Box(modifier = Modifier.fillMaxWidth()) {
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(BotoSpacing.Large),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(
                                        BotoSpacing.Medium,
                                        Alignment.CenterVertically
                                    )
                                ) {
                                    Surface(
                                        shape = CircleShape,
                                        color = ScannerOverlayInk.copy(alpha = 0.1f),
                                        border = BorderStroke(
                                            BotoDimens.BorderThin,
                                            ScannerOverlayInk.copy(alpha = 0.2f)
                                        ),
                                        modifier = Modifier.size(BotoDimens.AvatarBadgeSize)
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(
                                                imageVector = Icons.Outlined.CameraAlt,
                                                contentDescription = null,
                                                tint = ScannerOverlayInk.copy(alpha = 0.9f),
                                                modifier = Modifier.size(BotoDimens.IconLarge)
                                            )
                                        }
                                    }
                                    Text(
                                        text = stringResource(R.string.auth_camera_permission_needed),
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = ScannerOverlayInk.copy(alpha = 0.85f),
                                        textAlign = TextAlign.Center
                                    )
                                    OutlinedButton(
                                        onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                                        shape = MaterialTheme.shapes.medium,
                                        border = BorderStroke(
                                            BotoDimens.BorderThin,
                                            ScannerOverlayInk.copy(alpha = 0.45f)
                                        ),
                                        contentPadding = PaddingValues(
                                            horizontal = BotoSpacing.Large,
                                            vertical = BotoDimens.ButtonVerticalPadding
                                        ),
                                        modifier = Modifier
                                            .defaultMinSize(minHeight = BotoDimens.ButtonMinHeight)
                                            .testTag("grant_camera_button")
                                    ) {
                                        Text(
                                            text = stringResource(R.string.auth_grant_camera),
                                            style = MaterialTheme.typography.labelLarge,
                                            color = ScannerOverlayInk,
                                            textAlign = TextAlign.Center
                                        )
                                    }
                                    OutlinedButton(
                                        onClick = launchUploadQrPicker,
                                        enabled = !isDecodingQrImage && !state.isAuthenticating,
                                        shape = MaterialTheme.shapes.medium,
                                        border = BorderStroke(
                                            BotoDimens.BorderThin,
                                            ScannerOverlayInk.copy(alpha = 0.35f)
                                        ),
                                        contentPadding = PaddingValues(
                                            horizontal = BotoSpacing.Large,
                                            vertical = BotoDimens.ButtonVerticalPadding
                                        ),
                                        modifier = Modifier
                                            .defaultMinSize(minHeight = BotoDimens.ButtonMinHeight)
                                            .testTag("fallback_upload_qr_button")
                                    ) {
                                        if (isDecodingQrImage) {
                                            CircularProgressIndicator(
                                                strokeWidth = 2.dp,
                                                color = ScannerOverlayInk,
                                                modifier = Modifier.size(BotoDimens.IconMedium)
                                            )
                                        } else {
                                            Icon(
                                                imageVector = Icons.Outlined.AddPhotoAlternate,
                                                contentDescription = null,
                                                tint = ScannerOverlayInk,
                                                modifier = Modifier.size(BotoDimens.IconMedium)
                                            )
                                        }
                                        Spacer(modifier = Modifier.size(BotoSpacing.Small))
                                        Text(
                                            text = if (isDecodingQrImage) {
                                                stringResource(R.string.auth_decoding_qr_image)
                                            } else {
                                                stringResource(R.string.auth_upload_qr_button)
                                            },
                                            style = MaterialTheme.typography.labelLarge,
                                            color = ScannerOverlayInk,
                                            textAlign = TextAlign.Center
                                        )
                                    }
                                    if (permissionRequested) {
                                        TextButton(
                                            onClick = {
                                                val intent = Intent(
                                                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                                    Uri.fromParts("package", context.packageName, null)
                                                ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                                                runCatching { context.startActivity(intent) }
                                            },
                                            modifier = Modifier
                                                .defaultMinSize(minHeight = BotoDimens.TouchTargetMin)
                                                .testTag("open_camera_settings_button")
                                        ) {
                                            Text(
                                                text = stringResource(R.string.auth_open_settings),
                                                style = MaterialTheme.typography.labelMedium,
                                                color = ScannerOverlayInk.copy(alpha = 0.85f)
                                            )
                                        }
                                    }
                                }

                                UploadQrCircleButton(
                                    isDecoding = isDecodingQrImage,
                                    enabled = !isDecodingQrImage && !state.isAuthenticating,
                                    onClick = launchUploadQrPicker,
                                    modifier = Modifier
                                        .align(Alignment.TopEnd)
                                        .padding(10.dp)
                                )
                            }
                        }
                    }

                    // Minimalist OR Divider
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
                    ) {
                        HorizontalDivider(
                            modifier = Modifier.weight(1f),
                            color = MaterialTheme.colorScheme.outline.copy(alpha = 0.7f)
                        )
                        Text(
                            text = stringResource(R.string.auth_or_divider),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        HorizontalDivider(
                            modifier = Modifier.weight(1f),
                            color = MaterialTheme.colorScheme.outline.copy(alpha = 0.7f)
                        )
                    }

                    // Manual Voter Key Input Card
                    BotoSectionCard(
                        contentPadding = PaddingValues(BotoSpacing.Medium)
                    ) {
                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
                        ) {
                            OutlinedTextField(
                                value = state.manualKeyInput,
                                onValueChange = {
                                    uploadQrError = null
                                    onManualKeyChanged(it)
                                },
                                label = { Text(stringResource(R.string.auth_manual_key_label)) },
                                placeholder = {
                                    Text(
                                        text = stringResource(R.string.auth_manual_key_placeholder),
                                        fontFamily = MonoFontFamily,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.65f)
                                    )
                                },
                                leadingIcon = {
                                    Icon(
                                        imageVector = Icons.Outlined.Key,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.size(BotoDimens.IconMedium)
                                    )
                                },
                                singleLine = true,
                                enabled = !state.isAuthenticating && state.isDeviceHoldVerifiedClear,
                                shape = MaterialTheme.shapes.medium,
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedBorderColor = MaterialTheme.colorScheme.primary,
                                    unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant,
                                    focusedContainerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f),
                                    unfocusedContainerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.25f)
                                ),
                                textStyle = MaterialTheme.typography.bodyLarge.copy(
                                    fontFamily = MonoFontFamily,
                                    fontWeight = FontWeight.Medium
                                ),
                                keyboardOptions = KeyboardOptions(
                                    capitalization = KeyboardCapitalization.Characters,
                                    imeAction = ImeAction.Done
                                ),
                                keyboardActions = KeyboardActions(
                                    onDone = {
                                        uploadQrError = null
                                        onSubmitVoterKey(state.manualKeyInput, "manual")
                                    }
                                ),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("manual_voter_key_input")
                            )

                            val displayedAuthError = uploadQrError ?: state.authError
                            AnimatedVisibility(visible = displayedAuthError != null) {
                                BotoErrorBanner(message = displayedAuthError.orEmpty())
                            }

                            BotoPrimaryButton(
                                text = stringResource(R.string.auth_verify_button),
                                onClick = {
                                    uploadQrError = null
                                    onSubmitVoterKey(state.manualKeyInput, "manual")
                                },
                                enabled = !state.isAuthenticating &&
                                    !isDecodingQrImage &&
                                    state.isDeviceHoldVerifiedClear &&
                                    state.manualKeyInput.isNotBlank(),
                                isLoading = state.isAuthenticating,
                                loadingText = stringResource(R.string.auth_verifying),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("verify_key_button")
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(BotoSpacing.Small))
                }
            }
        }

        // Unified Floating Pill Header
        BotoFloatingHeader(
            title = stringResource(R.string.auth_title),
            statusLabel = if (state.isDeviceHoldVerifiedClear) {
                stringResource(R.string.auth_device_ready)
            } else {
                stringResource(R.string.auth_checking_device)
            },
            statusDotColor = if (state.isDeviceHoldVerifiedClear) {
                MaterialTheme.colorScheme.secondary
            } else {
                MaterialTheme.colorScheme.tertiary
            },
            statusTextColor = if (state.isDeviceHoldVerifiedClear) {
                MaterialTheme.colorScheme.secondary
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            secondaryMeta = maskEmailForDisplay(state.signedInEmail),
            headerTestTag = "auth_floating_header",
            trailingContent = {
                BotoTonalIconButton(
                    icon = Icons.AutoMirrored.Outlined.Logout,
                    contentDescription = stringResource(R.string.auth_switch_google),
                    onClick = onSignOutGoogle,
                    modifier = Modifier.testTag("auth_sign_out_button")
                )
            },
            modifier = Modifier
                .align(Alignment.TopCenter)
                .fillMaxWidth()
                .widthIn(max = BotoDimens.MaxContentWidth)
                .onSizeChanged { floatingHeaderHeightPx = it.height }
        )
    }
}

@Composable
private fun QrScannerViewport(
    isBusy: Boolean,
    isDecodingQrImage: Boolean,
    authError: String?,
    onQrDetected: (String) -> Unit,
    onUploadQrClick: () -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val currentIsBusy by rememberUpdatedState(isBusy || isDecodingQrImage)
    val currentOnQrDetected by rememberUpdatedState(onQrDetected)
    var lastDetectedCode by remember { mutableStateOf<String?>(null) }
    var torchEnabled by remember { mutableStateOf(false) }

    LaunchedEffect(authError, isBusy) {
        if (!isBusy && authError != null && lastDetectedCode != null) {
            kotlinx.coroutines.delay(1800L)
            lastDetectedCode = null
        }
    }

    val cameraController = remember {
        LifecycleCameraController(context).apply {
            setEnabledUseCases(CameraController.IMAGE_ANALYSIS)
            cameraSelector = CameraSelector.DEFAULT_BACK_CAMERA
        }
    }

    val barcodeScanner = remember {
        val options = BarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build()
        BarcodeScanning.getClient(options)
    }

    LaunchedEffect(torchEnabled) {
        runCatching { cameraController.enableTorch(torchEnabled) }
    }

    DisposableEffect(lifecycleOwner) {
        val executor = ContextCompat.getMainExecutor(context)
        cameraController.setImageAnalysisAnalyzer(
            executor,
            MlKitAnalyzer(
                listOf(barcodeScanner),
                CameraController.COORDINATE_SYSTEM_VIEW_REFERENCED,
                executor
            ) { result ->
                if (currentIsBusy) return@MlKitAnalyzer
                val barcodes = result?.getValue(barcodeScanner) ?: return@MlKitAnalyzer
                val rawValue = barcodes.firstOrNull { !it.rawValue.isNullOrBlank() }?.rawValue
                if (!rawValue.isNullOrBlank() && rawValue != lastDetectedCode) {
                    lastDetectedCode = rawValue
                    currentOnQrDetected(rawValue)
                }
            }
        )
        cameraController.bindToLifecycle(lifecycleOwner)

        onDispose {
            runCatching { cameraController.enableTorch(false) }
            cameraController.clearImageAnalysisAnalyzer()
            cameraController.unbind()
            barcodeScanner.close()
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        AndroidView(
            factory = { ctx ->
                PreviewView(ctx).apply {
                    controller = cameraController
                    scaleType = PreviewView.ScaleType.FILL_CENTER
                }
            },
            modifier = Modifier.fillMaxSize()
        )

        // Precision corner scanner reticle
        Canvas(modifier = Modifier.fillMaxSize()) {
            val frameSize = size.minDimension * 0.56f
            val left = (size.width - frameSize) / 2f
            val top = (size.height - frameSize) / 2f
            val right = left + frameSize
            val bottom = top + frameSize
            val corner = BotoDimens.ReticleCornerLength.toPx()
            val stroke = BotoDimens.ReticleStrokeWidth.toPx()
            val reticleColor = ScannerOverlayInk.copy(alpha = 0.92f)

            drawLine(reticleColor, Offset(left, top), Offset(left + corner, top), stroke, StrokeCap.Round)
            drawLine(reticleColor, Offset(left, top), Offset(left, top + corner), stroke, StrokeCap.Round)
            drawLine(reticleColor, Offset(right - corner, top), Offset(right, top), stroke, StrokeCap.Round)
            drawLine(reticleColor, Offset(right, top), Offset(right, top + corner), stroke, StrokeCap.Round)
            drawLine(reticleColor, Offset(left, bottom - corner), Offset(left, bottom), stroke, StrokeCap.Round)
            drawLine(reticleColor, Offset(left, bottom), Offset(left + corner, bottom), stroke, StrokeCap.Round)
            drawLine(reticleColor, Offset(right - corner, bottom), Offset(right, bottom), stroke, StrokeCap.Round)
            drawLine(reticleColor, Offset(right, bottom - corner), Offset(right, bottom), stroke, StrokeCap.Round)
        }

        // Top-right scanner utility controls: Upload QR directly below Flashlight toggle
        Column(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Surface(
                shape = CircleShape,
                color = ScannerBackdrop.copy(alpha = 0.72f),
                border = BorderStroke(BotoDimens.BorderThin, ScannerOverlayInk.copy(alpha = 0.22f))
            ) {
                IconButton(
                    onClick = { torchEnabled = !torchEnabled },
                    modifier = Modifier
                        .minimumInteractiveComponentSize()
                        .testTag("scanner_torch_toggle")
                ) {
                    Icon(
                        imageVector = if (torchEnabled) Icons.Outlined.FlashOn else Icons.Outlined.FlashOff,
                        contentDescription = stringResource(
                            if (torchEnabled) R.string.auth_torch_off_cd else R.string.auth_torch_on_cd
                        ),
                        tint = ScannerOverlayInk,
                        modifier = Modifier.size(BotoDimens.IconMedium)
                    )
                }
            }

            UploadQrCircleButton(
                isDecoding = isDecodingQrImage,
                enabled = !isBusy && !isDecodingQrImage,
                onClick = onUploadQrClick
            )
        }

        Surface(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(horizontal = BotoSpacing.Medium, vertical = 12.dp),
            shape = CircleShape,
            color = ScannerBackdrop.copy(alpha = 0.78f),
            border = BorderStroke(BotoDimens.BorderThin, ScannerOverlayInk.copy(alpha = 0.16f))
        ) {
            Text(
                text = when {
                    isDecodingQrImage -> stringResource(R.string.auth_decoding_qr_image)
                    isBusy -> stringResource(R.string.auth_verifying)
                    else -> stringResource(R.string.auth_scanner_hint)
                },
                style = MaterialTheme.typography.labelSmall,
                color = ScannerOverlayInk,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp)
            )
        }
    }
}

@Composable
private fun UploadQrCircleButton(
    isDecoding: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier,
        shape = CircleShape,
        color = ScannerBackdrop.copy(alpha = 0.72f),
        border = BorderStroke(BotoDimens.BorderThin, ScannerOverlayInk.copy(alpha = 0.22f))
    ) {
        IconButton(
            onClick = onClick,
            enabled = enabled,
            modifier = Modifier
                .minimumInteractiveComponentSize()
                .testTag("scanner_upload_qr_button")
        ) {
            if (isDecoding) {
                CircularProgressIndicator(
                    strokeWidth = 2.dp,
                    color = ScannerOverlayInk,
                    modifier = Modifier.size(BotoDimens.IconMedium)
                )
            } else {
                Icon(
                    imageVector = Icons.Outlined.AddPhotoAlternate,
                    contentDescription = stringResource(R.string.auth_upload_qr_cd),
                    tint = ScannerOverlayInk,
                    modifier = Modifier.size(BotoDimens.IconMedium)
                )
            }
        }
    }
}
