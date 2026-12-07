/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file QrOrManualScreen.kt
 * @description Interactive welcome screen featuring Goldie the golden retriever mascot.
 *              Sleeping state with animated Z's, tap-to-wake interaction, surprise→happy
 *              transition, typewriter speech bubble asking "What's your name?", QR scan,
 *              then personalized greeting using the student's first name from QR data
 *              before auto-verifying and registering.
 * @module student/ui/onboarding
 */
package com.pawseapp.student.ui.onboarding

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.*
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pawseapp.student.R
import com.pawseapp.student.ui.components.FloatingParticle
import com.pawseapp.student.ui.components.ParticleData
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.theme.NunitoFamily
import com.pawseapp.student.ui.theme.StatusAllowed
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Interactive welcome screen with sleeping Goldie, tap-to-wake, speech bubble
 * asking "What's your name?", QR scan, then personalized greeting before auto-verify.
 *
 * @param scannedFirstName If non-null, the screen shows the greeting animation
 *        instead of the wake-up flow (set by ViewModel after QR scan).
 * @param onGreetingComplete Called after the greeting animation finishes so the
 *        ViewModel can proceed with verification + registration.
 */
@Composable
fun QrOrManualScreen(
    onQrSelected: () -> Unit,
    scannedFirstName: String? = null,
    onGreetingComplete: () -> Unit = {}
) {
    val coroutineScope = rememberCoroutineScope()

    // Wake-up phase states
    var showTapHint by remember { mutableStateOf(false) }
    var goldieAwake by remember { mutableStateOf(false) }
    var showSurprise by remember { mutableStateOf(false) }
    var showHappy by remember { mutableStateOf(false) }
    var showAccents by remember { mutableStateOf(false) }
    var showBubble by remember { mutableStateOf(false) }
    var typedLine1 by remember { mutableStateOf("") }
    var typedLine2 by remember { mutableStateOf("") }
    var showButton by remember { mutableStateOf(false) }
    var showParticles by remember { mutableStateOf(false) }
    var hasAnimated by remember { mutableStateOf(false) }

    // Post-QR greeting phase
    var showGreeting by remember { mutableStateOf(false) }
    var typedGreeting by remember { mutableStateOf("") }

    // Easter egg (only active between wake-up complete and QR scan)
    var sequenceComplete by remember { mutableStateOf(false) }
    var currentExpression by remember { mutableIntStateOf(R.drawable.goldie_happy) }
    var goldieBounceTarget by remember { mutableFloatStateOf(1f) }
    var resetJob by remember { mutableStateOf<Job?>(null) }
    var expressionIndex by remember { mutableIntStateOf(0) }

    val line1Text = "Oh hey — you woke me up!"
    val line2Text = "I'm Goldie. What's your name?"

    val expressions = remember {
        listOf(
            R.drawable.goldie_wink, R.drawable.goldie_skeptic,
            R.drawable.goldie_sleuth, R.drawable.goldie_nervous,
            R.drawable.goldie_scared, R.drawable.goldie_grumpy,
            R.drawable.goldie_surprise, R.drawable.goldie_serious,
            R.drawable.goldie_stick, R.drawable.goldie_sleepy,
            R.drawable.goldie_happy
        )
    }

    // Per-expression vertical offset (dp) to keep Goldie's nose centered during transitions.
    // Positive = shift down, negative = shift up. Tune visually on device.
    val noseOffsets = remember {
        mapOf(
            R.drawable.goldie_sleepy_no_z to 0f,
            R.drawable.goldie_surprise to 0f,
            R.drawable.goldie_happy to 0f,
            R.drawable.goldie_wink to 0f,
            R.drawable.goldie_skeptic to 0f,
            R.drawable.goldie_sleuth to 0f,
            R.drawable.goldie_nervous to 0f,
            R.drawable.goldie_scared to 0f,
            R.drawable.goldie_grumpy to 0f,
            R.drawable.goldie_serious to 0f,
            R.drawable.goldie_stick to 0f,
            R.drawable.goldie_sleepy to 0f,
        )
    }

    // Animate sleepy alpha
    val sleepyAlpha by animateFloatAsState(
        targetValue = if (goldieAwake) 0f else 1f,
        animationSpec = tween(durationMillis = 400),
        label = "sleepyAlpha"
    )

    // Animate surprise expression
    val surpriseAlpha by animateFloatAsState(
        targetValue = if (showSurprise) 1f else 0f,
        animationSpec = tween(durationMillis = 300),
        label = "surpriseAlpha"
    )
    val surpriseScale by animateFloatAsState(
        targetValue = if (showSurprise) 1.05f else 0.8f,
        animationSpec = spring(dampingRatio = 0.6f, stiffness = Spring.StiffnessMediumLow),
        label = "surpriseScale"
    )

    // Animate happy expression
    val happyAlpha by animateFloatAsState(
        targetValue = if (showHappy) 1f else 0f,
        animationSpec = tween(durationMillis = 500),
        label = "happyAlpha"
    )
    val happyScale by animateFloatAsState(
        targetValue = if (showHappy) 1f else 0.8f,
        animationSpec = spring(dampingRatio = 0.7f, stiffness = Spring.StiffnessMediumLow),
        label = "happyScale"
    )

    // Bounce for easter egg tap
    val bounceScale by animateFloatAsState(
        targetValue = goldieBounceTarget,
        animationSpec = spring(dampingRatio = 0.5f, stiffness = Spring.StiffnessMedium),
        label = "bounceScale"
    )

    // Tap hint pulse
    val infinitePulse = rememberInfiniteTransition(label = "hintPulse")
    val hintAlpha by infinitePulse.animateFloat(
        initialValue = 0.5f,
        targetValue = 0.9f,
        animationSpec = infiniteRepeatable(
            animation = tween(1200, easing = EaseInOut),
            repeatMode = RepeatMode.Reverse
        ),
        label = "hintAlpha"
    )

    val particles = remember {
        listOf(
            ParticleData(R.drawable.goldie_star, 14.dp, (-150).dp, 8000, 0),
            ParticleData(R.drawable.goldie_star, 18.dp, (-120).dp, 9500, 800),
            ParticleData(R.drawable.goldie_star, 12.dp, (-90).dp, 7500, 300),
            ParticleData(R.drawable.goldie_star, 16.dp, (-60).dp, 10000, 1500),
            ParticleData(R.drawable.goldie_star, 20.dp, (-30).dp, 8500, 500),
            ParticleData(R.drawable.goldie_star, 14.dp, 0.dp, 9000, 2000),
            ParticleData(R.drawable.goldie_star, 16.dp, 30.dp, 7000, 200),
            ParticleData(R.drawable.goldie_star, 12.dp, 60.dp, 10500, 1800),
            ParticleData(R.drawable.goldie_star, 18.dp, 90.dp, 11000, 2500),
            ParticleData(R.drawable.goldie_star, 15.dp, 120.dp, 8000, 1000),
            ParticleData(R.drawable.goldie_star, 13.dp, 150.dp, 9500, 600),
            ParticleData(R.drawable.goldie_star, 20.dp, (-140).dp, 7500, 3000),
            ParticleData(R.drawable.goldie_star, 16.dp, (-110).dp, 10000, 1200),
            ParticleData(R.drawable.goldie_star, 14.dp, (-40).dp, 8500, 2200),
            ParticleData(R.drawable.goldie_star, 12.dp, 40.dp, 9000, 900),
            ParticleData(R.drawable.goldie_star, 18.dp, 110.dp, 7000, 3500),
            ParticleData(R.drawable.goldie_star, 15.dp, (-70).dp, 8000, 1700),
            ParticleData(R.drawable.goldie_star, 13.dp, 70.dp, 9500, 400),
            ParticleData(R.drawable.goldie_star, 17.dp, (-20).dp, 10000, 2800),
            ParticleData(R.drawable.goldie_star, 11.dp, 140.dp, 8500, 1300)
        )
    }


    // Detect scannedFirstName → play greeting animation
    LaunchedEffect(scannedFirstName) {
        if (scannedFirstName != null && !showGreeting) {
            // Jump to awake state if not already
            goldieAwake = true
            showHappy = true
            showAccents = true
            showBubble = true
            showParticles = true
            showButton = false

            // Goldie happy + bounce
            currentExpression = R.drawable.goldie_happy
            goldieBounceTarget = 1.1f
            delay(200)
            goldieBounceTarget = 1f

            // Swap to greeting mode
            showGreeting = true
            delay(300)

            // Typewriter the greeting
            val greetingText = "$scannedFirstName? Cool name. Let's do this."
            for (char in greetingText) {
                typedGreeting += char
                delay(40)
            }

            // Settle to happy
            delay(500)
            currentExpression = R.drawable.goldie_happy

            // Brief pause, then auto-proceed
            delay(1000)
            onGreetingComplete()
        }
    }

    // Normal wake-up: show tap hint after 2s
    LaunchedEffect(Unit) {
        if (scannedFirstName != null) return@LaunchedEffect // greeting mode handles state
        if (hasAnimated) {
            goldieAwake = true
            showHappy = true
            showAccents = true
            showBubble = true
            showParticles = true
            typedLine1 = line1Text
            typedLine2 = line2Text
            showButton = true
            sequenceComplete = true
            currentExpression = R.drawable.goldie_happy
        } else {
            hasAnimated = true
            delay(2000)
            showTapHint = true
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground()
    ) {
        if (showParticles) {
            particles.forEach { particle ->
                FloatingParticle(
                    drawableRes = particle.drawableRes,
                    size = particle.size,
                    xOffset = particle.xOffset,
                    duration = particle.duration,
                    delayMs = particle.delayMs
                )
            }
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 30.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.weight(1f))

            // Speech bubble ABOVE Goldie
            Box(modifier = Modifier.heightIn(min = 140.dp)) {
                androidx.compose.animation.AnimatedVisibility(
                    visible = showBubble,
                    enter = fadeIn(tween(300))
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Surface(
                            shape = RoundedCornerShape(20.dp),
                            color = Color.White.copy(alpha = 0.15f),
                            tonalElevation = 0.dp
                        ) {
                            Column(
                                modifier = Modifier.padding(horizontal = 24.dp, vertical = 16.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                if (showGreeting) {
                                    // Post-QR: "Nice to meet you, Name!"
                                    Text(
                                        text = typedGreeting,
                                        fontSize = 20.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Color.White,
                                        textAlign = TextAlign.Center,
                                        fontFamily = NunitoFamily
                                    )
                                } else {
                                    // Pre-QR: intro + "What's your name?"
                                    Text(
                                        text = typedLine1,
                                        fontSize = 20.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Color.White,
                                        textAlign = TextAlign.Center,
                                        fontFamily = NunitoFamily
                                    )

                                    if (typedLine2.isNotEmpty()) {
                                        Text(
                                            text = typedLine2,
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = Color.White.copy(alpha = 0.7f),
                                            textAlign = TextAlign.Center,
                                            fontFamily = NunitoFamily,
                                            modifier = Modifier.padding(top = 6.dp)
                                        )
                                    }
                                }
                            }
                        }

                        // Triangle tail pointing down
                        Box(
                            modifier = Modifier
                                .width(20.dp)
                                .height(10.dp)
                        ) {
                            androidx.compose.foundation.Canvas(
                                modifier = Modifier.fillMaxSize()
                            ) {
                                val path = androidx.compose.ui.graphics.Path().apply {
                                    moveTo(0f, 0f)
                                    lineTo(size.width / 2, size.height)
                                    lineTo(size.width, 0f)
                                    close()
                                }
                                drawPath(path, Color.White.copy(alpha = 0.15f))
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            // Goldie mascot
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .clickable(
                        indication = null,
                        interactionSource = remember { MutableInteractionSource() }
                    ) {
                        if (!goldieAwake) {
                            // Wake-up sequence
                            showTapHint = false
                            goldieAwake = true
                            showSurprise = true

                            coroutineScope.launch {
                                delay(500)
                                showParticles = true

                                delay(1000)
                                showSurprise = false
                                showHappy = true

                                delay(300)
                                showAccents = true

                                delay(500)
                                showBubble = true

                                delay(300)
                                for (char in line1Text) {
                                    typedLine1 += char
                                    delay(40)
                                }

                                delay(400)
                                for (char in line2Text) {
                                    typedLine2 += char
                                    delay(40)
                                }

                                delay(400)
                                showButton = true
                                sequenceComplete = true
                            }
                        } else if (sequenceComplete && !showGreeting) {
                            // Easter egg tap
                            resetJob?.cancel()
                            currentExpression = expressions[expressionIndex % expressions.size]
                            expressionIndex++

                            goldieBounceTarget = 1.1f
                            resetJob = coroutineScope.launch {
                                delay(200)
                                goldieBounceTarget = 1f
                                delay(3000)
                                currentExpression = R.drawable.goldie_happy
                                expressionIndex = 0
                            }
                        }
                    }
            ) {
                // Images offset to align on Goldie's nose during transitions
                Image(
                    painter = painterResource(R.drawable.goldie_sleepy_no_z),
                    contentDescription = "Sleeping Goldie",
                    modifier = Modifier
                        .size(280.dp)
                        .offset(y = (noseOffsets[R.drawable.goldie_sleepy_no_z] ?: 0f).dp)
                        .alpha(sleepyAlpha),
                    contentScale = ContentScale.Fit
                )

                if (!goldieAwake) {
                    FloatingZs()
                }

                Image(
                    painter = painterResource(R.drawable.goldie_surprise),
                    contentDescription = "Surprised Goldie",
                    modifier = Modifier
                        .size(280.dp)
                        .offset(y = (noseOffsets[R.drawable.goldie_surprise] ?: 0f).dp)
                        .graphicsLayer(
                            alpha = surpriseAlpha,
                            scaleX = surpriseScale,
                            scaleY = surpriseScale
                        ),
                    contentScale = ContentScale.Fit
                )

                Image(
                    painter = painterResource(currentExpression),
                    contentDescription = "Goldie",
                    modifier = Modifier
                        .size(280.dp)
                        .offset(y = (noseOffsets[currentExpression] ?: 0f).dp)
                        .graphicsLayer(
                            alpha = happyAlpha,
                            scaleX = happyScale * bounceScale,
                            scaleY = happyScale * bounceScale
                        ),
                    contentScale = ContentScale.Fit
                )
            }

            Spacer(modifier = Modifier.height(12.dp))

            // "tap to wake" hint (only while sleeping)
            if (!goldieAwake) {
                AnimatedVisibility(
                    visible = showTapHint,
                    enter = fadeIn(tween(500))
                ) {
                    Text(
                        text = "tap to wake",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Medium,
                        color = Color.White,
                        fontFamily = NunitoFamily,
                        modifier = Modifier.alpha(hintAlpha)
                    )
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            // Scan QR Code button (hidden during greeting)
            if (!showGreeting) {
                AnimatedVisibility(
                    visible = showButton,
                    enter = fadeIn(tween(300)) + slideInVertically(
                        animationSpec = spring(
                            dampingRatio = 0.7f,
                            stiffness = Spring.StiffnessMediumLow
                        ),
                        initialOffsetY = { it / 2 }
                    )
                ) {
                    Button(
                        onClick = onQrSelected,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp)
                            .height(56.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = StatusAllowed),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(
                            Icons.Default.QrCodeScanner,
                            contentDescription = null,
                            modifier = Modifier.size(22.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            "Scan QR Code",
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = NunitoFamily
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.weight(1f))
        }
    }
}

/** Three animated "Z" texts that float upward and fade out in a staggered loop. */
@Composable
private fun FloatingZs() {
    val zData = remember {
        listOf(
            Triple(0, 80.dp, 24.sp),
            Triple(600, 100.dp, 18.sp),
            Triple(1200, 120.dp, 14.sp)
        )
    }

    Box(modifier = Modifier.offset(y = (-100).dp)) {
        zData.forEach { (delayMs, xOffset, fontSize) ->
            val infiniteTransition = rememberInfiniteTransition(label = "z_$delayMs")

            val yOffset by infiniteTransition.animateFloat(
                initialValue = 0f,
                targetValue = -60f,
                animationSpec = infiniteRepeatable(
                    animation = tween(1800, easing = EaseOut),
                    repeatMode = RepeatMode.Restart,
                    initialStartOffset = StartOffset(delayMs)
                ),
                label = "zY_$delayMs"
            )

            val alpha by infiniteTransition.animateFloat(
                initialValue = 0.8f,
                targetValue = 0f,
                animationSpec = infiniteRepeatable(
                    animation = tween(1800, easing = EaseOut),
                    repeatMode = RepeatMode.Restart,
                    initialStartOffset = StartOffset(delayMs)
                ),
                label = "zAlpha_$delayMs"
            )

            val scale by infiniteTransition.animateFloat(
                initialValue = 1f,
                targetValue = 0.5f,
                animationSpec = infiniteRepeatable(
                    animation = tween(1800, easing = EaseOut),
                    repeatMode = RepeatMode.Restart,
                    initialStartOffset = StartOffset(delayMs)
                ),
                label = "zScale_$delayMs"
            )

            Text(
                text = "Z",
                fontSize = fontSize,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                modifier = Modifier
                    .offset(x = xOffset)
                    .graphicsLayer(
                        translationY = with(LocalDensity.current) { yOffset.dp.toPx() },
                        scaleX = scale,
                        scaleY = scale,
                        alpha = alpha
                    )
            )
        }
    }
}

