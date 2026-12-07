/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseComponents.kt
 * @description Shared composable components: gradient background, mascot image, progress bar
 * @module student/ui/components
 */
package com.pawseapp.student.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.pawseapp.student.R
import com.pawseapp.student.ui.theme.PawseGradient

/** Returns a Modifier with the Pawse purple gradient background applied. */
fun Modifier.pawseBackground(): Modifier = this.background(PawseGradient)

/** Returns a Modifier with the given brush as background. */
fun Modifier.pawseBackground(brush: Brush): Modifier = this.background(brush)

/**
 * Displays a mascot image at the specified size with a subtle drop shadow.
 *
 * @param drawableRes The drawable resource ID for the mascot PNG
 * @param size The width and height of the image
 * @param contentDescription Accessibility description
 */
@Composable
fun MascotImage(
    @DrawableRes drawableRes: Int,
    size: Dp = 170.dp,
    contentDescription: String = "Mascot",
    modifier: Modifier = Modifier
) {
    Image(
        painter = painterResource(id = drawableRes),
        contentDescription = contentDescription,
        modifier = modifier.size(size),
        contentScale = ContentScale.Fit
    )
}

/**
 * A rounded progress bar matching the iOS design: 10dp tall with a gray track
 * and a colored fill.
 *
 * @param progress The fill percentage (0f to 1f)
 * @param statusColor The color of the filled portion
 * @param modifier Optional modifier overrides
 */
@Composable
fun StatusProgressBar(
    progress: Float,
    statusColor: Color,
    modifier: Modifier = Modifier
) {
    val shape = RoundedCornerShape(5.dp)
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(10.dp)
            .clip(shape)
            .background(Color.White.copy(alpha = 0.3f))
    ) {
        Box(
            modifier = Modifier
                .fillMaxHeight()
                .fillMaxWidth(fraction = progress.coerceIn(0f, 1f))
                .clip(shape)
                .background(statusColor)
        )
    }
}

/** Helper to resolve mascot drawable resource from status. */
object MascotRes {
    val restricted = R.drawable.goldie_serious
    val allowed = R.drawable.goldie_happy
    val exception = R.drawable.goldie_wink

    /** All available expressions for tap-to-cycle easter egg. */
    val allExpressions = listOf(
        R.drawable.goldie_happy, R.drawable.goldie_wink, R.drawable.goldie_skeptic,
        R.drawable.goldie_sleuth, R.drawable.goldie_nervous, R.drawable.goldie_scared,
        R.drawable.goldie_grumpy, R.drawable.goldie_sleepy, R.drawable.goldie_serious,
        R.drawable.goldie_surprise, R.drawable.goldie_stick
    )

    /** Expressions paired with each rotating restricted message. */
    val restrictedVariants = listOf(
        R.drawable.goldie_serious,   // Dialed In
        R.drawable.goldie_grumpy,    // Pawsed
        R.drawable.goldie_sleuth,    // Locked In
        R.drawable.goldie_stick,     // In the Zone
        R.drawable.goldie_skeptic,   // Focus Mode
        R.drawable.goldie_surprise,  // Heads Up
        R.drawable.goldie_serious,   // All Eyes Forward
        R.drawable.goldie_nervous,   // Game Face On
    )

    /** Expressions paired with each rotating allowed message. */
    val allowedVariants = listOf(
        R.drawable.goldie_happy,     // No Active Shields
        R.drawable.goldie_wink,      // Free Range
        R.drawable.goldie_happy,     // You're Good
        R.drawable.goldie_surprise,  // All Clear
    )
}
