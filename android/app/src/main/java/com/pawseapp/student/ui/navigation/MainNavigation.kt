/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MainNavigation.kt
 * @description Custom floating pill tab bar with liquid-glass-style smooth sliding indicator
 * @module student/ui/navigation
 */
package com.pawseapp.student.ui.navigation

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.zIndex
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import android.content.Intent
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import com.pawseapp.student.service.PawseForegroundService
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.dashboard.DashboardScreen
import com.pawseapp.student.ui.schedule.ScheduleScreen
import com.pawseapp.student.ui.settings.SettingsScreen
import com.pawseapp.student.ui.theme.NunitoFamily
import dev.chrisbanes.haze.HazeTint
import dev.chrisbanes.haze.hazeEffect
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import kotlin.math.abs

private val TabSelectedBlue = Color(0xFF5B8AF5)
private val TabUnselected = Color.White.copy(alpha = 0.6f)

data class BottomNavItem(
    val tab: MainTab,
    val icon: ImageVector
)

val bottomNavItems = listOf(
    BottomNavItem(MainTab.Dashboard, Icons.Default.Home),
    BottomNavItem(MainTab.Schedule, Icons.Default.CalendarMonth),
    BottomNavItem(MainTab.Settings, Icons.Default.Settings)
)

/**
 * Main app scaffold with a custom floating pill-shaped bottom tab bar.
 * All screens stay composed simultaneously (like iOS TabView) for instant switching.
 * The selection indicator follows the finger continuously during drags
 * for a liquid-glass feel, then springs to the final tab on release.
 */
@Composable
fun MainNavigation() {
    val haptic = LocalHapticFeedback.current
    val hazeState = rememberHazeState()

    // Start the foreground service when the main app is shown (post-onboarding)
    val context = LocalContext.current
    LaunchedEffect(Unit) {
        val intent = Intent(context, PawseForegroundService::class.java)
        ContextCompat.startForegroundService(context, intent)
    }

    var targetIndex by remember { mutableIntStateOf(0) }
    // Track visited tabs so we only compose screens on first visit (lazy init)
    var visitedTabs by remember { mutableStateOf(setOf(0)) }
    LaunchedEffect(targetIndex) { visitedTabs = visitedTabs + targetIndex }

    val tabCount = bottomNavItems.size
    var barWidthPx by remember { mutableIntStateOf(0) }

    var dragPosition by remember { mutableStateOf<Float?>(null) }
    var lastHapticTab by remember { mutableIntStateOf(0) }

    val isDragging = dragPosition != null
    val effectiveTarget = dragPosition ?: targetIndex.toFloat()
    val currentPillPos by animateFloatAsState(
        targetValue = effectiveTarget,
        animationSpec = if (isDragging) {
            snap()
        } else {
            spring(
                dampingRatio = Spring.DampingRatioLowBouncy,
                stiffness = Spring.StiffnessMedium
            )
        },
        label = "pillPos"
    )

    fun navigateToTab(index: Int) {
        targetIndex = index
    }

    fun xToFloatIndex(x: Float): Float {
        if (barWidthPx <= 0) return 0f
        val tabWidth = barWidthPx.toFloat() / tabCount
        return ((x / tabWidth) - 0.5f).coerceIn(0f, (tabCount - 1).toFloat())
    }

    fun xToTabIndex(x: Float): Int {
        if (barWidthPx <= 0) return 0
        val tabWidth = barWidthPx.toFloat() / tabCount
        return (x / tabWidth).toInt().coerceIn(0, tabCount - 1)
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground()
    ) {
        // All screens stay composed — only the selected one is visible.
        // This eliminates recomposition lag on tab switch (like iOS TabView).
        // hazeSource marks this content for backdrop blur behind the nav pill.
        Box(
            modifier = Modifier
                .fillMaxSize()
                .hazeSource(state = hazeState)
        ) {
            bottomNavItems.forEachIndexed { index, item ->
                if (index in visitedTabs) {
                    key(item.tab.route) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .zIndex(if (index == targetIndex) 1f else 0f)
                                .graphicsLayer {
                                    alpha = if (index == targetIndex) 1f else 0f
                                }
                        ) {
                            when (index) {
                                0 -> DashboardScreen()
                                1 -> ScheduleScreen()
                                2 -> SettingsScreen()
                            }
                        }
                    }
                }
            }
        }

        // Floating pill tab bar — bottom padding accounts for system nav bar (Samsung 3-button, gesture pill, etc.)
        val navBarBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        val pillOverflow = 6.dp
        Box(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(start = 62.dp, end = 62.dp, bottom = navBarBottom + 12.dp)
                .fillMaxWidth()
                .height(64.dp)
                .onSizeChanged { barWidthPx = it.width }
                .pointerInput(Unit) {
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        dragPosition = xToFloatIndex(down.position.x)
                        lastHapticTab = xToTabIndex(down.position.x)

                        while (true) {
                            val event = awaitPointerEvent()
                            val pointer = event.changes.firstOrNull() ?: break

                            if (!pointer.pressed) {
                                val nearestTab = (dragPosition!! + 0.5f)
                                    .toInt().coerceIn(0, tabCount - 1)
                                dragPosition = null
                                navigateToTab(nearestTab)
                                break
                            }

                            dragPosition = xToFloatIndex(pointer.position.x)

                            val currentTab = xToTabIndex(pointer.position.x)
                            if (currentTab != lastHapticTab) {
                                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                lastHapticTab = currentTab
                            }

                            pointer.consume()
                        }
                    }
                }
        ) {
            // Layer 1: Bar background — clipped with haze + border
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .shadow(
                        elevation = 12.dp,
                        shape = RoundedCornerShape(32.dp),
                        ambientColor = Color.Black.copy(alpha = 0.4f),
                        spotColor = Color.Black.copy(alpha = 0.4f)
                    )
                    .clip(RoundedCornerShape(32.dp))
                    .hazeEffect(state = hazeState) {
                        blurRadius = 12.dp
                        noiseFactor = 0.04f
                        tints = listOf(HazeTint(Color.Black.copy(alpha = 0.25f)))
                    }
                    .border(
                        width = 1.dp,
                        color = Color.White.copy(alpha = 0.12f),
                        shape = RoundedCornerShape(32.dp)
                    )
            )

            // Layer 2: Pill indicator — un-clipped so it can bulge beyond the bar during drag
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer { clip = false }
                    .drawBehind {
                        if (barWidthPx > 0) {
                            val tabWidth = size.width / tabCount
                            val pillInset = 5.dp.toPx()
                            val overflowPx = if (isDragging) pillOverflow.toPx() else 0f
                            val rawPillX = currentPillPos * tabWidth + pillInset - overflowPx
                            val rawPillWidth = tabWidth - pillInset * 2 + overflowPx * 2
                            val pillX = rawPillX.coerceAtLeast(0f)
                            val pillRight = (rawPillX + rawPillWidth).coerceAtMost(size.width)
                            val pillWidth = pillRight - pillX
                            val pillHeight = size.height - pillInset * 2 + overflowPx * 2
                            val pillY = pillInset - overflowPx
                            drawRoundRect(
                                color = Color.White.copy(alpha = if (isDragging) 0.16f else 0.12f),
                                topLeft = Offset(pillX, pillY),
                                size = Size(pillWidth, pillHeight),
                                cornerRadius = CornerRadius(32.dp.toPx())
                            )
                        }
                    }
            )

            // Layer 3: Tab icons and labels
            Row(
                modifier = Modifier.fillMaxSize(),
                horizontalArrangement = Arrangement.SpaceEvenly,
                verticalAlignment = Alignment.CenterVertically
            ) {
                bottomNavItems.forEachIndexed { index, item ->
                    val proximity = (1f - abs(currentPillPos - index.toFloat())).coerceIn(0f, 1f)
                    val iconColor = lerp(TabUnselected, TabSelectedBlue, proximity)
                    val textColor = lerp(TabUnselected, TabSelectedBlue, proximity)
                    val fisheyeScale = if (isDragging) 0.92f + 0.16f * proximity * proximity else 1f

                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight()
                            .graphicsLayer {
                                scaleX = fisheyeScale
                                scaleY = fisheyeScale
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(2.dp)
                        ) {
                            Icon(
                                imageVector = item.icon,
                                contentDescription = item.tab.label,
                                tint = iconColor,
                                modifier = Modifier.size(26.dp)
                            )
                            Text(
                                text = item.tab.label,
                                fontSize = 12.sp,
                                fontWeight = if (proximity > 0.5f) FontWeight.Bold else FontWeight.Medium,
                                color = textColor,
                                fontFamily = NunitoFamily
                            )
                        }
                    }
                }
            }
        }
    }
}
