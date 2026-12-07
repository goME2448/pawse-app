/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SetupCompleteScreen.kt
 * @description Final onboarding screen featuring Goldie with speech bubble,
 *              floating particles, "All Done!" title, orange warning card,
 *              and slide-to-pawse gesture with haptic feedback.
 *              On slide complete: Goldie bounces, crossfades to GoldieStick,
 *              speech changes to "See ya later!", 600ms pause, then advance.
 * @module student/ui/onboarding
 */
package com.pawseapp.student.ui.onboarding

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pawseapp.student.R
import com.pawseapp.student.ui.components.GoldieMascotWithBubble
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.theme.PawsePurple
import com.pawseapp.student.ui.theme.NunitoFamily
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * Final onboarding screen with Goldie mascot, speech bubble, floating particles,
 * "All Done!" title, orange warning card, and slide-to-pawse gesture.
 * On slide complete: Goldie bounces to GoldieStick, says "See ya later!", then advances.
 */
@Composable
fun SetupCompleteScreen(onComplete: () -> Unit) {
    val density = LocalDensity.current
    val haptic = LocalHapticFeedback.current
    val coroutineScope = rememberCoroutineScope()

    var sliderOffset by remember { mutableFloatStateOf(0f) }
    var sliderWidth by remember { mutableIntStateOf(0) }
    val thumbSize = 60.dp
    val sliderHeight = 70.dp
    val thumbSizePx = with(density) { thumbSize.toPx() }
    val maxOffset = (sliderWidth - thumbSizePx - with(density) { 10.dp.toPx() }).coerceAtLeast(0f)
    val progress = if (maxOffset > 0) sliderOffset / maxOffset else 0f
    var completed by remember { mutableStateOf(false) }
    var lastHapticThreshold by remember { mutableFloatStateOf(0f) }

    // Goldie state
    var currentExpression by remember { mutableIntStateOf(R.drawable.goldie_wink) }
    var goldieSpeechText by remember { mutableStateOf("You survived setup. Honestly impressive.") }
    var goldieBounceTarget by remember { mutableFloatStateOf(1f) }
    val bounceScale by animateFloatAsState(
        targetValue = goldieBounceTarget,
        animationSpec = spring(dampingRatio = 0.5f, stiffness = Spring.StiffnessMedium),
        label = "completeBounce"
    )

    val animatedOffset by animateFloatAsState(
        targetValue = if (completed) maxOffset else sliderOffset,
        animationSpec = if (completed) {
            spring(dampingRatio = 0.6f, stiffness = Spring.StiffnessMediumLow)
        } else {
            tween(durationMillis = 0)
        },
        label = "slider"
    )

    val snapBackOffset by animateFloatAsState(
        targetValue = sliderOffset,
        animationSpec = spring(dampingRatio = 0.6f, stiffness = Spring.StiffnessMediumLow),
        label = "snapBack"
    )

    val draggableState = rememberDraggableState { delta ->
        if (!completed) {
            val newOffset = (sliderOffset + delta).coerceIn(0f, maxOffset)

            if (sliderOffset == 0f && newOffset > 0f) {
                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
            }

            if (maxOffset > 0) {
                val newProgress = newOffset / maxOffset
                val threshold = floor(newProgress * 4f) / 4f
                if (threshold > lastHapticThreshold) {
                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                    lastHapticThreshold = threshold
                }
            }

            sliderOffset = newOffset
        }
    }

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
                expression = currentExpression,
                speechText = goldieSpeechText,
                size = 160.dp,
                bounceScale = bounceScale
            )

            Spacer(modifier = Modifier.height(20.dp))

            // Orange warning card
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(
                        color = Color(0xFFFF9500).copy(alpha = 0.15f),
                        shape = RoundedCornerShape(12.dp)
                    )
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.Warning,
                        contentDescription = null,
                        tint = Color(0xFFFF9500),
                        modifier = Modifier.size(18.dp)
                    )
                    Text(
                        text = "Don't delete Pawse.",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                        fontFamily = NunitoFamily
                    )
                }
                Text(
                    text = "Seriously — if you try to, your teacher gets notified, and you'll have to redo the entire setup. It's a hassle for everyone. You've been warned!",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium,
                    color = Color.White.copy(alpha = 0.8f),
                    fontFamily = NunitoFamily
                )
            }

            Spacer(modifier = Modifier.weight(1f))

            // "Slide to Pawse" slider
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(sliderHeight)
                    .clip(RoundedCornerShape(sliderHeight / 2))
                    .background(Color.White.copy(alpha = 0.1f))
                    .border(
                        width = 2.dp,
                        color = Color.White.copy(alpha = 0.2f),
                        shape = RoundedCornerShape(sliderHeight / 2)
                    )
                    .onSizeChanged { sliderWidth = it.width }
                    .draggable(
                        state = draggableState,
                        orientation = Orientation.Horizontal,
                        onDragStopped = {
                            if (progress > 0.8f && !completed) {
                                completed = true
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)

                                // Goldie reacts on slide complete
                                coroutineScope.launch {
                                    currentExpression = R.drawable.goldie_stick
                                    goldieSpeechText = "Later. Don't miss me too much."
                                    goldieBounceTarget = 1.15f
                                    delay(200)
                                    goldieBounceTarget = 1f
                                    delay(400)
                                    onComplete()
                                }
                            } else if (!completed) {
                                sliderOffset = 0f
                                lastHapticThreshold = 0f
                                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            }
                        }
                    )
            ) {
                // Progress fill behind thumb
                Box(
                    modifier = Modifier
                        .fillMaxHeight()
                        .width(
                            with(density) {
                                ((if (completed) animatedOffset else snapBackOffset) + thumbSizePx).toDp()
                            }
                        )
                        .clip(RoundedCornerShape(sliderHeight / 2))
                        .background(
                            Brush.horizontalGradient(
                                colors = listOf(
                                    Color.Blue.copy(alpha = 0.6f),
                                    PawsePurple.copy(alpha = 0.6f)
                                )
                            )
                        )
                )

                // "Slide to Pawse" label
                if (!completed) {
                    Box(
                        modifier = Modifier.fillMaxSize(),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "Slide to Pawse",
                            fontSize = 18.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Color.White.copy(
                                alpha = (1f - progress * 2.5f).coerceIn(0f, 0.5f)
                            ),
                            fontFamily = NunitoFamily
                        )
                    }
                }

                // Thumb
                Box(
                    modifier = Modifier
                        .offset {
                            IntOffset(
                                (if (completed) animatedOffset else snapBackOffset)
                                    .roundToInt(),
                                0
                            )
                        }
                        .padding(5.dp)
                        .size(thumbSize)
                        .shadow(
                            elevation = 5.dp,
                            shape = CircleShape,
                            ambientColor = Color.Black.copy(alpha = 0.3f)
                        )
                        .clip(CircleShape)
                        .background(
                            Brush.horizontalGradient(
                                colors = listOf(Color.Blue, PawsePurple)
                            )
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = if (completed) Icons.Default.Check
                        else Icons.AutoMirrored.Filled.ArrowForward,
                        contentDescription = "Slide",
                        tint = Color.White,
                        modifier = Modifier.size(24.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(50.dp))
        }
    }
}
