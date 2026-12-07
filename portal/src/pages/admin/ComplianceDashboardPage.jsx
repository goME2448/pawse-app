/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ComplianceDashboardPage.jsx
 * @description Real-time compliance monitoring dashboard for school administrators
 * @module portal/pages/admin/ComplianceDashboardPage
 */

import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import {
    Row,
    Col,
    Card,
    Typography,
    Spin,
    Alert,
    Table,
    Tag,
    Space,
    Select,
    Input,
    Progress,
    Statistic,
    Badge,
    Button,
    Tooltip,
    Popconfirm
} from 'antd';
import {
    CheckCircleOutlined,
    WarningOutlined,
    CloseCircleOutlined,
    QuestionCircleOutlined,
    ReloadOutlined,
    SearchOutlined,
    FilterOutlined,
    TeamOutlined
} from '@ant-design/icons';
import api from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import { useOutletContext } from 'react-router-dom';
import styles from './ComplianceDashboardPage.module.css';

const { Title, Text } = Typography;

/**
 * Real-time compliance monitoring dashboard for admins
 *
 * Features:
 * - Live compliance status overview with auto-refresh
 * - Filter by grade level, compliance status
 * - Searchable student list
 * - Compliance statistics summary
 * - Auto-refresh every 30 seconds
 *
 * @component
 * @returns {React.ReactElement} Compliance dashboard page
 */
const ComplianceDashboardPage = () => {
    useDocumentTitle('Compliance');
    const { user } = useAuthStore();
    const [searchText, setSearchText] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [gradeFilter, setGradeFilter] = useState('all');
    const [lastRefresh, setLastRefresh] = useState(new Date());

    // Fetch compliance data
    const { data: complianceResponse, isLoading, isError, refetch, isFetching } = useQuery({
        queryKey: ['admin-compliance', user?.schoolId],
        queryFn: async () => {
            const response = await api.get(`/admin/compliance/schools/${user.schoolId}/status`);
            return response.data;
        },
        enabled: !!user?.schoolId,
        refetchInterval: 30000,
    });

    const messageApi = useOutletContext();
    const queryClient = useQueryClient();

    const dismissNoteMutation = useMutation({
        mutationFn: (noteId) => api.patch(`/admin/compliance/notes/${noteId}/dismiss`),
        onSuccess: () => {
            messageApi.success('Note dismissed');
            queryClient.invalidateQueries({ queryKey: ['admin-compliance'] });
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to dismiss note');
        },
    });

    // Handle both paginated response { data: [], pagination: {} } and legacy array response
    const complianceData = React.useMemo(() => {
        if (!complianceResponse) return [];
        // New paginated format
        if (complianceResponse.data && Array.isArray(complianceResponse.data)) {
            return complianceResponse.data;
        }
        // Legacy array format (backwards compatibility)
        if (Array.isArray(complianceResponse)) {
            return complianceResponse;
        }
        return [];
    }, [complianceResponse]);

    // Update last refresh time when data updates
    useEffect(() => {
        if (!isFetching && complianceData) {
            setLastRefresh(new Date());
        }
    }, [isFetching, complianceData]);

    // Calculate statistics
    const stats = React.useMemo(() => {
        if (!complianceData || complianceData.length === 0) {
            return { total: 0, compliant: 0, warning: 0, nonCompliant: 0, unknown: 0, flagged: 0 };
        }

        return complianceData.reduce((acc, student) => {
            acc.total++;
            if (student.activeNotes?.length > 0) acc.flagged++;
            switch (student.status) {
                case 'Active': acc.compliant++; break;
                case 'Warning': acc.warning++; break;
                case 'Non-Compliant': acc.nonCompliant++; break;
                default: acc.unknown++;
            }
            return acc;
        }, { total: 0, compliant: 0, warning: 0, nonCompliant: 0, unknown: 0, flagged: 0 });
    }, [complianceData]);

    // Get unique grade levels for filter
    const gradeOptions = React.useMemo(() => {
        if (!complianceData) return [];
        const grades = [...new Set(complianceData.map(s => s.gradeLevel).filter(Boolean))];
        return grades.sort((a, b) => {
            const numA = parseInt(a);
            const numB = parseInt(b);
            if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
            return a.localeCompare(b);
        });
    }, [complianceData]);

    // Filter and search data
    const filteredData = React.useMemo(() => {
        if (!complianceData) return [];

        return complianceData.filter(student => {
            // Status filter
            if (statusFilter === 'flagged') {
                if (!student.activeNotes?.length) return false;
            } else if (statusFilter !== 'all' && student.status !== statusFilter) {
                return false;
            }

            // Grade filter
            if (gradeFilter !== 'all' && student.gradeLevel !== gradeFilter) {
                return false;
            }

            // Search filter
            if (searchText) {
                const searchLower = searchText.toLowerCase();
                const fullName = `${student.firstName} ${student.lastName}`.toLowerCase();
                if (!fullName.includes(searchLower)) {
                    return false;
                }
            }

            return true;
        });
    }, [complianceData, statusFilter, gradeFilter, searchText]);

    // Get status icon and color
    const getStatusConfig = (status) => {
        const configs = {
            'Active': { icon: <CheckCircleOutlined />, color: 'success', bgColor: '#f6ffed', borderColor: '#b7eb8f' },
            'Off-Campus': { icon: <CheckCircleOutlined />, color: 'processing', bgColor: '#e6f7ff', borderColor: '#91d5ff' },
            'Warning': { icon: <WarningOutlined />, color: 'warning', bgColor: '#fffbe6', borderColor: '#ffe58f' },
            'Non-Compliant': { icon: <CloseCircleOutlined />, color: 'error', bgColor: '#fff2f0', borderColor: '#ffccc7' },
            'Unresponsive': { icon: <WarningOutlined />, color: 'warning', bgColor: '#fff7e6', borderColor: '#ffd591' },
            'Unknown': { icon: <QuestionCircleOutlined />, color: 'default', bgColor: '#fafafa', borderColor: '#d9d9d9' }
        };
        return configs[status] || configs['Unknown'];
    };

    const renderNotes = (activeNotes) => {
        if (!activeNotes || activeNotes.length === 0) return null;
        return activeNotes.map((n) => (
            <div
                key={n._id}
                style={{
                    background: '#fff7ed',
                    border: '1px solid #fed7aa',
                    borderRadius: 6,
                    padding: '8px 12px',
                    marginBottom: 8,
                }}
            >
                <Text style={{ fontSize: 13 }}>{n.note}</Text>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                        — {n.teacherName}
                        {n.className && `, ${n.className}`}
                        {n.periodName && ` (${n.periodName})`}
                    </Text>
                    <Popconfirm
                        title="Dismiss this note?"
                        onConfirm={() => dismissNoteMutation.mutate(n._id)}
                        okText="Dismiss"
                        cancelText="Cancel"
                    >
                        <Button type="link" size="small" style={{ padding: 0, fontSize: 11 }}>
                            Dismiss
                        </Button>
                    </Popconfirm>
                </div>
            </div>
        ));
    };

    // Table columns
    const columns = [
        {
            title: 'Student',
            key: 'name',
            render: (_, record) => (
                <div className={styles.studentName}>
                    <Text strong>
                        {record.firstName} {record.lastName}
                        {record.activeNotes?.length > 0 && (
                            <Tag color="orange" style={{ marginLeft: 6, fontSize: 10, lineHeight: '16px', padding: '0 4px' }}>
                                <WarningOutlined /> {record.activeNotes.length} {record.activeNotes.length === 1 ? 'note' : 'notes'}
                            </Tag>
                        )}
                    </Text>
                    {record.gradeLevel && (
                        <div>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                Grade {record.gradeLevel}
                            </Text>
                        </div>
                    )}
                </div>
            ),
            sorter: (a, b) => `${a.lastName}${a.firstName}`.localeCompare(`${b.lastName}${b.firstName}`),
        },
        {
            title: 'Status',
            dataIndex: 'status',
            key: 'status',
            render: (status) => {
                const config = getStatusConfig(status);
                return (
                    <Tag icon={config.icon} color={config.color}>
                        {status}
                    </Tag>
                );
            },
            sorter: (a, b) => {
                const order = ['Non-Compliant', 'Unresponsive', 'Warning', 'Off-Campus', 'Unknown', 'Active'];
                return order.indexOf(a.status) - order.indexOf(b.status);
            },
            defaultSortOrder: 'ascend',
        },
        {
            title: 'Details',
            dataIndex: 'reason',
            key: 'reason',
            className: styles.detailsColumn,
            render: (reason, record) => (
                <div>
                    {renderNotes(record.activeNotes)}
                    <Text type="secondary" style={{ fontSize: 13 }}>
                        {reason}
                    </Text>
                </div>
            ),
        },
    ];

    if (isLoading) {
        return (
            <div style={{ textAlign: 'center', padding: '100px 0' }}>
                <Spin size="large" tip="Loading compliance data..." />
            </div>
        );
    }

    if (isError) {
        return <Alert message="Failed to load compliance data." type="error" showIcon />;
    }

    const complianceRate = stats.total > 0
        ? Math.round((stats.compliant / stats.total) * 100)
        : 100;

    return (
        <div>
            {/* Header */}
            <div style={{ marginBottom: 24 }}>
                <Title level={2} style={{ margin: 0 }}>Compliance Monitor</Title>
                <Text type="secondary">Real-time device compliance status</Text>
                <div className={styles.headerActions}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                        Last updated: {lastRefresh.toLocaleTimeString()}
                    </Text>
                    <Button
                        icon={<ReloadOutlined spin={isFetching} />}
                        onClick={() => refetch()}
                        size="small"
                    >
                        Refresh
                    </Button>
                </div>
            </div>

            {/* Alert for issues */}
            {stats.nonCompliant > 0 && (
                <Alert
                    message={`${stats.nonCompliant} student${stats.nonCompliant !== 1 ? 's' : ''} currently non-compliant`}
                    description={stats.warning > 0
                        ? `Additional ${stats.warning} student${stats.warning !== 1 ? 's' : ''} with warnings`
                        : undefined
                    }
                    type="error"
                    showIcon
                    style={{ marginBottom: 24 }}
                />
            )}

            {/* Statistics Cards */}
            <Row gutter={16} style={{ marginBottom: 24, display: 'flex', flexWrap: 'wrap' }}>
                <Col xs={24} sm={12} lg={8}>
                    <Card style={{ height: '100%' }}>
                        <Row align="middle" gutter={16}>
                            <Col flex="auto">
                                <Statistic
                                    title="Overall Compliance Rate"
                                    value={complianceRate}
                                    suffix="%"
                                    valueStyle={{
                                        color: complianceRate >= 90 ? '#52c41a' :
                                               complianceRate >= 70 ? '#faad14' : '#ff4d4f'
                                    }}
                                />
                            </Col>
                            <Col>
                                <Progress
                                    type="circle"
                                    percent={complianceRate}
                                    width={64}
                                    strokeColor={
                                        complianceRate >= 90 ? '#52c41a' :
                                        complianceRate >= 70 ? '#faad14' : '#ff4d4f'
                                    }
                                />
                            </Col>
                        </Row>
                    </Card>
                </Col>
                <Col xs={24} sm={12} lg={16}>
                    <Card style={{ height: '100%' }}>
                        <Row gutter={[24, 16]}>
                            {[
                                { key: 'Active', icon: <CheckCircleOutlined />, color: '#52c41a', label: 'Active', value: stats.compliant },
                                { key: 'Warning', icon: <WarningOutlined />, color: '#faad14', label: 'Warning', value: stats.warning },
                                { key: 'Non-Compliant', icon: <CloseCircleOutlined />, color: '#ff4d4f', label: 'Non-Compliant', value: stats.nonCompliant },
                                { key: 'flagged', icon: <WarningOutlined />, color: '#fa8c16', label: 'Flagged', value: stats.flagged },
                            ].map(stat => (
                                <Col xs={12} sm={6} key={stat.key}>
                                    <div
                                        onClick={() => setStatusFilter(statusFilter === stat.key ? 'all' : stat.key)}
                                        onMouseEnter={(e) => {
                                            if (statusFilter !== stat.key) e.currentTarget.style.background = 'rgba(0, 0, 0, 0.04)';
                                        }}
                                        onMouseLeave={(e) => {
                                            if (statusFilter !== stat.key) e.currentTarget.style.background = 'transparent';
                                        }}
                                        style={{
                                            cursor: 'pointer',
                                            padding: 8,
                                            borderRadius: 8,
                                            border: statusFilter === stat.key ? `2px solid ${stat.color}` : '2px solid transparent',
                                            background: statusFilter === stat.key ? `${stat.color}08` : 'transparent',
                                            transition: 'all 0.2s',
                                        }}
                                    >
                                        <Statistic
                                            title={<span style={{ color: stat.color }}>{stat.icon} {stat.label}</span>}
                                            value={stat.value}
                                            valueStyle={{ color: stat.color }}
                                        />
                                    </div>
                                </Col>
                            ))}
                        </Row>
                    </Card>
                </Col>
            </Row>

            {/* Filters */}
            <Card style={{ marginBottom: 24 }}>
                <div className={styles.filtersGrid}>
                    <Input
                        placeholder="Search students..."
                        prefix={<SearchOutlined />}
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        allowClear
                    />
                    <div className={styles.filterSelects}>
                        <Select
                            placeholder="Filter by status"
                            value={statusFilter}
                            onChange={setStatusFilter}
                            style={{ flex: 1 }}
                            suffixIcon={<FilterOutlined />}
                        >
                            <Select.Option value="all">All Statuses</Select.Option>
                            <Select.Option value="Non-Compliant">
                                <Tag color="error">Non-Compliant</Tag>
                            </Select.Option>
                            <Select.Option value="Warning">
                                <Tag color="warning">Warning</Tag>
                            </Select.Option>
                            <Select.Option value="Unresponsive">
                                <Tag color="warning">Unresponsive</Tag>
                            </Select.Option>
                            <Select.Option value="Active">
                                <Tag color="success">Active</Tag>
                            </Select.Option>
                            <Select.Option value="Off-Campus">
                                <Tag color="processing">Off-Campus</Tag>
                            </Select.Option>
                            <Select.Option value="Unknown">
                                <Tag>Unknown</Tag>
                            </Select.Option>
                            <Select.Option value="flagged">
                                <Tag color="orange">Flagged</Tag>
                            </Select.Option>
                        </Select>
                        <Select
                            placeholder="Filter by grade"
                            value={gradeFilter}
                            onChange={setGradeFilter}
                            style={{ flex: 1 }}
                            suffixIcon={<TeamOutlined />}
                        >
                            <Select.Option value="all">All Grades</Select.Option>
                            {gradeOptions.map(grade => (
                                <Select.Option key={grade} value={grade}>
                                    Grade {grade}
                                </Select.Option>
                            ))}
                        </Select>
                    </div>
                    <Text type="secondary" style={{ textAlign: 'center', display: 'block' }}>
                        Showing {filteredData.length} of {stats.total} students
                    </Text>
                </div>
            </Card>

            {/* Student Table */}
            <Card title="Student Compliance Status" className={styles.complianceTable}>
                <Table
                    dataSource={filteredData}
                    columns={columns}
                    rowKey="userId"
                    expandable={{
                        expandedRowRender: (record) => (
                            <div>
                                {renderNotes(record.activeNotes)}
                                {record.reason && (
                                    <Text type="secondary" style={{ fontSize: 13 }}>{record.reason}</Text>
                                )}
                            </div>
                        ),
                        rowExpandable: (record) => !!record.reason || (record.activeNotes && record.activeNotes.length > 0),
                        expandRowByClick: true,
                        columnWidth: 32,
                    }}
                    pagination={{
                        pageSize: 25,
                        showSizeChanger: true,
                        showTotal: (total, range) => `${range[0]}-${range[1]} of ${total} students`,
                    }}
                    rowClassName={(record) => {
                        return `compliance-row-${record.status.toLowerCase().replace('-', '')}`;
                    }}
                />
            </Card>
        </div>
    );
};

export default ComplianceDashboardPage;
