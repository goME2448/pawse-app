/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file GoldieComponents.kt
 * @description Shared reusable Goldie mascot components for onboarding screens.
 *              Includes floating particles, speech bubble,
 *              and the GoldieMascotWithBubble used across permission and setup screens.
 * @module student/ui/components
 */
package com.pawseapp.student.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.*
import androidx.compose.animation.fadeIn
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.res.painterResource
import com.pawseapp.student.R
import com.pawseapp.student.ui.theme.NunitoFamily
import kotlinx.coroutines.delay

/** Data class for floating particle configuration. */
data class ParticleData(
    val drawableRes: Int,
    val size: Dp,
    val xOffset: Dp,
    val duration: Int,
    val delayMs: Int
)

/** Default 8 particles for permission/setup screens (lighter than welcome's 20). */
val permissionScreenParticles = listOf(
    ParticleData(R.drawable.goldie_star, 14.dp, (-140).dp, 9000, 0),
    ParticleData(R.drawable.goldie_star,  12.dp, (-70).dp,  8000, 1000),
    ParticleData(R.drawable.goldie_star, 16.dp, (-20).dp,  10000, 2000),
    ParticleData(R.drawable.goldie_star, 18.dp, 50.dp,     8500, 500),
    ParticleData(R.drawable.goldie_star,  14.dp, 100.dp,    9500, 1500),
    ParticleData(R.drawable.goldie_star, 13.dp, 140.dp,    7500, 2500),
    ParticleData(R.drawable.goldie_star,  15.dp, (-100).dp, 10500, 3000),
    ParticleData(R.drawable.goldie_star, 11.dp, 30.dp,     8000, 1800)
)


/** A single floating particle (star or paw) that drifts upward with rotation. */
@Composable
fun FloatingParticle(
    drawableRes: Int,
    size: Dp,
    xOffset: Dp,
    duration: Int,
    delayMs: Int
) {
    val screenHeight = LocalConfiguration.current.screenHeightDp.dp
    val infiniteTransition = rememberInfiniteTransition(label = "particle_$xOffset")

    val yOffset by infiniteTransition.animateFloat(
        initialValue = screenHeight.value + 100f,
        targetValue = -100f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = duration, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
            initialStartOffset = StartOffset(delayMs)
        ),
        label = "particleY_$xOffset"
    )

    val rotation by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = duration, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
            initialStartOffset = StartOffset(delayMs)
        ),
        label = "particleRot_$xOffset"
    )

    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
    ) {
        Image(
            painter = painterResource(drawableRes),
            contentDescription = null,
            modifier = Modifier
                .size(size)
                .graphicsLayer(
                    translationX = with(LocalDensity.current) { xOffset.toPx() },
                    translationY = with(LocalDensity.current) { yOffset.dp.toPx() },
                    rotationZ = rotation,
                    alpha = 0.25f
                ),
            contentScale = ContentScale.Fit
        )
    }
}

/** Background overlay of 8 floating particles for permission screens. */
@Composable
fun PermissionParticlesBackground(modifier: Modifier = Modifier) {
    Box(modifier = modifier) {
        permissionScreenParticles.forEach { particle ->
            FloatingParticle(
                drawableRes = particle.drawableRes,
                size = particle.size,
                xOffset = particle.xOffset,
                duration = particle.duration,
                delayMs = particle.delayMs
            )
        }
    }
}

/**
 * Goldie mascot with speech bubble for permission and setup screens.
 *
 * @param expression Drawable resource for Goldie's current expression
 * @param speechText Text displayed in the speech bubble
 * @param size Size of the Goldie image
 * @param showBubble Whether to show the speech bubble
 * @param bounceScale Current bounce scale (animate externally)
 */
@Composable
fun GoldieMascotWithBubble(
    expression: Int,
    speechText: String,
    size: Dp = 160.dp,
    showBubble: Boolean = true,
    bounceScale: Float = 1f
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        // Speech bubble
        AnimatedVisibility(
            visible = showBubble,
            enter = fadeIn(tween(300))
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = Color.White.copy(alpha = 0.15f),
                    tonalElevation = 0.dp
                ) {
                    Text(
                        text = speechText,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                        textAlign = TextAlign.Center,
                        fontFamily = NunitoFamily,
                        modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp)
                    )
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
                            lineTo(this@Canvas.size.width / 2, this@Canvas.size.height)
                            lineTo(this@Canvas.size.width, 0f)
                            close()
                        }
                        drawPath(path, Color.White.copy(alpha = 0.15f))
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(6.dp))

        Image(
            painter = painterResource(expression),
            contentDescription = "Goldie",
            modifier = Modifier
                .size(size)
                .graphicsLayer(
                    scaleX = bounceScale,
                    scaleY = bounceScale
                ),
            contentScale = ContentScale.Fit
        )
    }
}
