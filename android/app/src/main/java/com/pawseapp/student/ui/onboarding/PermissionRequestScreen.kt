/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PermissionRequestScreen.kt
 * @description Reusable composable for each permission request step in onboarding.
 *              Features Goldie mascot with speech bubble, floating particles, bounce
 *              animations on grant, benefit bullets in a tinted card, green action
 *              button, and orange required-warning banner.
 * @module student/ui/onboarding
 */
package com.pawseapp.student.ui.onboarding

import android.net.Uri
import android.widget.VideoView
import androidx.annotation.RawRes
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.border
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.PlayCircle
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.pawseapp.student.R
import com.pawseapp.student.ui.components.GoldieMascotWithBubble
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.theme.NunitoFamily
import com.pawseapp.student.ui.theme.StatusAllowed
import kotlinx.coroutines.delay

/**
 * A single benefit bullet shown inside the tinted card.
 *
 * @property icon Material icon for the bullet
 * @property text Description text
 */
data class BenefitItem(val icon: ImageVector, val text: String)

/**
 * Reusable permission request screen with Goldie mascot.
 *
 * Layout (top to bottom): Goldie with speech bubble, bold headline, benefit bullets
 * in a color-tinted card, optional "Confused?" video link, optional red error text,
 * green pill button (text + icon), orange "required" warning banner.
 * Floating particles animate in the background.
 *
 * When permission is granted: Goldie bounces, crossfades to granted expression,
 * 600ms delay, then auto-advances.
 *
 * @param title Headline text (e.g. "Stay Informed")
 * @param benefits List of [BenefitItem] shown in the tinted card
 * @param benefitTint Background tint color for the benefit card
 * @param buttonText Label on the green action button
 * @param buttonIcon Icon shown to the right of the button text
 * @param onGrant Callback when the user taps the grant button
 * @param isGranted Lambda returning whether the permission is currently granted
 * @param onContinue Callback to advance to the next step
 * @param goldieExpression Drawable resource for Goldie's default expression
 * @param goldieGrantedExpression Drawable resource for Goldie's expression after grant
 * @param goldieSpeechText Text Goldie says in the speech bubble
 * @param errorMessage Error text shown after user returns without granting
 * @param videoRes Optional raw resource ID for a tutorial video
 */
@Composable
fun PermissionRequestScreen(
    title: String,
    benefits: List<BenefitItem>,
    benefitTint: Color,
    buttonText: String,
    buttonIcon: ImageVector,
    onGrant: () -> Unit,
    isGranted: () -> Boolean,
    onContinue: () -> Unit,
    goldieExpression: Int = R.drawable.goldie_happy,
    goldieGrantedExpression: Int = R.drawable.goldie_happy,
    goldieSpeechText: String = "",
    errorMessage: String? = null,
    @RawRes videoRes: Int? = null,
    footnote: String? = null
) {
    var granted by remember { mutableStateOf(isGranted()) }
    var hasAttempted by remember { mutableStateOf(false) }
    var showError by remember { mutableStateOf(false) }
    var showVideo by remember { mutableStateOf(false) }

    // Goldie animation state
    var currentExpression by remember { mutableIntStateOf(goldieExpression) }
    var currentSpeechText by remember { mutableStateOf(goldieSpeechText) }
    var goldieBounceTarget by remember { mutableFloatStateOf(1f) }
    val bounceScale by animateFloatAsState(
        targetValue = goldieBounceTarget,
        animationSpec = spring(dampingRatio = 0.5f, stiffness = Spring.StiffnessMedium),
        label = "permBounce"
    )

    // Re-check on every resume (user may return from Settings or permission dialog)
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                val nowGranted = isGranted()
                granted = nowGranted
                if (hasAttempted && !nowGranted) {
                    showError = true
                    currentExpression = R.drawable.goldie_skeptic
                    currentSpeechText = "Come on, just tap Allow. It's not that deep."
                    goldieBounceTarget = 1.1f
                }
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    // Auto-advance once granted — with bounce + expression change + delay
    LaunchedEffect(granted) {
        if (granted) {
            currentExpression = goldieGrantedExpression
            goldieBounceTarget = 1.15f
            delay(200)
            goldieBounceTarget = 1f
            delay(400)
            onContinue()
        }
    }

    if (showVideo && videoRes != null) {
        // Fullscreen video tutorial view
        VideoHelpScreen(
            videoRes = videoRes,
            onBack = { showVideo = false }
        )
    } else {
        // Main permission request screen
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

                // Goldie mascot with speech bubble
                GoldieMascotWithBubble(
                    expression = currentExpression,
                    speechText = currentSpeechText,
                    size = 160.dp,
                    bounceScale = bounceScale
                )

                Spacer(modifier = Modifier.height(20.dp))

                // Benefits card — tinted background
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(
                            color = benefitTint.copy(alpha = 0.12f),
                            shape = RoundedCornerShape(12.dp)
                        )
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    benefits.forEach { item ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Icon(
                                imageVector = item.icon,
                                contentDescription = null,
                                tint = benefitTint,
                                modifier = Modifier.size(20.dp)
                            )
                            Text(
                                text = item.text,
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Medium,
                                color = Color.White.copy(alpha = 0.95f),
                                fontFamily = NunitoFamily
                            )
                        }
                    }
                }

                // "Confused?" video link
                if (videoRes != null) {
                    Spacer(modifier = Modifier.height(14.dp))
                    Row(
                        modifier = Modifier
                            .background(
                                color = Color.White.copy(alpha = 0.08f),
                                shape = RoundedCornerShape(20.dp)
                            )
                            .clickable { showVideo = true }
                            .padding(horizontal = 16.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.PlayCircle,
                            contentDescription = null,
                            tint = Color.Cyan.copy(alpha = 0.8f),
                            modifier = Modifier.size(20.dp)
                        )
                        Text(
                            text = "Confused? Watch a quick video",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Color.Cyan.copy(alpha = 0.8f),
                            fontFamily = NunitoFamily
                        )
                    }
                }

                // Footnote callout
                if (footnote != null) {
                    Spacer(modifier = Modifier.height(14.dp))
                    Text(
                        text = footnote,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFFFF9500),
                        textAlign = TextAlign.Center,
                        fontFamily = NunitoFamily
                    )
                }

                Spacer(modifier = Modifier.weight(1f))

                // Green action button — bounce Goldie on tap
                Button(
                    onClick = {
                        hasAttempted = true
                        showError = false
                        // Reset Goldie to default when retrying
                        currentExpression = goldieExpression
                        currentSpeechText = goldieSpeechText
                        goldieBounceTarget = 1.1f
                        onGrant()
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(56.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = StatusAllowed),
                    shape = RoundedCornerShape(28.dp)
                ) {
                    Text(
                        buttonText,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = NunitoFamily
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                    Icon(
                        imageVector = buttonIcon,
                        contentDescription = null,
                        modifier = Modifier.size(22.dp)
                    )
                }

                // Reset bounce after button tap
                LaunchedEffect(goldieBounceTarget) {
                    if (goldieBounceTarget > 1f && !granted) {
                        delay(200)
                        goldieBounceTarget = 1f
                    }
                }

                // Back-button tip for Settings-based permissions
                if (videoRes != null) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "Tip: After enabling, tap your back button a few times to return here",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        color = Color.White.copy(alpha = 0.35f),
                        textAlign = TextAlign.Center,
                        fontFamily = NunitoFamily
                    )
                }

                Spacer(modifier = Modifier.height(8.dp))

                // Orange "required" warning banner
                Row(
                    modifier = Modifier
                        .background(
                            color = Color(0xFFFF9500).copy(alpha = 0.15f),
                            shape = RoundedCornerShape(20.dp)
                        )
                        .border(
                            width = 1.dp,
                            color = Color(0xFFFF9500).copy(alpha = 0.3f),
                            shape = RoundedCornerShape(20.dp)
                        )
                        .padding(vertical = 8.dp, horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.Warning,
                        contentDescription = null,
                        tint = Color(0xFFFF9500),
                        modifier = Modifier.size(14.dp)
                    )
                    Text(
                        text = "This permission is required to continue.",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color.White,
                        fontFamily = NunitoFamily
                    )
                }

                Spacer(modifier = Modifier.height(50.dp))
            }
        }
    }
}

/**
 * Fullscreen video help screen with looping muted video and "Got it" button.
 */
@Composable
private fun VideoHelpScreen(
    @RawRes videoRes: Int,
    onBack: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground()
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Back arrow
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 48.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(onClick = onBack) {
                    Icon(
                        Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Back",
                        tint = Color.White
                    )
                }
                Text(
                    text = "How to enable",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Color.White,
                    fontFamily = NunitoFamily
                )
            }

            Spacer(modifier = Modifier.weight(1f))

            // Video player — looping, muted, rounded corners
            AndroidView(
                factory = { ctx ->
                    VideoView(ctx).apply {
                        val uri = Uri.parse(
                            "android.resource://${ctx.packageName}/$videoRes"
                        )
                        setVideoURI(uri)
                        setOnPreparedListener { mp ->
                            mp.isLooping = true
                            mp.setVolume(0f, 0f)
                            start()
                        }
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(9f / 16f)
                    .clip(RoundedCornerShape(16.dp))
            )

            Spacer(modifier = Modifier.weight(1f))

            // "Got it" button
            Button(
                onClick = onBack,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(56.dp),
                colors = ButtonDefaults.buttonColors(containerColor = StatusAllowed),
                shape = RoundedCornerShape(28.dp)
            ) {
                Text(
                    "Got it",
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = NunitoFamily
                )
            }

            Spacer(modifier = Modifier.height(50.dp))
        }
    }
}
