/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SetupScreen.kt
 * @description Container screen with iOS-style slide transitions between onboarding steps
 * @module student/ui/onboarding
 */
package com.pawseapp.student.ui.onboarding

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.*
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pawseapp.student.ui.components.GoldieMascotWithBubble
import com.pawseapp.student.ui.components.PermissionParticlesBackground
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.theme.NunitoFamily
import com.pawseapp.student.ui.theme.StatusAllowed
import androidx.core.app.ActivityCompat
import androidx.hilt.navigation.compose.hiltViewModel
import com.pawseapp.student.R
import com.pawseapp.student.util.PermissionUtils
import com.pawseapp.student.util.findActivity

/**
 * Container composable that observes [SetupViewModel.uiState] and delegates
 * rendering to the appropriate step-specific screen composable.
 *
 * Uses [AnimatedContent] with horizontal slide transitions matching iOS:
 * forward = slide in from right, back = slide in from left.
 *
 * @param onSetupComplete Callback invoked when the entire onboarding flow is finished
 * @param viewModel The Hilt-provided [SetupViewModel] managing onboarding state
 */
@Composable
fun SetupScreen(
    onSetupComplete: () -> Unit,
    viewModel: SetupViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsState()
    val context = LocalContext.current

    // Attempt device reconnection on first composition (detects reinstalls via ANDROID_ID)
    LaunchedEffect(Unit) {
        viewModel.checkReconnect(context)
    }

    // --- Denial tracking for runtime permissions ---
    var notifError by remember { mutableStateOf<String?>(null) }
    var locationError by remember { mutableStateOf<String?>(null) }

    // --- Permission launchers (must be declared at composable top level) ---

    // Notifications (Android 13+)
    val notificationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (!granted) {
            val activity = context.findActivity()
            val canRePrompt = activity != null &&
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                    ActivityCompat.shouldShowRequestPermissionRationale(
                        activity, Manifest.permission.POST_NOTIFICATIONS
                    )
            notifError = if (canRePrompt) {
                "Permission denied. Tap to try again."
            } else {
                "Notifications are blocked. Tap to enable in Settings."
            }
        }
    }

    // Location: fine → then background
    val backgroundLocationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (!granted) {
            val activity = context.findActivity()
            val canRePrompt = activity != null &&
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
                    ActivityCompat.shouldShowRequestPermissionRationale(
                        activity, Manifest.permission.ACCESS_BACKGROUND_LOCATION
                    )
            locationError = if (canRePrompt) {
                "Background location denied. Tap to try again."
            } else {
                "Background location is blocked. Tap to enable in Settings."
            }
        }
    }

    val fineLocationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val fineGranted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true
        if (fineGranted) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                backgroundLocationLauncher.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
            }
        } else {
            val activity = context.findActivity()
            val canRePrompt = activity != null &&
                    ActivityCompat.shouldShowRequestPermissionRationale(
                        activity, Manifest.permission.ACCESS_FINE_LOCATION
                    )
            locationError = if (canRePrompt) {
                "Location permission denied. Tap to try again."
            } else {
                "Location is blocked. Tap to enable in Settings."
            }
        }
    }

    // Single persistent particle layer — shared across permission screens.
    // Uses alpha instead of if/else to avoid destroying and recreating particles on each transition.
    val showParticles = uiState.currentStep in setOf(
        SetupStep.WELCOME_BACK,
        SetupStep.DETERRENT_INFO,
        SetupStep.PERM_NOTIFICATIONS,
        SetupStep.PERM_NOTIFICATION_LISTENER,
        SetupStep.PERM_ACCESSIBILITY,
        SetupStep.PERM_OVERLAY,
        SetupStep.PERM_BATTERY_OPT,
        SetupStep.PERM_LOCATION,
        SetupStep.SETUP_COMPLETE
    )

    Box(modifier = Modifier.fillMaxSize()) {
        PermissionParticlesBackground(
            modifier = Modifier.alpha(if (showParticles) 1f else 0f)
        )

    AnimatedContent(
        targetState = uiState.currentStep,
        transitionSpec = {
            val forward = targetState.ordinal >= initialState.ordinal
            if (forward) {
                slideInHorizontally(tween(300)) { it } + fadeIn(tween(300)) togetherWith
                    slideOutHorizontally(tween(300)) { -it } + fadeOut(tween(300))
            } else {
                slideInHorizontally(tween(300)) { -it } + fadeIn(tween(300)) togetherWith
                    slideOutHorizontally(tween(300)) { it } + fadeOut(tween(300))
            }
        },
        label = "setupStepTransition"
    ) { step ->
        when (step) {
            SetupStep.WELCOME_BACK -> WelcomeBackContent(
                firstName = viewModel.reconnectedUser?.firstName ?: "there",
                onContinue = { viewModel.proceedFromWelcomeBack() }
            )

            SetupStep.NO_SIM_DETECTED -> NoSimContent(
                onContinueAnyway = { viewModel.continueWithoutCellularPlan(context) },
                onRetry = {
                    if (viewModel.hasActiveSim(context)) {
                        viewModel.retryAfterSimDetected()
                    }
                }
            )

            SetupStep.DETERRENT_INFO -> DeterrentContent(
                onAcknowledge = { viewModel.proceedFromDeterrent() }
            )

            SetupStep.QR_OR_MANUAL -> QrOrManualScreen(
                onQrSelected = viewModel::selectQrPath,
                scannedFirstName = uiState.scannedFirstName,
                onGreetingComplete = { viewModel.proceedWithQrVerification(context) }
            )
            SetupStep.QR_SCANNER -> QrScannerScreen(
                onQrScanned = viewModel::onQrScanned,
                onBack = viewModel::goBack,
                error = uiState.error
            )

            // --- Permission screens (matching iOS layout) ---

            SetupStep.PERM_NOTIFICATIONS -> PermissionRequestScreen(
                title = "Stay Informed",
                benefits = listOf(
                    BenefitItem(Icons.Default.Schedule, "Heads up before class starts"),
                    BenefitItem(Icons.Default.NotificationsActive, "Know when your apps are free"),
                    BenefitItem(Icons.Default.Forum, "No surprises")
                ),
                benefitTint = Color.Cyan,
                buttonText = "Allow Notifications",
                buttonIcon = Icons.Default.Notifications,
                goldieExpression = R.drawable.goldie_wink,
                goldieGrantedExpression = R.drawable.goldie_happy,
                goldieSpeechText = "I'll give you a heads up before class. Deal?",
                onGrant = {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        val activity = context.findActivity()
                        val canRePrompt = activity == null ||
                                ActivityCompat.shouldShowRequestPermissionRationale(
                                    activity, Manifest.permission.POST_NOTIFICATIONS
                                )
                        if (notifError != null && !canRePrompt) {
                            context.startActivity(
                                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                                    putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                                }
                            )
                        } else {
                            notifError = null
                            notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        }
                    }
                },
                isGranted = { PermissionUtils.areNotificationsEnabled(context) },
                onContinue = viewModel::advanceFromPermission,
                errorMessage = notifError
            )

            SetupStep.PERM_NOTIFICATION_LISTENER -> PermissionRequestScreen(
                title = "Block Distracting Notifications",
                benefits = listOf(
                    BenefitItem(Icons.Default.NotificationsOff, "Silences notifications from blocked apps"),
                    BenefitItem(Icons.Default.School, "Only during class — everything else stays normal"),
                    BenefitItem(Icons.Default.PhoneInTalk, "Phone calls and texts always come through")
                ),
                benefitTint = Color.Cyan,
                buttonText = "Open Settings",
                buttonIcon = Icons.Default.NotificationsOff,
                goldieExpression = R.drawable.goldie_sleuth,
                goldieGrantedExpression = R.drawable.goldie_happy,
                goldieSpeechText = "I'll keep the noisy apps quiet during class.",
                onGrant = {
                    context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                },
                isGranted = { PermissionUtils.isNotificationListenerEnabled(context) },
                onContinue = viewModel::advanceFromPermission,
                errorMessage = "Please find and enable Pawse in Notification Access settings."
            )

            SetupStep.PERM_ACCESSIBILITY -> PermissionRequestScreen(
                title = "Stay Focused",
                benefits = listOf(
                    BenefitItem(Icons.Default.Visibility, "Helps you stay on track during class"),
                    BenefitItem(Icons.Default.Security, "Works quietly — no interruptions"),
                    BenefitItem(Icons.Default.DoNotDisturb, "No personal data is collected")
                ),
                benefitTint = Color.Cyan,
                buttonText = "Open Settings",
                buttonIcon = Icons.Default.Accessibility,
                goldieExpression = R.drawable.goldie_serious,
                goldieGrantedExpression = R.drawable.goldie_happy,
                goldieSpeechText = "This one's important — you got this.",
                onGrant = {
                    context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                },
                isGranted = { PermissionUtils.isAccessibilityServiceEnabled(context) },
                onContinue = viewModel::advanceFromPermission,
                errorMessage = "Please find and enable Pawse in Accessibility settings.",
                videoRes = R.raw.focused,
            )

            SetupStep.PERM_OVERLAY -> PermissionRequestScreen(
                title = "Stay On Track",
                benefits = listOf(
                    BenefitItem(Icons.Default.Layers, "Gentle reminders when opening restricted apps"),
                    BenefitItem(Icons.Default.Feedback, "Goes away automatically after class"),
                    BenefitItem(Icons.Default.AutoMode, "Nothing is recorded or saved")
                ),
                benefitTint = Color.Cyan,
                buttonText = "Allow Display Over Apps",
                buttonIcon = Icons.Default.Layers,
                goldieExpression = R.drawable.goldie_skeptic,
                goldieGrantedExpression = R.drawable.goldie_wink,
                goldieSpeechText = "This one's just a gentle nudge — not a nag.",
                onGrant = {
                    context.startActivity(
                        Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:${context.packageName}")
                        )
                    )
                },
                isGranted = { PermissionUtils.canDrawOverlays(context) },
                onContinue = viewModel::advanceFromPermission,
                errorMessage = "Please enable the overlay permission for Pawse.",
                videoRes = R.raw.track,
            )

            SetupStep.PERM_BATTERY_OPT -> PermissionRequestScreen(
                title = "Stay Connected",
                benefits = listOf(
                    BenefitItem(Icons.Default.BatteryChargingFull, "Keeps Pawse running during school"),
                    BenefitItem(Icons.Default.Shield, "Ensures everything works smoothly"),
                    BenefitItem(Icons.Default.CheckCircle, "Minimal battery impact")
                ),
                benefitTint = Color.Cyan,
                buttonText = "Run In Background",
                buttonIcon = Icons.Default.BatteryChargingFull,
                goldieExpression = R.drawable.goldie_serious,
                goldieGrantedExpression = R.drawable.goldie_happy,
                goldieSpeechText = "This keeps me running in the background. Promise I'll behave.",
                onGrant = {
                    context.startActivity(
                        Intent(
                            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:${context.packageName}")
                        )
                    )
                },
                isGranted = { PermissionUtils.isIgnoringBatteryOptimizations(context) },
                onContinue = viewModel::advanceFromPermission,
                errorMessage = "Please tap Allow to let Pawse run in the background."
            )

            SetupStep.PERM_LOCATION -> PermissionRequestScreen(
                title = "One Last Thing",
                benefits = listOf(
                    BenefitItem(Icons.Default.LocationOn, "Rules only apply at school"),
                    BenefitItem(Icons.Default.ThumbUp, "Full phone access when you leave"),
                    BenefitItem(Icons.Default.FlashOn, "Shields lift automatically")
                ),
                benefitTint = Color(0xFFFF9500),
                buttonText = "Allow Location",
                buttonIcon = Icons.Default.LocationOn,
                goldieExpression = R.drawable.goldie_skeptic,
                goldieGrantedExpression = R.drawable.goldie_happy,
                goldieSpeechText = "Last one. I know, I know — so many permissions.",
                onGrant = {
                    val activity = context.findActivity()
                    if (PermissionUtils.hasFineLocation(context)) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            val canRePromptBg = activity == null ||
                                    ActivityCompat.shouldShowRequestPermissionRationale(
                                        activity, Manifest.permission.ACCESS_BACKGROUND_LOCATION
                                    )
                            if (locationError != null && !canRePromptBg) {
                                context.startActivity(
                                    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                                        data = Uri.parse("package:${context.packageName}")
                                    }
                                )
                            } else {
                                locationError = null
                                backgroundLocationLauncher.launch(
                                    Manifest.permission.ACCESS_BACKGROUND_LOCATION
                                )
                            }
                        }
                    } else {
                        val canRePromptFine = activity == null ||
                                ActivityCompat.shouldShowRequestPermissionRationale(
                                    activity, Manifest.permission.ACCESS_FINE_LOCATION
                                )
                        if (locationError != null && !canRePromptFine) {
                            context.startActivity(
                                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                                    data = Uri.parse("package:${context.packageName}")
                                }
                            )
                        } else {
                            locationError = null
                            fineLocationLauncher.launch(
                                arrayOf(
                                    Manifest.permission.ACCESS_FINE_LOCATION,
                                    Manifest.permission.ACCESS_COARSE_LOCATION
                                )
                            )
                        }
                    }
                },
                isGranted = { PermissionUtils.hasFullLocationPermission(context) },
                onContinue = viewModel::advanceFromPermission,
                errorMessage = locationError,
                footnote = "Select any option on the first prompt — then choose \"Allow all the time\" in Settings"
            )

            SetupStep.SETUP_COMPLETE -> SetupCompleteScreen(
                onComplete = { viewModel.completeSetup(onSetupComplete) }
            )
        }
    }
    } // Box
}

/**
 * Warning screen shown when the device has no active SIM card / cellular plan.
 * Warns that this might not be the student's primary phone, but allows
 * them to continue anyway. The "no plan" status is reported to the backend.
 *
 * @param onContinueAnyway Callback when the student acknowledges and continues without SIM
 * @param onRetry Callback invoked when the user taps "No, let me switch devices" (caller verifies SIM first)
 */
@Composable
fun NoSimContent(
    onContinueAnyway: () -> Unit,
    onRetry: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground()
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 30.dp)
        ) {
            Spacer(modifier = Modifier.weight(1f))

            // Goldie nervous mascot
            Image(
                painter = painterResource(id = R.drawable.goldie_nervous),
                contentDescription = "Goldie nervous",
                modifier = Modifier.size(160.dp),
                contentScale = ContentScale.Fit
            )

            Spacer(modifier = Modifier.height(32.dp))

            // Heading
            Text(
                text = "No Phone Plan Detected",
                fontSize = 24.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.height(12.dp))

            // Body text
            Text(
                text = "Pawse should be set up on your primary phone \u2014 the one you bring to school every day. This device doesn\u2019t appear to have an active phone plan.",
                fontSize = 16.sp,
                fontWeight = FontWeight.Medium,
                color = Color.White.copy(alpha = 0.8f),
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.height(8.dp))

            Text(
                text = "Is this your primary phone?",
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = Color.White.copy(alpha = 0.5f),
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.weight(1f))

            // Continue anyway button
            Button(
                onClick = onContinueAnyway,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp),
                shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = StatusAllowed
                )
            ) {
                Text(
                    text = "Yes, continue anyway",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                    fontFamily = NunitoFamily
                )
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Switch devices link
            androidx.compose.material3.TextButton(
                onClick = onRetry
            ) {
                Text(
                    text = "No, let me switch devices",
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Medium,
                    color = Color.White.copy(alpha = 0.5f),
                    fontFamily = NunitoFamily
                )
            }

            Spacer(modifier = Modifier.height(32.dp))
        }
    }
}

/**
 * Welcome back screen shown when a previously enrolled device is detected via ANDROID_ID.
 * Displays GoldieSkeptic with a personalized greeting and a green "Continue" button
 * to proceed through the permission re-grant flow.
 *
 * @param firstName The student's first name from the reconnection response
 * @param onContinue Callback to advance to the first permission step
 */
@Composable
fun WelcomeBackContent(
    firstName: String,
    onContinue: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground()
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 30.dp)
        ) {
            Spacer(modifier = Modifier.weight(1f))

            // Goldie mascot with speech bubble
            GoldieMascotWithBubble(
                expression = R.drawable.goldie_skeptic,
                speechText = "Well, well, well... look who's back.",
                size = 160.dp
            )

            Spacer(modifier = Modifier.height(32.dp))

            // Welcome heading
            Text(
                text = "Welcome back, $firstName!",
                fontSize = 24.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.height(12.dp))

            // Body text
            Text(
                text = "Looks like Pawse was reinstalled. No worries \u2014 let\u2019s get you set back up.",
                fontSize = 16.sp,
                fontWeight = FontWeight.Medium,
                color = Color.White.copy(alpha = 0.8f),
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.weight(1f))

            // Continue button
            Button(
                onClick = onContinue,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp),
                shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = StatusAllowed
                )
            ) {
                Text(
                    text = "Continue",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                    fontFamily = NunitoFamily
                )
            }

            Spacer(modifier = Modifier.height(50.dp))
        }
    }
}

/**
 * Deterrent info screen shown after registration to inform the student
 * that app removal is monitored and reported to their school.
 *
 * @param onAcknowledge Callback when the student taps "I understand"
 */
@Composable
fun DeterrentContent(
    onAcknowledge: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground()
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 30.dp)
        ) {
            Spacer(modifier = Modifier.weight(1f))

            // Goldie serious mascot
            Image(
                painter = painterResource(id = R.drawable.goldie_serious),
                contentDescription = "Goldie serious",
                modifier = Modifier.size(160.dp),
                contentScale = ContentScale.Fit
            )

            Spacer(modifier = Modifier.height(32.dp))

            // Heading
            Text(
                text = "One more thing",
                fontSize = 24.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.height(12.dp))

            // Body text
            Text(
                text = "If Pawse is ever removed from your phone, your school will be notified automatically. This includes when it was removed and who removed it.",
                fontSize = 16.sp,
                fontWeight = FontWeight.Medium,
                color = Color.White.copy(alpha = 0.8f),
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.height(8.dp))

            // Subtitle
            Text(
                text = "Keeping Pawse installed is part of your school\u2019s device policy.",
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = Color.White.copy(alpha = 0.5f),
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily,
                modifier = Modifier.padding(horizontal = 8.dp)
            )

            Spacer(modifier = Modifier.weight(1f))

            // Acknowledge button
            Button(
                onClick = onAcknowledge,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp),
                shape = RoundedCornerShape(16.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = StatusAllowed
                )
            ) {
                Text(
                    text = "I understand",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                    fontFamily = NunitoFamily
                )
            }

            Spacer(modifier = Modifier.height(50.dp))
        }
    }
}
