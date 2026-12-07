/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DashboardPage.jsx
 * @description Admin Command Center - main dashboard with quick actions, compliance
 *              issues, and audit log for school administrators
 * @module portal/pages/admin/DashboardPage
 */

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Row, Col, Card, Typography, Spin, Alert, Button, Table, Tag, Space, Select, DatePicker } from 'antd';
import {
    TeamOutlined,
    ClockCircleOutlined,
    SettingOutlined,
    ArrowRightOutlined,
    CheckCircleOutlined,
    DownloadOutlined,
    HistoryOutlined,
    FilterOutlined,
    SoundOutlined
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { useOutletContext } from 'react-router-dom';
import SendAnnouncementModal from '../../components/shared/SendAnnouncementModal';
import SentAnnouncementsList from '../../components/shared/SentAnnouncementsList';
import styles from './DashboardPage.module.css';

const { Title, Text } = Typography;

/**
 * Admin Command Center dashboard page
 *
 * Displays live school status including:
 * - Quick action cards for navigation to key sections
 * - Active compliance issues table
 * - Audit log with downloadable CSV export
 *
 * Data auto-refreshes every minute to keep status current.
 *
 * @component
 * @returns {React.ReactElement} Admin dashboard page
 *
 * @example
 * // Route: /dashboard (admin layout)
 * <DashboardPage />
 */
const DashboardPage = () => {
    useDocumentTitle('Dashboard');
    const navigate = useNavigate();
    const messageApi = useOutletContext();
    const queryClient = useQueryClient();

    const [announcementModalVisible, setAnnouncementModalVisible] = useState(false);

    // Send announcement mutation
    const sendAnnouncementMutation = useMutation({
        mutationFn: (payload) => api.post('/announcements', payload),
        onSuccess: () => {
            messageApi.success('Announcement sent!');
            setAnnouncementModalVisible(false);
            queryClient.invalidateQueries({ queryKey: ['sentAnnouncements'] });
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to send announcement');
        },
    });

    // Audit log filter state
    const [dateRange, setDateRange] = useState('7d');
    const [customDates, setCustomDates] = useState(null);
    const [actionTypeFilter, setActionTypeFilter] = useState('all');

    const { data: dashboardData, isLoading, isError } = useQuery({
        queryKey: ['dashboardData'],
        queryFn: () => api.get('/reporting/dashboard-data').then(res => res.data),
        staleTime: 60000, // Consider data fresh for 1 minute
        refetchInterval: 60000, // Refresh every 1 minute (reduced from 30s)
        refetchOnWindowFocus: true, // Refetch when user returns to tab
    });

    // Separate query for filtered audit logs
    const { data: auditLogData, isLoading: auditLogsLoading } = useQuery({
        queryKey: ['auditLogs', dateRange, actionTypeFilter, customDates?.toString()],
        queryFn: () => {
            const params = new URLSearchParams({ range: dateRange });
            if (actionTypeFilter !== 'all') {
                params.append('actionType', actionTypeFilter);
            }
            if (dateRange === 'custom' && customDates) {
                params.set('range', 'custom');
                params.append('startDate', customDates[0].toISOString());
                params.append('endDate', customDates[1].toISOString());
            }
            return api.get(`/reporting/audit-logs?${params}`).then(res => res.data);
        },
        staleTime: 30000, // 30 seconds
        refetchInterval: 60000, // Refresh every minute
        refetchOnWindowFocus: true,
        enabled: dateRange !== 'custom' || (dateRange === 'custom' && customDates !== null),
    });

    // Format action type to human-readable text
    const formatActionType = (actionType) => {
        const actionMap = {
            'ADMIN_UPDATE_SCHOOL_SETTINGS': 'Updated School Settings',
            'ADMIN_TOGGLE_EMERGENCY_OVERRIDE': 'Toggled Emergency Override',
            'ADMIN_EXCUSE_FULL_DAY': 'Excused Full Day Absence',
            'TEACHER_LOGIN_SUCCESS': 'Teacher Login',
            'ADD_STUDENT_TO_ROSTER': 'Added Student to Roster',
            'REMOVE_STUDENT_FROM_ROSTER': 'Removed Student from Roster',
            'GRANT_INDIVIDUAL_EXCEPTION': 'Granted Individual Exception',
            'GRANT_CLASS_WIDE_EXCEPTION': 'Granted Class-Wide Exception',
            'EXCUSE_STUDENT_ABSENCE': 'Excused Student Absence',
            'SUPER_ADMIN_CREATE_DISTRICT': 'Created District',
            'SUPER_ADMIN_UPDATE_DISTRICT': 'Updated District',
            'SUPER_ADMIN_DELETE_DISTRICT': 'Deleted District',
            'SUPER_ADMIN_CREATE_SCHOOL': 'Created School',
            'SUPER_ADMIN_UPDATE_SCHOOL': 'Updated School',
            'SUPER_ADMIN_DELETE_SCHOOL': 'Deleted School',
            'SUPER_ADMIN_CREATE_ADMIN': 'Created Admin',
            'SUPER_ADMIN_UPDATE_ADMIN': 'Updated Admin',
            'SUPER_ADMIN_DELETE_ADMIN': 'Deleted Admin',
            'ADMIN_LOGIN_SUCCESS': 'Admin Login',
            'EMERGENCY_OVERRIDE_ACTIVATED': 'Emergency Override Activated',
            'EMERGENCY_OVERRIDE_DEACTIVATED': 'Emergency Override Deactivated',
            'ACCOMMODATION_REQUESTED': 'Accommodation Requested',
            'ACCOMMODATION_APPROVED': 'Accommodation Approved',
            'ACCOMMODATION_DENIED': 'Accommodation Denied',
            'ACCOMMODATION_REVOKED': 'Accommodation Revoked',
            'ACCOMMODATION_RENEWED': 'Accommodation Renewed',
            'LOGIN_FAILED': 'Failed Login Attempt',
            'PASSWORD_RESET_REQUESTED': 'Password Reset Requested',
            'PASSWORD_RESET_COMPLETED': 'Password Reset Completed',
            'EDLINK_SYNC_TRIGGERED': 'EdLink Sync Triggered',
        };
        return actionMap[actionType] || actionType;
    };

    // Download audit log as CSV
    const downloadAuditLog = () => {
        const auditLog = auditLogData?.logs || [];

        // CSV headers
        const headers = ['Timestamp', 'Action', 'Performed By', 'Details'];

        // CSV rows
        const rows = auditLog.map(log => [
            new Date(log.timestamp_utc).toLocaleString(),
            formatActionType(log.action_type),
            log.performing_user_id ? `${log.performing_user_id.first_name} ${log.performing_user_id.last_name}` : 'System',
            JSON.stringify(log.details || {})
        ]);

        // Combine headers and rows
        const csvContent = [
            headers.join(','),
            ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
        ].join('\n');

        // Create download link
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.setAttribute('href', url);
        const dateLabel = dateRange === 'custom' && customDates
            ? `${customDates[0].format('YYYY-MM-DD')}_to_${customDates[1].format('YYYY-MM-DD')}`
            : dateRange;
        link.setAttribute('download', `audit-log-${dateLabel}-${new Date().toISOString().split('T')[0]}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        messageApi.success('Audit log downloaded successfully!');
    };

    // Date range options
    const dateRangeOptions = [
        { value: '7d', label: 'Last 7 days' },
        { value: '30d', label: 'Last 30 days' },
        { value: '90d', label: 'Last 90 days' },
        { value: 'custom', label: 'Custom range' },
    ];

    // Action type options for filter
    const actionTypeOptions = [
        { value: 'all', label: 'All Actions' },
        ...(auditLogData?.actionTypes || []).map(type => ({
            value: type,
            label: formatActionType(type)
        }))
    ];

    if (isLoading) {
        return (
            <div style={{ textAlign: 'center', padding: '100px 0' }}>
                <Spin size="large" tip="Loading Command Center..." />
            </div>
        );
    }

    if (isError) {
        return <Alert message="Failed to load dashboard data." type="error" showIcon />;
    }

    // Quick action cards configuration
    const quickActions = [
        {
            title: 'Schedule Management',
            description: 'Manage periods, calendar, classes, and policies',
            icon: <ClockCircleOutlined style={{ fontSize: 32, color: '#1890ff' }} />,
            color: '#e6f7ff',
            borderColor: '#91d5ff',
            route: '/schedule',
            subActions: [
                { label: 'Bell Schedules', route: '/schedule#bell-schedules' },
                { label: 'Calendar', route: '/schedule#calendar' },
                { label: 'Class Assignments', route: '/schedule#class-assignments' },
                { label: 'Period Policies', route: '/schedule#period-policies' }
            ]
        },
        {
            title: 'User Management',
            description: 'Manage students, teachers, and accommodations',
            icon: <TeamOutlined style={{ fontSize: 32, color: '#52c41a' }} />,
            color: '#f6ffed',
            borderColor: '#b7eb8f',
            route: '/users',
            subActions: [
                { label: 'Users', route: '/users' },
                { label: 'Accommodations', route: '/accommodations' }
            ]
        },
        {
            title: 'Compliance & Teachers',
            description: 'Monitor compliance and manage teacher permissions',
            icon: <CheckCircleOutlined style={{ fontSize: 32, color: '#722ed1' }} />,
            color: '#f9f0ff',
            borderColor: '#d3adf7',
            route: '/compliance',
            subActions: [
                { label: 'Compliance Monitoring', route: '/compliance' },
                { label: 'Teacher Activity & Permissions', route: '/teacher-activity' }
            ]
        },
        {
            title: 'School Settings',
            description: 'Configure school hours, geofence, and device protection',
            icon: <SettingOutlined style={{ fontSize: 32, color: '#fa8c16' }} />,
            color: '#fff7e6',
            borderColor: '#ffd591',
            route: '/school-settings',
            subActions: [
                { label: 'Settings', route: '/school-settings' }
            ]
        }
    ];

    const auditLogColumns = [
        {
            title: 'Time',
            dataIndex: 'timestamp_utc',
            width: '25%',
            render: (timestamp) => new Date(timestamp).toLocaleString()
        },
        {
            title: 'Action',
            dataIndex: 'action_type',
            width: '35%',
            render: (actionType) => formatActionType(actionType)
        },
        {
            title: 'User',
            dataIndex: 'performing_user_id',
            width: '40%',
            render: (user) => user ? `${user.first_name} ${user.last_name}` : 'System'
        }
    ];

    return (
        <div>
            {/* Header */}
            <Row justify="space-between" align="middle" style={{ marginBottom: 24 }}>
                <Col>
                    <Title level={2} style={{ margin: 0 }}>Command Center</Title>
                    <Text type="secondary">Live school status and quick actions</Text>
                </Col>
                <Col>
                    <Button
                        type="primary"
                        icon={<SoundOutlined />}
                        onClick={() => setAnnouncementModalVisible(true)}
                    >
                        Send Announcement
                    </Button>
                </Col>
            </Row>

            {/* Main Content: Quick Actions (2x2) on left, Audit Log on right */}
            <Row gutter={24} align="stretch" style={{ display: 'flex', flexWrap: 'wrap' }}>
                {/* Quick Actions - 2x2 Grid */}
                <Col xs={24} lg={14} style={{ display: 'flex', flexDirection: 'column' }}>
                    <Title level={4} style={{ marginBottom: 16 }}>Quick Actions</Title>
                    <div className={styles.quickActionsGrid}>
                        {quickActions.map((action, index) => (
                            <Card
                                key={index}
                                hoverable
                                onClick={() => navigate(action.route)}
                                style={{
                                    background: action.color,
                                    border: `2px solid ${action.borderColor}`,
                                    cursor: 'pointer',
                                }}
                                bodyStyle={{ padding: 20 }}
                            >
                                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                                    <div>{action.icon}</div>
                                    <div>
                                        <Title level={5} style={{ margin: 0, marginBottom: 4 }}>
                                            {action.title}
                                        </Title>
                                        <Text type="secondary" style={{ fontSize: 12 }}>
                                            {action.description}
                                        </Text>
                                    </div>
                                    {action.subActions && (
                                        <div style={{ marginTop: 8 }}>
                                            <Space direction="vertical" size={4} style={{ width: '100%' }}>
                                                {action.subActions.map((sub, idx) => (
                                                    <Button
                                                        key={idx}
                                                        type="text"
                                                        size="small"
                                                        icon={<ArrowRightOutlined />}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            navigate(sub.route);
                                                        }}
                                                        style={{
                                                            fontSize: 11,
                                                            height: 'auto',
                                                            padding: '4px 8px',
                                                            width: '100%',
                                                            justifyContent: 'flex-start'
                                                        }}
                                                    >
                                                        {sub.label}
                                                        {sub.highlight && <Tag color="red" style={{ marginLeft: 8, fontSize: 10 }}>Sync Needed</Tag>}
                                                    </Button>
                                                ))}
                                            </Space>
                                        </div>
                                    )}
                                </Space>
                            </Card>
                        ))}
                    </div>
                </Col>

                {/* Audit Log */}
                <Col xs={24} lg={10} className={styles.auditLogCol} style={{ display: 'flex', flexDirection: 'column' }}>
                    <Title level={4} style={{ marginBottom: 16 }}>Audit Log</Title>
                    <Card
                        title={
                            <Space size="small" wrap>
                                <FilterOutlined />
                                <Select
                                    size="small"
                                    value={dateRange}
                                    onChange={(value) => {
                                        setDateRange(value);
                                        if (value !== 'custom') setCustomDates(null);
                                    }}
                                    options={dateRangeOptions}
                                    style={{ width: 130 }}
                                />
                                {dateRange === 'custom' && (
                                    <DatePicker.RangePicker
                                        size="small"
                                        value={customDates}
                                        onChange={setCustomDates}
                                        style={{ width: 220 }}
                                    />
                                )}
                                <Select
                                    size="small"
                                    value={actionTypeFilter}
                                    onChange={setActionTypeFilter}
                                    options={actionTypeOptions}
                                    style={{ width: 160 }}
                                    popupMatchSelectWidth={false}
                                    dropdownStyle={{ minWidth: 220 }}
                                />
                            </Space>
                        }
                        extra={
                            <Button
                                size="small"
                                icon={<DownloadOutlined />}
                                onClick={downloadAuditLog}
                                disabled={!auditLogData?.logs?.length}
                            >
                                Download
                            </Button>
                        }
                        style={{ flex: 1 }}
                        bodyStyle={{ maxHeight: '500px', overflowY: 'auto' }}
                    >
                        {auditLogsLoading ? (
                            <div style={{ textAlign: 'center', padding: '40px 0' }}>
                                <Spin size="small" />
                            </div>
                        ) : auditLogData?.logs?.length > 0 ? (
                            <Table
                                size="small"
                                dataSource={auditLogData.logs}
                                columns={auditLogColumns}
                                rowKey={(record) => record._id || record.timestamp_utc}
                                pagination={false}
                                showHeader={true}
                                scroll={{ x: 'max-content' }}
                            />
                        ) : (
                            <div style={{ textAlign: 'center', padding: '40px 0' }}>
                                <HistoryOutlined style={{ fontSize: 48, color: '#8c8c8c', marginBottom: 16 }} />
                                <div>
                                    <Text type="secondary">No activity recorded for this period</Text>
                                </div>
                            </div>
                        )}
                    </Card>
                </Col>
            </Row>

            <SentAnnouncementsList messageApi={messageApi} viewerRole="admin" />

            {/* Announcement Modal */}
            <SendAnnouncementModal
                visible={announcementModalVisible}
                onCancel={() => setAnnouncementModalVisible(false)}
                onSend={(payload) => sendAnnouncementMutation.mutate(payload)}
                sending={sendAnnouncementMutation.isPending}
                senderType="admin"
                gradeOptions={dashboardData?.gradeLevels || []}
            />
        </div>
    );
};

export default DashboardPage;
