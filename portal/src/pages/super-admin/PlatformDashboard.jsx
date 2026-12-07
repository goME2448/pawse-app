/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PlatformDashboard.jsx
 * @description Super admin Command Center dashboard with platform health,
 *              per-school status, compliance trends, and activity feed
 * @module portal/pages/super-admin/PlatformDashboard
 */

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import {
    Row, Col, Card, Statistic, Typography, Spin, Alert,
    Table, Tag, Tooltip, Progress, Input
} from 'antd';
import {
    BankOutlined, TeamOutlined, SafetyCertificateOutlined,
    WarningOutlined, MobileOutlined, HeartOutlined, SearchOutlined
} from '@ant-design/icons';
import api from '../../services/api';
import { useAuthStore } from '../../store/authStore';

const { Title, Text } = Typography;

/** Action type → human-readable label */
const ACTION_LABELS = {
    SUPER_ADMIN_CREATE_ADMIN: 'New admin created',
    SUPER_ADMIN_UPDATE_ADMIN: 'Admin updated',
    SUPER_ADMIN_DELETE_ADMIN: 'Admin removed',
    SUPER_ADMIN_UPDATE_SCHOOL: 'School settings updated',
    ADMIN_UPDATE_SCHOOL_SETTINGS: 'School settings changed',
    SUPER_ADMIN_CREATE_DISTRICT: 'New district created',
    SUPER_ADMIN_CREATE_SCHOOL: 'New school created',
    SUPER_ADMIN_DELETE_SCHOOL: 'School deleted',
    SUPER_ADMIN_DELETE_DISTRICT: 'District deleted',
    EDLINK_SYNC_TRIGGERED: 'EdLink sync completed',
    PASSWORD_RESET_COMPLETED: 'Password reset completed',
    EMERGENCY_OVERRIDE_ACTIVATED: 'Emergency override activated',
    EMERGENCY_OVERRIDE_DEACTIVATED: 'Emergency override deactivated',
};

/** Activity category → border color */
const CATEGORY_COLORS = {
    config: '#1890ff',
    growth: '#722ed1',
    success: '#52c41a',
    warning: '#faad14',
    default: '#8c8c8c',
};

/** Status → Tag color */
const STATUS_COLORS = { healthy: 'green', warning: 'gold', issues: 'red' };
const STATUS_LABELS = { healthy: 'Healthy', warning: 'Warning', issues: 'Issues' };

/**
 * Formats an ISO timestamp as a relative time string (e.g., "2h ago").
 * @param {string|null} isoString - ISO 8601 timestamp
 * @returns {string} Relative time or "N/A"
 */
function formatRelativeTime(isoString) {
    if (!isoString) return 'N/A';
    const diff = Date.now() - new Date(isoString).getTime();
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
}

/**
 * Returns a color for a relative time value based on thresholds.
 * @param {string|null} isoString - ISO timestamp
 * @param {number} yellowMinutes - Minutes threshold for yellow
 * @param {number} redMinutes - Minutes threshold for red
 * @returns {string} CSS color
 */
function getTimeColor(isoString, yellowMinutes, redMinutes) {
    if (!isoString) return '#8c8c8c';
    const minutes = (Date.now() - new Date(isoString).getTime()) / 60000;
    if (minutes > redMinutes) return '#ff4d4f';
    if (minutes > yellowMinutes) return '#faad14';
    return '#52c41a';
}

/** Returns a color for compliance percentage */
function getComplianceColor(rate) {
    if (rate === null || rate === undefined) return '#8c8c8c';
    if (rate >= 85) return '#52c41a';
    if (rate >= 70) return '#faad14';
    return '#ff4d4f';
}

const PlatformDashboard = () => {
    useDocumentTitle('Command Center');

    const [schoolSearch, setSchoolSearch] = useState('');
    const authUser = useAuthStore(state => state.user);

    const { data, isLoading, isError } = useQuery({
        queryKey: ['platformHealth'],
        queryFn: () => api.get('/super-admin/platform-health').then(res => res.data),
        refetchInterval: 60000,
        refetchOnWindowFocus: true,
    });

    if (isLoading) return <Spin size="large" style={{ display: 'block', marginTop: 100 }} />;
    if (isError) return <Alert message="Error loading platform health data" type="error" showIcon />;

    const { metrics, schools, complianceTrend, onboardingFunnel, recentActivity } = data;

    // --- Metric Cards ---
    const metricCards = [
        {
            title: 'Active Schools',
            value: metrics.activeSchools,
            icon: <BankOutlined />,
            delta: metrics.activeSchoolsDelta > 0
                ? `+${metrics.activeSchoolsDelta} this month`
                : 'No new this month',
            deltaColor: metrics.activeSchoolsDelta > 0 ? '#52c41a' : '#8c8c8c',
        },
        {
            title: 'Total Students',
            value: metrics.totalStudents,
            icon: <TeamOutlined />,
            delta: metrics.totalStudentsDelta > 0
                ? `+${metrics.totalStudentsDelta} this month`
                : 'No new this month',
            deltaColor: metrics.totalStudentsDelta > 0 ? '#52c41a' : '#8c8c8c',
        },
        {
            title: 'Compliance Rate',
            value: metrics.complianceRate,
            suffix: metrics.complianceRate !== null ? '%' : '',
            icon: <SafetyCertificateOutlined />,
            valueStyle: { color: getComplianceColor(metrics.complianceRate) },
            delta: metrics.complianceRateDelta !== null ? `${metrics.complianceRateDelta}% vs last week` : '--',
            deltaColor: '#8c8c8c',
        },
        {
            title: 'Needs Attention',
            value: metrics.needsAttention,
            icon: <WarningOutlined />,
            valueStyle: metrics.needsAttention > 0 ? { color: '#faad14' } : {},
            delta: metrics.needsAttention > 0
                ? Object.entries(metrics.attentionBreakdown)
                    .filter(([, v]) => v > 0)
                    .map(([k, v]) => `${v} ${k}`)
                    .join(', ')
                : 'All clear',
            deltaColor: metrics.needsAttention > 0 ? '#faad14' : '#52c41a',
        },
        {
            title: 'Enrolled Devices',
            value: metrics.enrolledDevices,
            icon: <MobileOutlined />,
            delta: `${metrics.deviceEnrollmentRate}% of students`,
            deltaColor: metrics.deviceEnrollmentRate >= 90 ? '#52c41a' : '#faad14',
        },
        {
            title: 'Heartbeat Rate',
            value: metrics.heartbeatRate,
            suffix: metrics.heartbeatRate !== null ? '%' : '',
            icon: <HeartOutlined />,
            valueStyle: metrics.heartbeatRate !== null
                ? { color: metrics.heartbeatRate >= 90 ? '#52c41a' : '#faad14' }
                : {},
            delta: metrics.heartbeatRate !== null ? 'right now' : '--',
            deltaColor: '#8c8c8c',
        },
    ];

    // --- School Health Table ---
    const schoolColumns = [
        {
            title: 'School',
            dataIndex: 'name',
            sorter: (a, b) => a.name.localeCompare(b.name),
            render: (name, record) => (
                <div>
                    <Text strong>{name}</Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 12 }}>{record.districtName}</Text>
                </div>
            ),
        },
        {
            title: 'Students',
            dataIndex: 'students',
            sorter: (a, b) => a.students - b.students,
            align: 'right',
        },
        {
            title: 'Devices',
            dataIndex: 'devices',
            sorter: (a, b) => a.devices - b.devices,
            align: 'right',
            render: (devices, record) => (
                <span>
                    {devices}{' '}
                    <Text type="secondary" style={{ fontSize: 12 }}>
                        ({record.deviceRate ?? '--'}%)
                    </Text>
                </span>
            ),
        },
        {
            title: 'Compliance',
            dataIndex: 'complianceRate',
            sorter: (a, b) => (a.complianceRate ?? -1) - (b.complianceRate ?? -1),
            align: 'right',
            render: (rate) => (
                <Text style={{ color: getComplianceColor(rate), fontWeight: 600 }}>
                    {rate !== null ? `${rate}%` : '--'}
                </Text>
            ),
        },
        {
            title: 'EdLink Sync',
            dataIndex: 'lastSyncAt',
            sorter: (a, b) => new Date(a.lastSyncAt || 0) - new Date(b.lastSyncAt || 0),
            render: (lastSyncAt, record) => {
                if (!record.syncStatus && !lastSyncAt) return <Text type="secondary">N/A</Text>;
                if (record.syncStatus === 'error') return <Text style={{ color: '#ff4d4f' }}>Error</Text>;
                if (record.syncStatus === 'paused') return <Text style={{ color: '#faad14' }}>Paused</Text>;
                if (record.syncStatus === 'disconnected') return <Text style={{ color: '#faad14' }}>Disconnected</Text>;
                return (
                    <Text style={{ color: getTimeColor(lastSyncAt, 720, 2880) }}>
                        {formatRelativeTime(lastSyncAt)}
                    </Text>
                );
            },
        },
        {
            title: 'Last Heartbeat',
            dataIndex: 'lastHeartbeat',
            sorter: (a, b) => new Date(a.lastHeartbeat || 0) - new Date(b.lastHeartbeat || 0),
            render: (ts) => (
                <Text style={{ color: getTimeColor(ts, 15, 30) }}>
                    {formatRelativeTime(ts)}
                </Text>
            ),
        },
        {
            title: 'Status',
            dataIndex: 'status',
            sorter: (a, b) => {
                const order = { issues: 0, warning: 1, healthy: 2 };
                return (order[a.status] ?? 3) - (order[b.status] ?? 3);
            },
            defaultSortOrder: 'ascend',
            render: (status, record) => (
                <Tooltip title={record.statusReasons.length > 0
                    ? `Issues: ${record.statusReasons.join(', ')}`
                    : 'All systems healthy'
                }>
                    <Tag color={STATUS_COLORS[status]}>{STATUS_LABELS[status]}</Tag>
                </Tooltip>
            ),
        },
    ];

    // --- Compliance Trend (today only in v1) ---
    const complianceTrendSection = (
        <Card title="7-Day Compliance Trend" size="small">
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 80 }}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Today'].map((day, i) => {
                    const isToday = i === 6;
                    const value = isToday ? complianceTrend.today : null;
                    return (
                        <Tooltip key={day} title={isToday ? `${value}%` : 'N/A'}>
                            <div style={{
                                flex: 1,
                                height: isToday && value !== null ? `${value}%` : '100%',
                                background: isToday ? '#52c41a' : '#f0f0f0',
                                borderRadius: 3,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: 10,
                                color: isToday ? '#fff' : '#bfbfbf',
                            }}>
                                {!isToday && 'N/A'}
                            </div>
                        </Tooltip>
                    );
                })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Today'].map(day => (
                    <Text key={day} type="secondary" style={{ fontSize: 10, flex: 1, textAlign: 'center' }}>
                        {day}
                    </Text>
                ))}
            </div>
            <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 8 }}>
                Historical trends available when daily snapshots are enabled.
            </Text>
        </Card>
    );

    // --- Onboarding Funnel ---
    const funnelSteps = [
        { label: 'Students', count: onboardingFunnel.students, color: '#1890ff', pct: 100 },
        {
            label: 'Devices Enrolled',
            count: onboardingFunnel.devicesEnrolled,
            color: '#722ed1',
            pct: onboardingFunnel.students > 0
                ? Math.round((onboardingFunnel.devicesEnrolled / onboardingFunnel.students) * 100) : 0,
        },
        {
            label: 'Setup Complete',
            count: onboardingFunnel.setupComplete,
            color: '#52c41a',
            pct: onboardingFunnel.students > 0
                ? Math.round((onboardingFunnel.setupComplete / onboardingFunnel.students) * 100) : 0,
        },
    ];

    const onboardingFunnelSection = (
        <Card title="Onboarding Funnel" size="small" style={{ marginTop: 16 }}>
            {funnelSteps.map(step => (
                <div key={step.label} style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                        <Text style={{ fontSize: 12 }}>{step.label}</Text>
                        <Text style={{ fontSize: 12 }}>{step.count} ({step.pct}%)</Text>
                    </div>
                    <Progress
                        percent={step.pct}
                        showInfo={false}
                        strokeColor={step.color}
                        size="small"
                    />
                </div>
            ))}
        </Card>
    );

    // --- Recent Activity Feed ---
    const activityFeedSection = (
        <Card title="Recent Activity" size="small">
            {recentActivity.length === 0 ? (
                <Text type="secondary">No recent activity</Text>
            ) : (
                recentActivity.map((item, i) => {
                    const actorLabel = item.actorUserId && item.actorUserId === authUser?.userId
                        ? 'You'
                        : item.actorName || 'System';
                    return (
                        <div
                            key={i}
                            style={{
                                borderLeft: `3px solid ${CATEGORY_COLORS[item.category] || CATEGORY_COLORS.default}`,
                                paddingLeft: 12,
                                marginBottom: 12,
                            }}
                        >
                            <Text style={{ fontSize: 13 }}>
                                {ACTION_LABELS[item.action] || item.action}
                            </Text>
                            <br />
                            <Text type="secondary" style={{ fontSize: 11 }}>
                                {actorLabel} &middot; {formatRelativeTime(item.timestamp)}
                            </Text>
                        </div>
                    );
                })
            )}
            <div style={{ textAlign: 'center', marginTop: 8 }}>
                <a href="/super-admin/audit-logs" style={{ fontSize: 12 }}>
                    View all activity →
                </a>
            </div>
        </Card>
    );

    return (
        <div>
            <Title level={2} style={{ marginBottom: 24 }}>Command Center</Title>

            {/* Section 1: Metric Cards */}
            <Row gutter={[16, 16]}>
                {metricCards.map(card => (
                    <Col xs={12} sm={8} lg={4} key={card.title}>
                        <Card size="small">
                            <Statistic
                                title={card.title}
                                value={card.value ?? '--'}
                                suffix={card.suffix}
                                prefix={card.icon}
                                valueStyle={card.valueStyle}
                            />
                            {card.delta && (
                                <Text style={{ fontSize: 12, color: card.deltaColor }}>
                                    {card.delta}
                                </Text>
                            )}
                        </Card>
                    </Col>
                ))}
            </Row>

            {/* Section 2: School Health Table */}
            <Card
                style={{ marginTop: 24 }}
                title="School Health"
                extra={schools.length >= 10 && (
                    <Input
                        placeholder="Search schools..."
                        prefix={<SearchOutlined />}
                        value={schoolSearch}
                        onChange={e => setSchoolSearch(e.target.value)}
                        style={{ width: 200 }}
                        allowClear
                    />
                )}
            >
                <Table
                    dataSource={schoolSearch
                        ? schools.filter(s => s.name.toLowerCase().includes(schoolSearch.toLowerCase()))
                        : schools
                    }
                    columns={schoolColumns}
                    rowKey="id"
                    size="small"
                    pagination={schools.length >= 10 ? { pageSize: 10 } : false}
                    scroll={{ x: 800 }}
                />
            </Card>

            {/* Section 3 & 4: Bottom Row */}
            <Row gutter={[16, 16]} style={{ marginTop: 24 }}>
                <Col xs={24} lg={12}>
                    {complianceTrendSection}
                    {onboardingFunnelSection}
                </Col>
                <Col xs={24} lg={12}>
                    {activityFeedSection}
                </Col>
            </Row>
        </div>
    );
};

export default PlatformDashboard;
