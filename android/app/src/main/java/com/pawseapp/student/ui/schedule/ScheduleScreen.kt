/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ScheduleScreen.kt
 * @description Timeline-style daily schedule screen matching iOS design
 * @module student/ui/schedule
 */
package com.pawseapp.student.ui.schedule

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import com.pawseapp.student.data.model.PeriodInfo
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.theme.*
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

private val PastGreen = Color(0xFF4CAF50)
private val CurrentOrange = Color(0xFFFF9800)
private val FutureGray = Color.White.copy(alpha = 0.25f)
private val FreeGreen = Color(0xFF4CAF50)
private val ShieldedOrange = Color(0xFFFF9800)

@Composable
fun ScheduleScreen(
    viewModel: ScheduleViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsState()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground()
    ) {
        Column(modifier = Modifier.fillMaxSize()) {
            // Date header — centered like iOS, pushed below Android status bar
            val statusBarHeight = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
            Spacer(modifier = Modifier.height(statusBarHeight + 8.dp))
            Text(
                text = LocalDate.now().format(DateTimeFormatter.ofPattern("EEEE, MMM d")),
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                fontFamily = NunitoFamily,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 4.dp, bottom = 20.dp)
            )

            when (val state = uiState) {
                is ScheduleUiState.Loading -> {
                    Box(
                        modifier = Modifier.fillMaxSize(),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(color = Color.White)
                    }
                }
                is ScheduleUiState.Error -> {
                    ScheduleErrorContent(
                        message = state.message,
                        onRetry = { viewModel.refresh() }
                    )
                }
                is ScheduleUiState.Loaded -> {
                    if (state.periods.isEmpty()) {
                        Box(
                            modifier = Modifier.fillMaxSize(),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "No classes scheduled today",
                                style = MaterialTheme.typography.bodyLarge,
                                color = Color.White.copy(alpha = 0.6f)
                            )
                        }
                    } else {
                        ScheduleTimeline(
                            periods = state.periods,
                            schoolTimezone = state.schoolTimezone
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ScheduleErrorContent(
    message: String,
    onRetry: () -> Unit
) {
    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(32.dp)
        ) {
            Icon(
                Icons.Default.Warning,
                contentDescription = "Error",
                modifier = Modifier.size(48.dp),
                tint = Color(0xFFFF9500)
            )
            Spacer(modifier = Modifier.height(16.dp))
            Text(text = message, color = Color.White, textAlign = TextAlign.Center)
            Spacer(modifier = Modifier.height(16.dp))
            Button(
                onClick = onRetry,
                colors = ButtonDefaults.buttonColors(
                    containerColor = Color(0xFFFF9500).copy(alpha = 0.2f),
                    contentColor = Color(0xFFFF9500)
                ),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text("Retry")
            }
        }
    }
}

@Composable
private fun ScheduleTimeline(
    periods: List<PeriodInfo>,
    schoolTimezone: String? = null
) {
    val timeFormatter12 = DateTimeFormatter.ofPattern("h:mm a")
    val schoolTz = schoolTimezone
        ?.let { runCatching { ZoneId.of(it) }.getOrNull() }
        ?: ZoneId.systemDefault()
    val now = ZonedDateTime.now(schoolTz).toLocalTime()

    // Determine if all periods are past for the School's Out indicator
    val lastEndTime = periods.lastOrNull()?.let { parseScheduleTime(it.endTime, schoolTz) }
    val allPast = lastEndTime != null && now.isAfter(lastEndTime)

    // Find the current period index to auto-scroll on first load
    val currentIndex = periods.indexOfFirst { period ->
        val s = parseScheduleTime(period.startTime, schoolTz)
        val e = parseScheduleTime(period.endTime, schoolTz)
        s != null && e != null && !now.isBefore(s) && !now.isAfter(e)
    }
    val listState = rememberLazyListState()
    LaunchedEffect(currentIndex) {
        if (currentIndex >= 0) {
            listState.animateScrollToItem(currentIndex)
        }
    }

    LazyColumn(
        state = listState,
        contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 110.dp),
    ) {
        itemsIndexed(periods) { index, period ->
            val startTime = parseScheduleTime(period.startTime, schoolTz)
            val endTime = parseScheduleTime(period.endTime, schoolTz)

            val isPast = endTime != null && now.isAfter(endTime)
            val isCurrent = startTime != null && endTime != null &&
                    !now.isBefore(startTime) && !now.isAfter(endTime)

            // Progress fraction for current period (0.0 – 1.0)
            val progress = if (isCurrent && startTime != null && endTime != null) {
                val totalSeconds = ChronoUnit.SECONDS.between(startTime, endTime).toFloat()
                val elapsedSeconds = ChronoUnit.SECONDS.between(startTime, now).toFloat()
                (elapsedSeconds / totalSeconds).coerceIn(0f, 1f)
            } else null

            // Duration in minutes
            val durationMinutes = if (startTime != null && endTime != null) {
                ChronoUnit.MINUTES.between(startTime, endTime).toInt()
            } else 30

            // Row height proportional to duration (like iOS)
            val rowHeight = (50 + (durationMinutes * 1.8f)).coerceIn(70f, 220f).dp

            val isRestricted = period.periodType == "class" || period.periodType == "regular"

            // Display name: use className if available, otherwise periodName
            val displayName = if (period.periodType == "passing") {
                "Passing"
            } else {
                period.className ?: period.periodName
            }

            TimelineRow(
                time = startTime?.format(timeFormatter12) ?: period.startTime,
                displayName = displayName,
                isPast = isPast,
                isCurrent = isCurrent,
                isRestricted = isRestricted,
                isLast = false, // Always draw line — School's Out follows
                rowHeight = rowHeight,
                durationMinutes = durationMinutes,
                progress = progress
            )
        }

        // School's Out dot at the end of the timeline
        item {
            SchoolsOutRow(
                time = lastEndTime?.format(timeFormatter12) ?: "",
                isPast = allPast
            )
        }
    }
}

/**
 * Parse a time string that may be an ISO 8601 timestamp or "HH:mm" format.
 * Converts to LocalTime in the given school timezone.
 */
private fun parseScheduleTime(timeStr: String, timezone: ZoneId): LocalTime? {
    // Try ISO 8601 timestamp first (e.g., "2026-02-17T15:30:00.000Z")
    try {
        val instant = java.time.Instant.parse(timeStr)
        return instant.atZone(timezone).toLocalTime()
    } catch (_: Exception) { }

    // Fallback: try HH:mm format (e.g., "08:30")
    try {
        return LocalTime.parse(timeStr, DateTimeFormatter.ofPattern("HH:mm"))
    } catch (_: Exception) { }

    return null
}

@Composable
private fun TimelineRow(
    time: String,
    displayName: String,
    isPast: Boolean,
    isCurrent: Boolean,
    isRestricted: Boolean,
    isLast: Boolean,
    rowHeight: Dp,
    durationMinutes: Int,
    progress: Float? = null
) {
    val lineColor = when {
        isPast -> PastGreen.copy(alpha = 0.6f)
        isCurrent -> CurrentOrange.copy(alpha = 0.6f)
        else -> Color.White.copy(alpha = 0.12f)
    }
    val futureLineColor = Color.White.copy(alpha = 0.12f)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(rowHeight),
        verticalAlignment = Alignment.Top
    ) {
        // Time column — right-aligned, fixed width
        Box(
            modifier = Modifier
                .width(90.dp)
                .padding(top = 4.dp),
            contentAlignment = Alignment.TopEnd
        ) {
            Text(
                text = time,
                fontSize = 13.sp,
                fontWeight = if (isCurrent) FontWeight.Bold else FontWeight.Medium,
                color = when {
                    isPast -> Color.White.copy(alpha = 0.35f)
                    isCurrent -> CurrentOrange
                    else -> Color.White.copy(alpha = 0.5f)
                },
                fontFamily = NunitoFamily
            )
        }

        Spacer(modifier = Modifier.width(16.dp))

        // Node + vertical line column
        Box(
            modifier = Modifier
                .width(24.dp)
                .height(rowHeight),
            contentAlignment = Alignment.TopCenter
        ) {
            // Vertical connecting line
            if (!isLast) {
                Canvas(
                    modifier = Modifier
                        .fillMaxHeight()
                        .width(3.dp)
                ) {
                    val gap = 6.dp.toPx()
                    val nodePad = 2.dp.toPx()
                    val nodeDiameter = if (isPast || isCurrent) 22.dp.toPx() else 14.dp.toPx()
                    val nodeBottom = nodePad + nodeDiameter + gap
                    val lineEnd = size.height - nodePad - gap // symmetric gap above next node

                    if (isCurrent && progress != null) {
                        // Split line: elapsed (orange) + remaining (gray)
                        val splitY = nodeBottom + (lineEnd - nodeBottom) * progress

                        drawLine(
                            color = CurrentOrange.copy(alpha = 0.6f),
                            start = Offset(size.width / 2, nodeBottom),
                            end = Offset(size.width / 2, splitY),
                            strokeWidth = 3.dp.toPx()
                        )
                        drawLine(
                            color = futureLineColor,
                            start = Offset(size.width / 2, splitY),
                            end = Offset(size.width / 2, lineEnd),
                            strokeWidth = 3.dp.toPx()
                        )
                    } else {
                        drawLine(
                            color = lineColor,
                            start = Offset(size.width / 2, nodeBottom),
                            end = Offset(size.width / 2, lineEnd),
                            strokeWidth = 3.dp.toPx()
                        )
                    }
                }
            }

            // Node circle
            if (isPast) {
                Box(
                    modifier = Modifier
                        .padding(top = 2.dp)
                        .size(22.dp)
                        .clip(CircleShape)
                        .background(PastGreen),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        Icons.Default.Check,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(14.dp)
                    )
                }
            } else if (isCurrent) {
                Box(
                    modifier = Modifier
                        .padding(top = 2.dp)
                        .size(22.dp)
                        .clip(CircleShape)
                        .background(CurrentOrange)
                )
            } else {
                Box(
                    modifier = Modifier
                        .padding(top = 2.dp)
                        .size(14.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.25f))
                )
            }
        }

        Spacer(modifier = Modifier.width(16.dp))

        // Content column
        Column(
            modifier = Modifier
                .weight(1f)
                .padding(top = 2.dp)
        ) {
            // Period name + NOW badge
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = displayName,
                    fontSize = if (isCurrent) 18.sp else 17.sp,
                    fontWeight = FontWeight.Bold,
                    color = when {
                        isPast -> Color.White.copy(alpha = 0.35f)
                        isCurrent -> Color.White
                        else -> Color.White.copy(alpha = 0.7f)
                    },
                    fontFamily = NunitoFamily
                )

                if (isCurrent) {
                    Spacer(modifier = Modifier.width(10.dp))
                    Surface(
                        color = CurrentOrange,
                        shape = RoundedCornerShape(4.dp)
                    ) {
                        Text(
                            text = "NOW",
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = Color.White,
                            fontFamily = NunitoFamily
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(4.dp))

            // Lock icon + Shielded/Free + duration
            Row(verticalAlignment = Alignment.CenterVertically) {
                val statusColor = if (isRestricted) ShieldedOrange else FreeGreen
                val statusAlpha = if (isPast) 0.25f else 0.8f

                Icon(
                    imageVector = if (isRestricted) Icons.Default.Lock else Icons.Default.LockOpen,
                    contentDescription = null,
                    modifier = Modifier.size(13.dp),
                    tint = statusColor.copy(alpha = statusAlpha)
                )
                Spacer(modifier = Modifier.width(4.dp))
                Text(
                    text = if (isRestricted) "Shielded" else "Free",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium,
                    color = statusColor.copy(alpha = statusAlpha),
                    fontFamily = NunitoFamily
                )
                Spacer(modifier = Modifier.width(12.dp))
                Text(
                    text = "$durationMinutes min",
                    fontSize = 13.sp,
                    color = if (isPast) Color.White.copy(alpha = 0.25f)
                           else Color.White.copy(alpha = 0.45f),
                    fontFamily = NunitoFamily
                )
            }
        }
    }
}

@Composable
private fun SchoolsOutRow(
    time: String,
    isPast: Boolean
) {
    val lineColor = if (isPast) PastGreen.copy(alpha = 0.6f) else Color.White.copy(alpha = 0.12f)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(56.dp),
        verticalAlignment = Alignment.Top
    ) {
        // Time column
        Box(
            modifier = Modifier
                .width(90.dp)
                .padding(top = 4.dp),
            contentAlignment = Alignment.TopEnd
        ) {
            Text(
                text = time,
                fontSize = 13.sp,
                fontWeight = FontWeight.Normal,
                color = if (isPast) Color.White.copy(alpha = 0.35f)
                       else Color.White.copy(alpha = 0.5f),
                fontFamily = NunitoFamily
            )
        }

        Spacer(modifier = Modifier.width(16.dp))

        // Node column — connecting stub + dot, no line below
        Box(
            modifier = Modifier
                .width(24.dp)
                .height(56.dp),
            contentAlignment = Alignment.TopCenter
        ) {
            if (isPast) {
                Box(
                    modifier = Modifier
                        .padding(top = 2.dp)
                        .size(22.dp)
                        .clip(CircleShape)
                        .background(PastGreen),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        Icons.Default.Check,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(14.dp)
                    )
                }
            } else {
                Box(
                    modifier = Modifier
                        .padding(top = 2.dp)
                        .size(14.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.25f))
                )
            }
        }

        Spacer(modifier = Modifier.width(16.dp))

        // Content column
        Column(
            modifier = Modifier
                .weight(1f)
                .padding(top = 2.dp)
        ) {
            Text(
                text = "School\u2019s Out!",
                fontSize = 17.sp,
                fontWeight = FontWeight.SemiBold,
                color = if (isPast) Color.White.copy(alpha = 0.35f)
                       else Color.White.copy(alpha = 0.7f),
                fontFamily = NunitoFamily
            )
        }
    }
}
