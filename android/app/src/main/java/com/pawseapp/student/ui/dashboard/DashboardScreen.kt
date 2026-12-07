/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DashboardScreen.kt
 * @description Main dashboard screen matching iOS design: gradient background, mascot, status, countdown, progress bar
 * @module student/ui/dashboard
 */
package com.pawseapp.student.ui.dashboard

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import kotlinx.coroutines.launch
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.pawseapp.student.data.model.PeriodContext
import com.pawseapp.student.data.model.RestrictionStatus
import com.pawseapp.student.ui.components.MascotImage
import com.pawseapp.student.ui.components.MascotRes
import com.pawseapp.student.ui.components.StatusProgressBar
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.theme.*

/**
 * Main dashboard screen matching the iOS app design with gradient background,
 * mascot images, status text, countdown timer, and progress bar.
 */
@Composable
fun DashboardScreen(
    viewModel: DashboardViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsState()

    // Re-verify compliance on every foreground — catches permission revocations
    // that happen while the app is backgrounded, not just when already in ComplianceFix state
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                viewModel.checkComplianceOnResume()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    when (val state = uiState) {
        is DashboardUiState.ComplianceFix -> {
            ComplianceCheckScreen(
                issues = state.issues,
                onRetry = { viewModel.retryComplianceChecks() }
            )
        }
        is DashboardUiState.Loading -> {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .pawseBackground(),
                contentAlignment = Alignment.Center
            ) {
                CircularProgressIndicator(color = Color.White)
            }
        }
        is DashboardUiState.Error -> {
            DashboardErrorContent(
                message = state.message,
                onRetry = { viewModel.refresh() }
            )
        }
        is DashboardUiState.Loaded -> {
            val showInbox by viewModel.showNotificationInbox.collectAsState()
            val readIds by viewModel.readIds.collectAsState()
            val isRefreshing by viewModel.isRefreshing.collectAsState()

            val unreadCount = remember(readIds, viewModel.inboxNotifications) {
                viewModel.inboxNotifications.count { !readIds.contains(it.id) }
            }

            @OptIn(ExperimentalMaterial3Api::class)
            PullToRefreshBox(
                isRefreshing = isRefreshing,
                onRefresh = { viewModel.pullToRefresh() },
                modifier = Modifier.fillMaxSize()
            ) {
                Box(modifier = Modifier.fillMaxSize()) {
                    if (state.appState.emergencyOverride) {
                        EmergencyDashboard(
                            lastUpdated = state.lastUpdated,
                            onRefresh = { viewModel.refresh() }
                        )
                    } else {
                        DashboardContent(
                            appState = state.appState,
                            lastUpdated = state.lastUpdated,
                            onRefresh = { viewModel.refresh() }
                        )
                    }

                    // Notification bell — top right corner
                    NotificationBellButton(
                        unreadCount = unreadCount,
                        onClick = { viewModel.openNotificationInbox() },
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(top = 12.dp, end = 20.dp)
                    )
                }
            }

            if (showInbox) {
                NotificationInboxSheet(
                    notifications = viewModel.inboxNotifications,
                    isNotificationRead = { readIds.contains(it) },
                    onMarkRead = { viewModel.markNotificationAsRead(it) },
                    onMarkAllRead = { viewModel.markAllNotificationsAsRead() },
                    onDismiss = { viewModel.closeNotificationInbox() },
                    unreadCount = unreadCount
                )
            }
        }
    }
}

/** Error state with orange-tinted retry button matching iOS. */
@Composable
private fun DashboardErrorContent(
    message: String,
    onRetry: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground(),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier.padding(32.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Icon(
                Icons.Default.Warning,
                contentDescription = "Error",
                modifier = Modifier.size(60.dp),
                tint = Color(0xFFFF9500)
            )

            Spacer(modifier = Modifier.height(16.dp))

            Text(
                text = message,
                color = Color.White,
                textAlign = TextAlign.Center,
                style = MaterialTheme.typography.bodyLarge
            )

            Spacer(modifier = Modifier.height(24.dp))

            Button(
                onClick = onRetry,
                colors = ButtonDefaults.buttonColors(
                    containerColor = Color(0xFFFF9500).copy(alpha = 0.2f),
                    contentColor = Color(0xFFFF9500)
                ),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text("Retry", fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

/** Emergency mode dashboard: red gradient, alarm emoji, shields lifted message. */
@Composable
private fun EmergencyDashboard(
    lastUpdated: String,
    onRefresh: () -> Unit
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground(EmergencyGradient)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(32.dp)
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center
        ) {
            Spacer(modifier = Modifier.weight(1f))

            Text(
                text = "\uD83D\uDEA8",
                fontSize = 120.sp
            )

            Spacer(modifier = Modifier.height(24.dp))

            Text(
                text = "Emergency Mode",
                fontSize = 42.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.height(8.dp))

            Text(
                text = "All Shields Lifted",
                fontSize = 24.sp,
                color = Color.White.copy(alpha = 0.8f),
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.weight(1f))

            DashboardFooter(lastUpdated = lastUpdated, onRefresh = onRefresh)
        }
    }
}

/** Main dashboard content matching iOS layout. */
@Composable
private fun DashboardContent(
    appState: com.pawseapp.student.data.model.AppState,
    lastUpdated: String,
    onRefresh: () -> Unit
) {
    val statusColor = when (appState.restrictionStatus) {
        RestrictionStatus.RESTRICTED -> StatusRestricted
        RestrictionStatus.ALLOWED -> StatusAllowed
        RestrictionStatus.EXCEPTION -> StatusException
    }

    // Animate tint transitions matching iOS .easeInOut
    val animatedTint by animateColorAsState(
        targetValue = statusColor.copy(alpha = 0.15f),
        animationSpec = tween(durationMillis = 400),
        label = "statusTint"
    )

    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground()
    ) {
        // Status color tint overlay — cross-fades on period transitions
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(animatedTint)
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 32.dp)
                .padding(bottom = 100.dp)
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.weight(1f))

            // Mascot image — tap to cycle expressions (easter egg)
            val restrictedMessages = listOf(
                "Dialed In", "Pawsed", "Locked In", "In the Zone",
                "Focus Mode", "Heads Up", "All Eyes Forward", "Game Face On",
            )
            val dayOfYear = java.time.LocalDate.now().dayOfYear
            val dailyIndex = dayOfYear % restrictedMessages.size

            val defaultMascotRes = when (appState.restrictionStatus) {
                RestrictionStatus.RESTRICTED -> MascotRes.restrictedVariants[dailyIndex]
                RestrictionStatus.ALLOWED -> MascotRes.allowedVariants[dailyIndex % MascotRes.allowedVariants.size]
                RestrictionStatus.EXCEPTION -> MascotRes.exception
            }
            var expressionOverride by rememberSaveable { mutableIntStateOf(-1) }
            val currentMascotRes = if (expressionOverride >= 0) {
                MascotRes.allExpressions[expressionOverride % MascotRes.allExpressions.size]
            } else {
                defaultMascotRes
            }

            // Bounce + crossfade animation on expression change
            val bounceScale = remember { Animatable(1f) }
            val coroutineScope = rememberCoroutineScope()

            Box(
                modifier = Modifier
                    .graphicsLayer(scaleX = bounceScale.value, scaleY = bounceScale.value)
                    .clickable {
                        val currentIdx = MascotRes.allExpressions.indexOf(currentMascotRes)
                        expressionOverride = if (currentIdx >= 0) currentIdx + 1 else 0
                        coroutineScope.launch {
                            bounceScale.animateTo(1.2f, tween(80))
                            bounceScale.animateTo(1f, spring(
                                dampingRatio = Spring.DampingRatioMediumBouncy,
                                stiffness = Spring.StiffnessMedium
                            ))
                        }
                    }
            ) {
                AnimatedContent(
                    targetState = currentMascotRes,
                    transitionSpec = { fadeIn(tween(300)) togetherWith fadeOut(tween(300)) },
                    label = "goldieCrossfade"
                ) { res ->
                    MascotImage(
                        drawableRes = res,
                        size = 170.dp,
                        contentDescription = "Goldie mascot — tap to change expression"
                    )
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            // Status text — rotates daily for variety
            val allowedMessages = listOf("No Active Shields", "Free Range", "You're Good", "All Clear")
            val statusText = when (appState.restrictionStatus) {
                RestrictionStatus.RESTRICTED -> restrictedMessages[dailyIndex]
                RestrictionStatus.ALLOWED -> allowedMessages[dailyIndex % allowedMessages.size]
                RestrictionStatus.EXCEPTION -> "Teacher Exception"
            }
            Text(
                text = statusText,
                fontSize = 42.sp,
                lineHeight = 48.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily,
                modifier = Modifier.semantics { contentDescription = "Status: $statusText" }
            )

            Spacer(modifier = Modifier.height(12.dp))

            // Context text with "For" prefix
            val outsideSchoolMessages = listOf("Outside School Hours", "School's Out", "Off the Clock", "After Hours")
            val contextText = when (appState.periodContext) {
                PeriodContext.CLASS_PERIOD -> "For ${appState.className ?: appState.currentPeriodName ?: ""}"
                PeriodContext.LUNCH -> "Lunch Break"
                PeriodContext.PASSING_TIME -> "Passing Time"
                PeriodContext.OFF_CAMPUS -> "Off Campus"
                PeriodContext.EMERGENCY_OVERRIDE -> "Emergency Override Active"
                PeriodContext.OUTSIDE_SCHOOL_HOURS -> if (appState.isNoSchool) "No School Today" else outsideSchoolMessages[dailyIndex % outsideSchoolMessages.size]
            }
            Text(
                text = contextText,
                fontSize = 24.sp,
                color = Color.White.copy(alpha = 0.8f),
                textAlign = TextAlign.Center,
                fontFamily = NunitoFamily,
                modifier = Modifier.semantics { contentDescription = "Context: $contextText" }
            )

            Spacer(modifier = Modifier.height(24.dp))

            // "Until [time]" + countdown
            if (appState.endTime != null) {
                Text(
                    text = "Until ${appState.endTime}",
                    fontSize = 22.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Color.White.copy(alpha = 0.7f),
                    fontFamily = NunitoFamily,
                    modifier = Modifier.semantics { contentDescription = "Current period ends at ${appState.endTime}" }
                )

                Spacer(modifier = Modifier.height(4.dp))

                if (appState.remainingSeconds > 0) {
                    // Format as Xh Xm for durations over 60 min, Xm Xs otherwise
                    val totalMinutes = appState.remainingSeconds / 60
                    val remainingText = if (totalMinutes >= 60) {
                        val hours = totalMinutes / 60
                        val mins = totalMinutes % 60
                        "(${hours}h ${mins}m remaining)"
                    } else {
                        val seconds = appState.remainingSeconds % 60
                        "(${totalMinutes}m ${seconds}s remaining)"
                    }
                    Text(
                        text = remainingText,
                        fontSize = 16.sp,
                        color = Color.White.copy(alpha = 0.5f),
                        fontFamily = NunitoFamily,
                        modifier = Modifier.semantics { contentDescription = "$remainingText" }
                    )
                } else {
                    Text(
                        text = "Period Ended",
                        fontSize = 16.sp,
                        color = Color.White.copy(alpha = 0.5f),
                        fontFamily = NunitoFamily,
                        modifier = Modifier.semantics { contentDescription = "Period has ended" }
                    )
                }

                Spacer(modifier = Modifier.height(28.dp))

                // Progress bar — 100% when period ended
                val progress = if (appState.remainingSeconds > 0 && appState.totalSeconds > 0) {
                    1f - (appState.remainingSeconds.toFloat() / appState.totalSeconds).coerceIn(0f, 1f)
                } else 1f
                StatusProgressBar(
                    progress = progress,
                    statusColor = statusColor,
                    modifier = Modifier
                        .padding(horizontal = 24.dp)
                        .clearAndSetSemantics { contentDescription = "Period progress: ${(progress * 100).toInt()} percent" }
                )

                Spacer(modifier = Modifier.height(20.dp))

                DashboardFooter(lastUpdated = lastUpdated, onRefresh = onRefresh)
            }

            Spacer(modifier = Modifier.weight(1f))
        }
    }
}

/** Footer with refresh button and last updated timestamp matching iOS layout. */
@Composable
private fun DashboardFooter(
    lastUpdated: String,
    onRefresh: () -> Unit
) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        IconButton(
            onClick = onRefresh,
            modifier = Modifier.size(36.dp)
        ) {
            Icon(
                Icons.Default.Refresh,
                contentDescription = "Refresh policy data",
                tint = Color.White.copy(alpha = 0.4f),
                modifier = Modifier.size(20.dp)
            )
        }

        if (lastUpdated.isNotEmpty()) {
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = "Last updated: $lastUpdated",
                fontSize = 12.sp,
                color = Color.White.copy(alpha = 0.35f),
                fontFamily = NunitoFamily,
                modifier = Modifier.semantics { contentDescription = "Data last updated at $lastUpdated" }
            )
        }
    }
}

/** Bell icon with red unread badge, matching iOS top-right overlay. */
@Composable
private fun NotificationBellButton(
    unreadCount: Int,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val bellDescription = if (unreadCount > 0) "Notifications, $unreadCount unread" else "Notifications"
    IconButton(
        onClick = onClick,
        modifier = modifier.semantics { contentDescription = bellDescription }
    ) {
        Box {
            Icon(
                Icons.Default.Notifications,
                contentDescription = null,
                tint = Color.White.copy(alpha = 0.8f),
                modifier = Modifier.size(24.dp)
            )

            if (unreadCount > 0) {
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = 4.dp, y = (-2).dp)
                        .size(16.dp)
                        .clip(CircleShape)
                        .background(Color.Red),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "$unreadCount",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White
                    )
                }
            }
        }
    }
}

/** Bottom sheet displaying in-app notifications with pinned items at top. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun NotificationInboxSheet(
    notifications: List<InboxNotification>,
    isNotificationRead: (String) -> Boolean,
    onMarkRead: (String) -> Unit,
    onMarkAllRead: () -> Unit,
    onDismiss: () -> Unit,
    unreadCount: Int
) {
    val sheetState = rememberModalBottomSheetState()

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = GradientTop,
        dragHandle = { BottomSheetDefaults.DragHandle(color = Color.White.copy(alpha = 0.3f)) }
    ) {
        Column(modifier = Modifier.padding(bottom = 32.dp)) {
            // Header row with title, "Read All", and dismiss button
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 20.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Notifications",
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                    fontFamily = NunitoFamily,
                    modifier = Modifier.weight(1f)
                )

                if (unreadCount > 0) {
                    Text(
                        text = "Read All",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Medium,
                        color = Color(0xFF4A9EFF),
                        modifier = Modifier.clickable { onMarkAllRead() }
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                }

                IconButton(onClick = onDismiss) {
                    Icon(
                        Icons.Default.Close,
                        contentDescription = "Close notifications",
                        tint = Color.White.copy(alpha = 0.6f),
                        modifier = Modifier.size(20.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            if (notifications.isEmpty()) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 40.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Icon(
                        Icons.Default.NotificationsOff,
                        contentDescription = null,
                        modifier = Modifier.size(40.dp),
                        tint = Color.White.copy(alpha = 0.3f)
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    Text(
                        text = "No notifications",
                        fontSize = 16.sp,
                        color = Color.White.copy(alpha = 0.5f),
                        fontFamily = NunitoFamily
                    )
                }
            } else {
                LazyColumn(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(notifications, key = { it.id }) { notification ->
                        NotificationRow(
                            notification = notification,
                            isRead = isNotificationRead(notification.id),
                            onTap = { onMarkRead(notification.id) }
                        )
                    }
                }
            }
        }
    }
}

/** Single notification row with unread dot, icon, title, body, and pinned badge. */
@Composable
private fun NotificationRow(
    notification: InboxNotification,
    isRead: Boolean,
    onTap: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Color.White.copy(alpha = if (isRead) 0.05f else 0.12f))
            .clickable { onTap() }
            .padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Unread indicator dot
        Box(
            modifier = Modifier
                .padding(top = 6.dp)
                .size(8.dp)
                .clip(CircleShape)
                .background(if (isRead) Color.Transparent else Color(0xFF4A9EFF))
        )

        // Icon — gold tint for pinned, orange for announcements, white for regular
        val iconImage = when (notification.icon) {
            "info" -> Icons.Default.Info
            "megaphone" -> Icons.Default.Notifications
            "chat_bubble" -> Icons.Default.Email
            else -> Icons.Default.Notifications
        }
        val iconTint = when {
            notification.isPinned -> PawseGold
            notification.icon in listOf("megaphone", "chat_bubble") -> Color(0xFFFFA726)
            else -> Color.White.copy(alpha = 0.7f)
        }
        Icon(
            iconImage,
            contentDescription = null,
            modifier = Modifier
                .padding(top = 2.dp)
                .size(22.dp),
            tint = iconTint
        )

        // Content
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = notification.title,
                    fontSize = 15.sp,
                    fontWeight = if (isRead) FontWeight.Medium else FontWeight.Bold,
                    color = Color.White,
                    fontFamily = NunitoFamily
                )

                if (notification.isPinned) {
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(text = "\uD83D\uDCCC", fontSize = 12.sp) // 📌
                }
            }

            Spacer(modifier = Modifier.height(4.dp))

            Text(
                text = notification.body,
                fontSize = 13.sp,
                color = Color.White.copy(alpha = 0.7f),
                fontFamily = NunitoFamily,
                lineHeight = 18.sp
            )
        }
    }
}
