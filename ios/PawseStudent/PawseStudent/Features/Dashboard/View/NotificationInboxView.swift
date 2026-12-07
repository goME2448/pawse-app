/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file NotificationInboxView.swift
 * @description In-app notification inbox accessible from the dashboard bell icon.
 * @module Features/Dashboard/View
 */

import SwiftUI

// MARK: - NotificationInboxView

/// Sheet view displaying persistent in-app notifications.
///
/// Notifications appear with a blue unread indicator dot. Tapping a notification
/// marks it as read. The read state persists across app launches via UserDefaults.
struct NotificationInboxView: View {
    @ObservedObject var viewModel: DashboardViewModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationView {
            ZStack {
                Color.websiteDarkPurple2.ignoresSafeArea()

                if viewModel.inboxNotifications.isEmpty {
                    emptyState
                } else {
                    notificationList
                }
            }
            .navigationTitle("Notifications")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    if viewModel.unreadNotificationCount > 0 {
                        Button("Read All") {
                            viewModel.markAllNotificationsAsRead()
                        }
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                        .foregroundColor(.blue)
                    }
                }
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(.white.opacity(0.6))
                            .font(.system(size: 20))
                    }
                }
            }
            .toolbarBackground(Color.websiteDarkPurple1, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
        }
    }

    // MARK: - Empty State

    private var emptyState: some View {
        VStack(spacing: 12) {
            Image(systemName: "bell.slash")
                .font(.system(size: 40))
                .foregroundColor(.white.opacity(0.3))
            Text("No notifications")
                .font(.system(size: 16, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.5))
        }
    }

    // MARK: - Notification List

    private var notificationList: some View {
        ScrollView {
            LazyVStack(spacing: 12) {
                ForEach(viewModel.inboxNotifications) { notification in
                    notificationRow(notification)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
        }
    }

    // MARK: - Notification Row

    private func notificationRow(_ notification: InboxNotification) -> some View {
        let isRead = viewModel.isNotificationRead(notification.id)

        return Button {
            withAnimation(.easeInOut(duration: 0.2)) {
                viewModel.markNotificationAsRead(notification.id)
            }
        } label: {
            HStack(alignment: .top, spacing: 12) {
                // Unread indicator dot
                Circle()
                    .fill(isRead ? Color.clear : Color.blue)
                    .frame(width: 8, height: 8)
                    .padding(.top, 6)

                // Icon
                Image(systemName: notification.icon)
                    .font(.system(size: 20))
                    .foregroundColor(notification.iconColor)
                    .frame(width: 28)
                    .padding(.top, 2)

                // Content
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text(notification.title)
                            .font(.system(size: 15, weight: isRead ? .medium : .bold, design: .rounded))
                            .foregroundColor(.white)

                        if notification.isPinned {
                            Text("\u{1F4CC}") // 📌
                                .font(.system(size: 12))
                        }
                    }

                    Text(notification.body)
                        .font(.system(size: 13, weight: .regular, design: .rounded))
                        .foregroundColor(.white.opacity(0.7))
                        .fixedSize(horizontal: false, vertical: true)
                }

                Spacer()
            }
            .padding(14)
            .background(Color.white.opacity(isRead ? 0.05 : 0.12))
            .cornerRadius(12)
        }
        .buttonStyle(.plain)
    }
}
