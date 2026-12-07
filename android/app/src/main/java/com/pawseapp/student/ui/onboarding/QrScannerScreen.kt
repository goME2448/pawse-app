/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file QrScannerScreen.kt
 * @description QR scanner with iOS-matching intro screen + CameraX/ML Kit scanner
 * @module student/ui/onboarding
 */
package com.pawseapp.student.ui.onboarding

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ActivityCompat
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.common.InputImage
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.theme.NunitoFamily
import com.pawseapp.student.ui.theme.StatusAllowed
import com.pawseapp.student.util.findActivity
import kotlinx.coroutines.delay

/**
 * QR scanner screen matching iOS QRScannerView:
 * Shows intro screen first (QR icon, title, subtitle, "Open Camera" button),
 * then launches camera when tapped. Scanning frame turns green on success with haptics.
 */
@OptIn(ExperimentalMaterial3Api::class)
@androidx.annotation.OptIn(androidx.camera.core.ExperimentalGetImage::class)
@Composable
fun QrScannerScreen(
    onQrScanned: (String) -> Unit,
    onBack: () -> Unit,
    error: String?
) {
    val context = LocalContext.current
    @Suppress("DEPRECATION")
    val lifecycleOwner = LocalLifecycleOwner.current
    var showCamera by remember { mutableStateOf(false) }
    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        )
    }
    var hasScanned by remember { mutableStateOf(false) }
    var scanSuccess by remember { mutableStateOf(false) }
    var scannedValue by remember { mutableStateOf<String?>(null) }
    var cameraError by remember { mutableStateOf<String?>(null) }

    val launcher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermission = granted
        if (granted) {
            cameraError = null
            showCamera = true
        } else {
            val activity = context.findActivity()
            val canRePrompt = activity != null &&
                    ActivityCompat.shouldShowRequestPermissionRationale(
                        activity, Manifest.permission.CAMERA
                    )
            if (canRePrompt) {
                cameraError = "Camera permission denied. Tap to try again."
            } else {
                cameraError = "Camera is blocked. Opening Settings..."
                // Permanently denied — go straight to app settings
                context.startActivity(
                    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                        data = Uri.parse("package:${context.packageName}")
                    }
                )
            }
        }
    }

    // Re-check camera permission on resume (returning from Settings)
    @Suppress("DEPRECATION")
    val resumeLifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(resumeLifecycleOwner) {
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event ->
            if (event == androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
                val nowGranted = ContextCompat.checkSelfPermission(
                    context, Manifest.permission.CAMERA
                ) == PackageManager.PERMISSION_GRANTED
                hasCameraPermission = nowGranted
                if (nowGranted && cameraError != null) {
                    cameraError = null
                    showCamera = true
                }
            }
        }
        resumeLifecycleOwner.lifecycle.addObserver(observer)
        onDispose { resumeLifecycleOwner.lifecycle.removeObserver(observer) }
    }

    // Animate frame color: white → green on success
    val frameColor by animateColorAsState(
        targetValue = if (scanSuccess) Color(0xFF4CAF50) else Color.White,
        animationSpec = tween(durationMillis = 200),
        label = "frameColor"
    )
    val frameWidth by androidx.compose.animation.core.animateDpAsState(
        targetValue = if (scanSuccess) 6.dp else 3.dp,
        animationSpec = tween(durationMillis = 200),
        label = "frameWidth"
    )

    val haptic = LocalHapticFeedback.current

    // After scan success: haptic + delay + navigate
    LaunchedEffect(scanSuccess) {
        if (scanSuccess && scannedValue != null) {
            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
            // Brief delay so user sees the green frame
            delay(600)
            onQrScanned(scannedValue!!)
        }
    }

    if (showCamera && hasCameraPermission) {
        // Camera view
        Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
            AndroidView(
                factory = { ctx ->
                    val previewView = PreviewView(ctx)
                    val cameraProviderFuture = ProcessCameraProvider.getInstance(ctx)

                    cameraProviderFuture.addListener({
                        val cameraProvider = cameraProviderFuture.get()
                        val preview = Preview.Builder().build().also {
                            it.setSurfaceProvider(previewView.surfaceProvider)
                        }

                        val barcodeScanner = BarcodeScanning.getClient()
                        val imageAnalysis = ImageAnalysis.Builder()
                            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                            .build()
                            .also { analysis ->
                                analysis.setAnalyzer(
                                    ContextCompat.getMainExecutor(ctx)
                                ) { imageProxy ->
                                    val mediaImage = imageProxy.image
                                    if (mediaImage != null && !hasScanned) {
                                        val image = InputImage.fromMediaImage(
                                            mediaImage,
                                            imageProxy.imageInfo.rotationDegrees
                                        )
                                        barcodeScanner.process(image)
                                            .addOnSuccessListener { barcodes ->
                                                val qrValue = barcodes.firstOrNull()?.rawValue
                                                if (qrValue != null && !hasScanned) {
                                                    hasScanned = true
                                                    scannedValue = qrValue
                                                    scanSuccess = true
                                                }
                                            }
                                            .addOnCompleteListener {
                                                imageProxy.close()
                                            }
                                    } else {
                                        imageProxy.close()
                                    }
                                }
                            }

                        cameraProvider.unbindAll()
                        cameraProvider.bindToLifecycle(
                            lifecycleOwner,
                            CameraSelector.DEFAULT_BACK_CAMERA,
                            preview,
                            imageAnalysis
                        )
                    }, ContextCompat.getMainExecutor(ctx))

                    previewView
                },
                modifier = Modifier.fillMaxSize()
            )

            // Scanning frame overlay centered on screen
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .size(280.dp)
                        .border(
                            width = frameWidth,
                            color = frameColor,
                            shape = RoundedCornerShape(16.dp)
                        )
                )
            }

            // Top bar + bottom instruction
            Column(
                modifier = Modifier.fillMaxSize(),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 48.dp, start = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(onClick = { showCamera = false }) {
                        Icon(
                            Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Back",
                            tint = Color.White
                        )
                    }
                    Text(
                        text = "Scan QR Code",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color.White,
                        fontFamily = NunitoFamily
                    )
                }

                Spacer(modifier = Modifier.weight(1f))

                Surface(
                    color = Color.Black.copy(alpha = 0.6f),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.padding(horizontal = 32.dp, vertical = 32.dp)
                ) {
                    Text(
                        text = "Position QR code within frame",
                        color = Color.White,
                        modifier = Modifier.padding(16.dp),
                        textAlign = TextAlign.Center,
                        fontFamily = NunitoFamily
                    )
                }
            }
        }
    } else {
        // Intro screen matching iOS QRScannerView
        Box(
            modifier = Modifier
                .fillMaxSize()
                .pawseBackground()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 30.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Spacer(modifier = Modifier.weight(1f))

                // QR code icon - matching iOS systemName: "qrcode.viewfinder" at 80pt
                Icon(
                    imageVector = Icons.Default.QrCodeScanner,
                    contentDescription = null,
                    modifier = Modifier.size(80.dp),
                    tint = Color.White.copy(alpha = 0.9f)
                )

                Spacer(modifier = Modifier.height(30.dp))

                // "Scan QR Code" - 40sp medium, matching iOS
                Text(
                    text = "Scan QR Code",
                    fontSize = 40.sp,
                    fontWeight = FontWeight.Medium,
                    color = Color.White,
                    textAlign = TextAlign.Center,
                    fontFamily = NunitoFamily
                )

                Spacer(modifier = Modifier.height(30.dp))

                // Subtitle: error in red, or cyan prompt
                val displayError = error ?: cameraError
                if (displayError != null) {
                    Text(
                        text = displayError,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Medium,
                        color = Color.Red,
                        textAlign = TextAlign.Center,
                        fontFamily = NunitoFamily
                    )
                } else {
                    Text(
                        text = "Scan the QR code from your teacher to automatically fill in your information.",
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Medium,
                        color = Color.Cyan.copy(alpha = 0.8f),
                        textAlign = TextAlign.Center,
                        fontFamily = NunitoFamily
                    )
                }

                Spacer(modifier = Modifier.weight(1f))

                // Green "Open Camera" button
                Button(
                    onClick = {
                        if (hasCameraPermission) {
                            showCamera = true
                        } else {
                            val activity = context.findActivity()
                            val canRePrompt = activity == null ||
                                    ActivityCompat.shouldShowRequestPermissionRationale(
                                        activity, Manifest.permission.CAMERA
                                    )
                            if (cameraError != null && !canRePrompt) {
                                // Permanently denied — open app settings
                                context.startActivity(
                                    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                                        data = Uri.parse("package:${context.packageName}")
                                    }
                                )
                            } else {
                                cameraError = null
                                launcher.launch(Manifest.permission.CAMERA)
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = StatusAllowed),
                    shape = RoundedCornerShape(12.dp),
                    contentPadding = PaddingValues(horizontal = 32.dp, vertical = 14.dp)
                ) {
                    Text(
                        "Open Camera",
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = NunitoFamily
                    )
                }

                Spacer(modifier = Modifier.height(100.dp))
            }
        }
    }
}
