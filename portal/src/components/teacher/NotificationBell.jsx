/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file NotificationBell.jsx
 * @description Notification bell icon with dropdown panel for teacher compliance alerts
 * @module portal/components/teacher/NotificationBell
 */

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Popover, List, Typography, Space, Empty, Spin, Tag, Tooltip, Divider } from 'antd';
import {
    BellOutlined,
    WarningOutlined,
    ExclamationCircleOutlined,
    CheckOutlined,
    CheckCircleOutlined,
    DeleteOutlined,
    ClockCircleOutlined,
    SyncOutlined
} from '@ant-design/icons';
import api from '../../services/api';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';

dayjs.extend(relativeTime);

const { Text } = Typography;

/**
 * Notification bell with dropdown panel showing compliance alerts
 *
 * Features:
 * - Badge showing unread count
 * - Dropdown panel with recent notifications
 * - Mark as read / mark all read
 * - Dismiss individual notifications
 * - Auto-refresh every 30 seconds
 *
 * @component
 * @returns {React.ReactElement} Notification bell component
 */
const NotificationBell = () => {
    const queryClient = useQueryClient();
    const [popoverVisible, setPopoverVisible] = useState(false);

    // Fetch unread count
    const { data: countData } = useQuery({
        queryKey: ['notification-count'],
        queryFn: async () => {
            const response = await api.get('/teacher/notifications/unread-count');
            return response.data;
        },
        refetchInterval: 30000,
    });

    // Fetch notifications
    const { data: notificationsData, isLoading } = useQuery({
        queryKey: ['teacher-notifications'],
        queryFn: async () => {
            const response = await api.get('/teacher/notifications', {
                params: { limit: 20 }
            });
            return response.data;
        },
        enabled: popoverVisible,
        refetchInterval: popoverVisible ? 30000 : false,
    });

    // Mark as read mutation
    const markReadMutation = useMutation({
        mutationFn: (notificationId) => api.put(`/teacher/notifications/${notificationId}/read`),
        onSuccess: () => {
            queryClient.invalidateQueries(['teacher-notifications']);
            queryClient.invalidateQueries(['notification-count']);
        },
    });

    // Mark all read mutation
    const markAllReadMutation = useMutation({
        mutationFn: () => api.put('/teacher/notifications/mark-all-read'),
        onSuccess: () => {
            queryClient.invalidateQueries(['teacher-notifications']);
            queryClient.invalidateQueries(['notification-count']);
        },
    });

    // Dismiss notification mutation
    const dismissMutation = useMutation({
        mutationFn: (notificationId) => api.delete(`/teacher/notifications/${notificationId}`),
        onSuccess: () => {
            queryClient.invalidateQueries(['teacher-notifications']);
            queryClient.invalidateQueries(['notification-count']);
        },
    });

    const unreadCount = countData?.unread_count || 0;
    const notifications = notificationsData?.notifications || [];

    const getNotificationIcon = (type, severity) => {
        if (type === 'compliance_violation') {
            if (severity === 'warning') {
                return <WarningOutlined style={{ color: '#faad14', fontSize: 16 }} />;
            }
            return <ExclamationCircleOutlined style={{ color: '#ff4d4f', fontSize: 16 }} />;
        }
        return <BellOutlined style={{ color: '#1890ff', fontSize: 16 }} />;
    };

    const getSeverityColor = (severity) => {
        switch (severity) {
            case 'critical': return 'red';
            case 'warning': return 'orange';
            default: return 'blue';
        }
    };

    /**
     * Calculate duration between two timestamps
     * @param {string} startTime - Start timestamp
     * @param {string} endTime - End timestamp
     * @returns {string} Human-readable duration
     */
    const calculateDuration = (startTime, endTime) => {
        const start = dayjs(startTime);
        const end = dayjs(endTime);
        const diffMinutes = end.diff(start, 'minute');

        if (diffMinutes < 1) return 'less than a minute';
        if (diffMinutes === 1) return '1 minute';
        if (diffMinutes < 60) return `${diffMinutes} minutes`;

        const hours = Math.floor(diffMinutes / 60);
        const minutes = diffMinutes % 60;
        if (minutes === 0) return `${hours} hour${hours > 1 ? 's' : ''}`;
        return `${hours}h ${minutes}m`;
    };

    /**
     * Get resolution status display for compliance notifications
     * @param {Object} notification - Notification object
     * @returns {Object|null} { text, color, icon } or null if not a compliance notification
     */
    const getResolutionStatus = (notification) => {
        // Only show resolution status for compliance-related notifications
        const complianceTypes = [
            'compliance_warning',
            'compliance_violation',
            'tampering_detected',
            'permissions_revoked',
            'device_offline'
        ];

        if (!complianceTypes.includes(notification.notification_type)) {
            return null;
        }

        if (notification.resolution_status === 'resolved') {
            const duration = calculateDuration(notification.createdAt, notification.resolved_at);
            const resolvedByText = notification.resolved_by === 'period_end' ? ' (period ended)' : '';
            return {
                text: `Resolved after ${duration}${resolvedByText}`,
                color: 'green',
                isResolved: true
            };
        } else {
            // Unresolved - show elapsed time
            const elapsed = calculateDuration(notification.createdAt, new Date().toISOString());
            return {
                text: `Unresolved (${elapsed})`,
                color: 'red',
                isResolved: false
            };
        }
    };

    const renderNotificationItem = (notification) => {
        const resolutionStatus = getResolutionStatus(notification);

        return (
            <List.Item
                key={notification._id}
                style={{
                    padding: '12px 16px',
                    backgroundColor: notification.is_read ? 'transparent' : '#f0f9ff',
                    cursor: 'pointer',
                    borderBottom: '1px solid #f0f0f0',
                }}
                onClick={() => {
                    if (!notification.is_read) {
                        markReadMutation.mutate(notification._id);
                    }
                }}
            >
                <div style={{ width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                        <div style={{ marginTop: 2 }}>
                            {getNotificationIcon(notification.notification_type, notification.severity)}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                                <Text strong style={{ fontSize: 13, lineHeight: 1.4 }}>
                                    {notification.title}
                                </Text>
                                <Tag
                                    color={getSeverityColor(notification.severity)}
                                    style={{ fontSize: 10, margin: 0, flexShrink: 0 }}
                                >
                                    {notification.severity}
                                </Tag>
                            </div>
                            <Text
                                type="secondary"
                                style={{
                                    fontSize: 12,
                                    display: 'block',
                                    marginTop: 4,
                                    lineHeight: 1.4
                                }}
                            >
                                {notification.message}
                            </Text>
                            {/* Resolution status for compliance notifications */}
                            {resolutionStatus && (
                                <div style={{ marginTop: 6 }}>
                                    <Tag
                                        color={resolutionStatus.color}
                                        icon={resolutionStatus.isResolved ? <CheckCircleOutlined /> : <SyncOutlined spin />}
                                        style={{ fontSize: 11 }}
                                    >
                                        {resolutionStatus.text}
                                    </Tag>
                                </div>
                            )}
                            <div style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                marginTop: 8
                            }}>
                                <Text type="secondary" style={{ fontSize: 11 }}>
                                    <ClockCircleOutlined style={{ marginRight: 4 }} />
                                    {dayjs(notification.createdAt).fromNow()}
                                </Text>
                                <Space size={4}>
                                    {!notification.is_read && (
                                        <Tooltip title="Mark as read">
                                            <Button
                                                type="text"
                                                size="small"
                                                icon={<CheckOutlined style={{ fontSize: 12 }} />}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    markReadMutation.mutate(notification._id);
                                                }}
                                                style={{ padding: '2px 6px', height: 'auto' }}
                                            />
                                        </Tooltip>
                                    )}
                                    <Tooltip title="Dismiss">
                                        <Button
                                            type="text"
                                            size="small"
                                            danger
                                            icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                dismissMutation.mutate(notification._id);
                                            }}
                                            style={{ padding: '2px 6px', height: 'auto' }}
                                        />
                                    </Tooltip>
                                </Space>
                            </div>
                        </div>
                    </div>
                </div>
            </List.Item>
        );
    };

    const popoverContent = (
        <div style={{ width: 360, maxHeight: 480, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            {/* Header */}
            <div style={{
                padding: '12px 16px',
                borderBottom: '1px solid #f0f0f0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
            }}>
                <Text strong>Notifications</Text>
                {unreadCount > 0 && (
                    <Button
                        type="link"
                        size="small"
                        onClick={() => markAllReadMutation.mutate()}
                        loading={markAllReadMutation.isPending}
                        style={{ padding: 0, height: 'auto' }}
                    >
                        Mark all read
                    </Button>
                )}
            </div>

            {/* Content */}
            <div style={{ flex: 1, overflow: 'auto' }}>
                {isLoading ? (
                    <div style={{ padding: 32, textAlign: 'center' }}>
                        <Spin size="small" />
                    </div>
                ) : notifications.length > 0 ? (
                    <List
                        dataSource={notifications}
                        renderItem={renderNotificationItem}
                        split={false}
                    />
                ) : (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description="No notifications"
                        style={{ padding: '32px 0' }}
                    />
                )}
            </div>
        </div>
    );

    return (
        <Popover
            content={popoverContent}
            trigger="click"
            placement="bottomRight"
            open={popoverVisible}
            onOpenChange={setPopoverVisible}
            arrow={false}
            overlayInnerStyle={{ padding: 0 }}
        >
            <Badge count={unreadCount} size="small" offset={[-2, 2]}>
                <Button
                    type="text"
                    icon={<BellOutlined style={{ fontSize: 20 }} />}
                    size="large"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                />
            </Badge>
        </Popover>
    );
};

export default NotificationBell;
