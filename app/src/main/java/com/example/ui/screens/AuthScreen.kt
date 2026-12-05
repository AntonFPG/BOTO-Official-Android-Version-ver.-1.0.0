package com.example.ui.screens

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.CameraAlt
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.example.R
import com.example.ui.VoterUiState
import com.example.ui.components.BotoErrorBanner
import com.example.ui.components.BotoPrimaryButton
import com.example.ui.theme.BotoDimens
import com.example.ui.theme.BotoSpacing
import com.example.ui.theme.MonoFontFamily
import com.example.ui.theme.ScannerBackdrop
import com.example.ui.theme.ScannerOverlayInk
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode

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
    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        )
    }
    var permissionRequested by remember { mutableStateOf(false) }

    val permissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermission = granted
    }

    // Re-verify server device hold whenever returning to the scanner screen
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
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

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
    ) {
        val scannerHeight = if (maxHeight < 520.dp) {
            BotoDimens.ScannerMinHeight
        } else {
            (maxHeight * 0.34f).coerceIn(
                BotoDimens.ScannerMinHeight,
                BotoDimens.ScannerMaxHeight
            )
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = BotoSpacing.Medium, vertical = BotoSpacing.Medium),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .widthIn(max = BotoDimens.MaxFormWidth),
                verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
            ) {
                // Minimalist Civic Header with Signed-In Account & Logout Option
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                    ) {
                        Surface(
                            shape = MaterialTheme.shapes.small,
                            color = MaterialTheme.colorScheme.primaryContainer
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.QrCodeScanner,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.padding(BotoSpacing.Small)
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.auth_title),
                                style = MaterialTheme.typography.headlineSmall,
                                color = MaterialTheme.colorScheme.onBackground,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = state.signedInEmail ?: stringResource(R.string.auth_subtitle),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                    IconButton(
                        onClick = onSignOutGoogle,
                        modifier = Modifier
                            .minimumInteractiveComponentSize()
                            .testTag("auth_sign_out_button")
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.Logout,
                            contentDescription = stringResource(R.string.auth_switch_google)
                        )
                    }
                }

                Text(
                    text = stringResource(R.string.auth_subtitle),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                // Primary QR Code Scanner Viewfinder (adaptive height, unconstrained fallback when permission missing)
                Surface(
                    modifier = if (hasCameraPermission) {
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
                    border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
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
                            androidx.compose.material3.CircularProgressIndicator(
                                color = ScannerOverlayInk
                            )
                            Text(
                                text = stringResource(R.string.session_verifying),
                                style = MaterialTheme.typography.bodyMedium,
                                color = ScannerOverlayInk.copy(alpha = 0.9f),
                                textAlign = TextAlign.Center
                            )
                        }
                    } else if (hasCameraPermission) {
                        QrScannerViewport(
                            isBusy = state.isAuthenticating,
                            authError = state.authError,
                            onQrDetected = { qrValue ->
                                onSubmitVoterKey(qrValue, "qr")
                            }
                        )
                    } else {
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
                            Icon(
                                imageVector = Icons.Outlined.CameraAlt,
                                contentDescription = null,
                                tint = ScannerOverlayInk.copy(alpha = 0.85f),
                                modifier = Modifier.size(BotoDimens.IconLarge)
                            )
                            Text(
                                text = stringResource(R.string.auth_camera_permission_needed),
                                style = MaterialTheme.typography.bodyMedium,
                                color = ScannerOverlayInk.copy(alpha = 0.9f),
                                textAlign = TextAlign.Center
                            )
                            OutlinedButton(
                                onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                                border = BorderStroke(
                                    BotoDimens.BorderThin,
                                    ScannerOverlayInk.copy(alpha = 0.6f)
                                ),
                                contentPadding = PaddingValues(
                                    horizontal = BotoSpacing.Medium,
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
                        }
                    }
                }

                // OR Divider
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(BotoSpacing.Small)
                ) {
                    HorizontalDivider(
                        modifier = Modifier.weight(1f),
                        color = MaterialTheme.colorScheme.outline
                    )
                    Text(
                        text = stringResource(R.string.auth_or_divider),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        fontWeight = FontWeight.SemiBold
                    )
                    HorizontalDivider(
                        modifier = Modifier.weight(1f),
                        color = MaterialTheme.colorScheme.outline
                    )
                }

                // Manual Voter Key Input Card
                Surface(
                    shape = MaterialTheme.shapes.large,
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(BotoDimens.BorderThin, MaterialTheme.colorScheme.outline)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(BotoSpacing.Medium),
                        verticalArrangement = Arrangement.spacedBy(BotoSpacing.Medium)
                    ) {
                        OutlinedTextField(
                            value = state.manualKeyInput,
                            onValueChange = onManualKeyChanged,
                            label = { Text(stringResource(R.string.auth_manual_key_label)) },
                            placeholder = {
                                Text(
                                    text = stringResource(R.string.auth_manual_key_placeholder),
                                    fontFamily = MonoFontFamily
                                )
                            },
                            leadingIcon = {
                                Icon(imageVector = Icons.Outlined.Key, contentDescription = null)
                            },
                            singleLine = true,
                            enabled = !state.isAuthenticating && state.isDeviceHoldVerifiedClear,
                            textStyle = MaterialTheme.typography.bodyLarge.copy(
                                fontFamily = MonoFontFamily,
                                fontWeight = FontWeight.Medium
                            ),
                            keyboardOptions = KeyboardOptions(
                                capitalization = KeyboardCapitalization.Characters,
                                imeAction = ImeAction.Done
                            ),
                            keyboardActions = KeyboardActions(
                                onDone = { onSubmitVoterKey(state.manualKeyInput, "manual") }
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("manual_voter_key_input")
                        )

                        AnimatedVisibility(visible = state.authError != null) {
                            BotoErrorBanner(message = state.authError.orEmpty())
                        }

                        BotoPrimaryButton(
                            text = stringResource(R.string.auth_verify_button),
                            onClick = { onSubmitVoterKey(state.manualKeyInput, "manual") },
                            enabled = !state.isAuthenticating &&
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
}

@Composable
private fun QrScannerViewport(
    isBusy: Boolean,
    authError: String?,
    onQrDetected: (String) -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var lastDetectedCode by remember { mutableStateOf<String?>(null) }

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

    DisposableEffect(lifecycleOwner) {
        val executor = ContextCompat.getMainExecutor(context)
        cameraController.setImageAnalysisAnalyzer(
            executor,
            MlKitAnalyzer(
                listOf(barcodeScanner),
                CameraController.COORDINATE_SYSTEM_VIEW_REFERENCED,
                executor
            ) { result ->
                if (isBusy) return@MlKitAnalyzer
                val barcodes = result?.getValue(barcodeScanner) ?: return@MlKitAnalyzer
                val rawValue = barcodes.firstOrNull { !it.rawValue.isNullOrBlank() }?.rawValue
                if (!rawValue.isNullOrBlank() && rawValue != lastDetectedCode) {
                    lastDetectedCode = rawValue
                    onQrDetected(rawValue)
                }
            }
        )
        cameraController.bindToLifecycle(lifecycleOwner)

        onDispose {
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

        // Subtle corner scanner reticle
        Canvas(modifier = Modifier.fillMaxSize()) {
            val frameSize = size.minDimension * 0.58f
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

        Surface(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(horizontal = BotoSpacing.Medium, vertical = BotoSpacing.Medium)
                .clip(RoundedCornerShape(50)),
            color = ScannerBackdrop.copy(alpha = 0.72f)
        ) {
            Text(
                text = if (isBusy) stringResource(R.string.auth_verifying) else stringResource(R.string.auth_scanner_hint),
                style = MaterialTheme.typography.labelMedium,
                color = ScannerOverlayInk,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = BotoSpacing.Medium, vertical = BotoSpacing.XSmall)
            )
        }
    }
}
