/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AccommodationsPage.jsx
 * @description Admin page for managing student accommodation requests
 * @module portal/pages/admin/AccommodationsPage
 */

import React, { useState } from 'react';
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
    Statistic,
    Button,
    message,
    Popconfirm
} from 'antd';
import {
    FileProtectOutlined,
    ClockCircleOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    ExclamationCircleOutlined,
    ReloadOutlined,
    SearchOutlined,
    FilterOutlined,
    EyeOutlined,
    ToolOutlined,
    FileTextOutlined,
    StopOutlined,
    MobileOutlined,
    UserOutlined
} from '@ant-design/icons';
import api from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import dayjs from 'dayjs';
import styles from './AccommodationsPage.module.css';
import ApproveAccommodationModal from '../../components/admin/ApproveAccommodationModal';
import DenyAccommodationModal from '../../components/admin/DenyAccommodationModal';
import AccommodationDetailModal from '../../components/admin/AccommodationDetailModal';

const { Title, Text } = Typography;

/**
 * Status tag color mapping
 */
const STATUS_COLORS = {
    pending: 'warning',
    approved: 'success',
    denied: 'error',
    expired: 'default',
    revoked: 'default'
};

/**
 * Accommodation type display config
 * Note: Medical apps are always allowed by default, so no medical type needed
 */
const TYPE_CONFIG = {
    iep_504: { label: 'IEP/504', color: 'purple', icon: <FileProtectOutlined /> },
    assistive_tech: { label: 'Assistive Tech', color: 'cyan', icon: <ToolOutlined /> },
    full_exemption: { label: 'Full Access', color: 'red', icon: <StopOutlined /> },
    other: { label: 'Other', color: 'default', icon: <FileTextOutlined /> }
};

/**
 * Admin accommodations management page
 *
 * Features:
 * - View all accommodation requests across school
 * - Filter by status and type
 * - Approve/deny pending requests
 * - Revoke/renew active accommodations
 * - Statistics dashboard
 *
 * @component
 * @returns {React.ReactElement} Accommodations management page
 */
const AccommodationsPage = () => {
    useDocumentTitle('Accommodations');
    const { user } = useAuthStore();
    const queryClient = useQueryClient();
    const [searchText, setSearchText] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [typeFilter, setTypeFilter] = useState('all');

    // Modal states
    const [approveModalVisible, setApproveModalVisible] = useState(false);
    const [denyModalVisible, setDenyModalVisible] = useState(false);
    const [detailModalVisible, setDetailModalVisible] = useState(false);
    const [selectedRequest, setSelectedRequest] = useState(null);

    // Fetch all accommodations
    const { data, isLoading, isError, refetch, isFetching } = useQuery({
        queryKey: ['admin-accommodations', user?.schoolId],
        queryFn: async () => {
            const response = await api.get('/accommodations/all');
            return response.data;
        },
        enabled: !!user?.schoolId,
        refetchInterval: 60000
    });

    const accommodations = data?.data || [];

    // Fetch device-exempt students
    const { data: exemptData, isLoading: exemptLoading } = useQuery({
        queryKey: ['device-exempt-students', user?.schoolId],
        queryFn: async () => {
            const response = await api.get('/accommodations/device-exempt');
            return response.data;
        },
        enabled: !!user?.schoolId,
        refetchInterval: 60000
    });

    const exemptStudents = exemptData?.data || [];

    // Calculate statistics
    const stats = React.useMemo(() => {
        if (!accommodations.length) {
            return { pending: 0, active: 0, denied: 0, expiringSoon: 0 };
        }

        const now = dayjs();
        const thirtyDaysFromNow = now.add(30, 'day');

        return accommodations.reduce((acc, item) => {
            if (item.status === 'pending') acc.pending++;
            else if (item.status === 'approved') {
                acc.active++;
                if (item.expiry_date && dayjs(item.expiry_date).isBefore(thirtyDaysFromNow)) {
                    acc.expiringSoon++;
                }
            }
            else if (item.status === 'denied') acc.denied++;
            return acc;
        }, { pending: 0, active: 0, denied: 0, expiringSoon: 0 });
    }, [accommodations]);

    // Filter data
    const filteredData = React.useMemo(() => {
        return accommodations.filter(item => {
            // Status filter
            if (statusFilter !== 'all' && item.status !== statusFilter) {
                return false;
            }

            // Type filter
            if (typeFilter !== 'all' && item.accommodation_type !== typeFilter) {
                return false;
            }

            // Search filter
            if (searchText) {
                const searchLower = searchText.toLowerCase();
                const studentName = `${item.student_id?.first_name || ''} ${item.student_id?.last_name || ''}`.toLowerCase();
                const teacherName = `${item.requested_by?.first_name || ''} ${item.requested_by?.last_name || ''}`.toLowerCase();
                if (!studentName.includes(searchLower) && !teacherName.includes(searchLower)) {
                    return false;
                }
            }

            return true;
        });
    }, [accommodations, statusFilter, typeFilter, searchText]);

    // Revoke mutation
    const revokeMutation = useMutation({
        mutationFn: (id) => api.put(`/accommodations/${id}/revoke`),
        onSuccess: () => {
            message.success('Accommodation revoked successfully');
            queryClient.invalidateQueries({ queryKey: ['admin-accommodations'] });
        },
        onError: (error) => {
            message.error(error.response?.data?.message || 'Failed to revoke accommodation');
        }
    });

    // Action handlers
    const handleApprove = (record) => {
        setSelectedRequest(record);
        setApproveModalVisible(true);
    };

    const handleDeny = (record) => {
        setSelectedRequest(record);
        setDenyModalVisible(true);
    };

    const handleViewDetails = (record) => {
        setSelectedRequest(record);
        setDetailModalVisible(true);
    };

    const handleRevoke = (record) => {
        revokeMutation.mutate(record._id);
    };

    const handleModalClose = () => {
        setApproveModalVisible(false);
        setDenyModalVisible(false);
        setDetailModalVisible(false);
        setSelectedRequest(null);
        queryClient.invalidateQueries({ queryKey: ['admin-accommodations'] });
    };

    // Table columns
    const columns = [
        {
            title: 'Student',
            key: 'student',
            width: '18%',
            render: (_, record) => (
                <div>
                    <Text strong>
                        {record.student_id?.first_name} {record.student_id?.last_name}
                    </Text>
                    {record.student_id?.student_details?.grade_level && (
                        <div>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                Grade {record.student_id.student_details.grade_level}
                            </Text>
                        </div>
                    )}
                </div>
            ),
            sorter: (a, b) =>
                `${a.student_id?.last_name}${a.student_id?.first_name}`.localeCompare(
                    `${b.student_id?.last_name}${b.student_id?.first_name}`
                )
        },
        {
            title: 'Requested By',
            key: 'requestedBy',
            width: '15%',
            responsive: ['lg'],
            render: (_, record) => (
                <Text>
                    {record.requested_by?.first_name} {record.requested_by?.last_name}
                </Text>
            )
        },
        {
            title: 'Type',
            dataIndex: 'accommodation_type',
            key: 'type',
            width: '12%',
            render: (type) => {
                const config = TYPE_CONFIG[type] || TYPE_CONFIG.other;
                return (
                    <Tag color={config.color} icon={config.icon}>
                        {config.label}
                    </Tag>
                );
            }
        },
        {
            title: 'Status',
            dataIndex: 'status',
            key: 'status',
            width: '10%',
            render: (status) => (
                <Tag color={STATUS_COLORS[status]}>
                    {status.charAt(0).toUpperCase() + status.slice(1)}
                </Tag>
            ),
            defaultSortOrder: 'ascend',
            sorter: (a, b) => {
                const order = ['pending', 'approved', 'denied', 'expired', 'revoked'];
                return order.indexOf(a.status) - order.indexOf(b.status);
            }
        },
        {
            title: 'Requested',
            dataIndex: 'requested_at',
            key: 'requested_at',
            width: '12%',
            responsive: ['md'],
            render: (date) => dayjs(date).format('MMM D, YYYY'),
            sorter: (a, b) => new Date(a.requested_at) - new Date(b.requested_at)
        },
        {
            title: 'Expiry',
            dataIndex: 'expiry_date',
            key: 'expiry_date',
            width: '12%',
            responsive: ['md'],
            render: (date, record) => {
                if (record.status !== 'approved') return '—';
                if (!date) return 'Not set';
                const expiryDate = dayjs(date);
                const isExpiringSoon = expiryDate.diff(dayjs(), 'day') <= 30;
                return (
                    <Text type={isExpiringSoon ? 'warning' : undefined}>
                        {expiryDate.format('MMM D, YYYY')}
                    </Text>
                );
            }
        },
        {
            title: 'Actions',
            key: 'actions',
            width: '21%',
            responsive: ['md'],
            render: (_, record) => (
                <Space size="small">
                    {record.status === 'pending' && (
                        <>
                            <Button
                                type="primary"
                                size="small"
                                onClick={() => handleApprove(record)}
                                style={{
                                    background: 'linear-gradient(135deg, #52c41a 0%, #73d13d 100%)',
                                    border: 'none'
                                }}
                            >
                                Approve
                            </Button>
                            <Button
                                danger
                                size="small"
                                onClick={() => handleDeny(record)}
                            >
                                Deny
                            </Button>
                        </>
                    )}
                    {record.status === 'approved' && (
                        <Popconfirm
                            title="Revoke this accommodation?"
                            description="This will immediately remove the student's accommodation access."
                            onConfirm={() => handleRevoke(record)}
                            okText="Revoke"
                            cancelText="Cancel"
                            okButtonProps={{ danger: true }}
                        >
                            <Button
                                danger
                                size="small"
                                loading={revokeMutation.isPending}
                            >
                                Revoke
                            </Button>
                        </Popconfirm>
                    )}
                    <Button
                        type="link"
                        size="small"
                        icon={<EyeOutlined />}
                        onClick={() => handleViewDetails(record)}
                    >
                        View
                    </Button>
                </Space>
            )
        }
    ];

    if (isLoading) {
        return (
            <div style={{ textAlign: 'center', padding: '100px 0' }}>
                <Spin size="large" tip="Loading accommodations..." />
            </div>
        );
    }

    if (isError) {
        return <Alert message="Failed to load accommodations data." type="error" showIcon />;
    }

    return (
        <div>
            {/* Header */}
            <Row justify="space-between" align="middle" style={{ marginBottom: 24 }}>
                <Col>
                    <Title level={2} style={{ margin: 0 }}>
                        <FileProtectOutlined style={{ marginRight: 12, color: '#722ed1' }} />
                        Accommodation Management
                    </Title>
                    <Text type="secondary">
                        Review and manage student accommodation requests
                    </Text>
                </Col>
                <Col>
                    <Button
                        icon={<ReloadOutlined spin={isFetching} />}
                        onClick={() => refetch()}
                        size="large"
                    >
                        Refresh
                    </Button>
                </Col>
            </Row>

            {/* Pending Alert */}
            {stats.pending > 0 && (
                <Alert
                    message={`${stats.pending} accommodation request${stats.pending !== 1 ? 's' : ''} awaiting review`}
                    type="warning"
                    showIcon
                    icon={<ClockCircleOutlined />}
                    style={{ marginBottom: 24 }}
                    action={
                        <Button
                            size="small"
                            type="primary"
                            onClick={() => setStatusFilter('pending')}
                        >
                            View Pending
                        </Button>
                    }
                />
            )}

            {/* Statistics Cards */}
            <Row gutter={[16, 16]} style={{ marginBottom: 24 }} className={styles.statsRow}>
                <Col xs={12} sm={6}>
                    <Card style={{ height: '100%' }}>
                        <Statistic
                            title={
                                <Space>
                                    <ClockCircleOutlined style={{ color: '#faad14' }} />
                                    <span>Pending Review</span>
                                </Space>
                            }
                            value={stats.pending}
                            valueStyle={{ color: '#faad14' }}
                        />
                    </Card>
                </Col>
                <Col xs={12} sm={6}>
                    <Card>
                        <Statistic
                            title={
                                <Space>
                                    <CheckCircleOutlined style={{ color: '#52c41a' }} />
                                    <span>Active</span>
                                </Space>
                            }
                            value={stats.active}
                            valueStyle={{ color: '#52c41a' }}
                        />
                    </Card>
                </Col>
                <Col xs={12} sm={6}>
                    <Card>
                        <Statistic
                            title={
                                <Space>
                                    <CloseCircleOutlined style={{ color: '#ff4d4f' }} />
                                    <span>Denied</span>
                                </Space>
                            }
                            value={stats.denied}
                            valueStyle={{ color: '#ff4d4f' }}
                        />
                    </Card>
                </Col>
                <Col xs={12} sm={6}>
                    <Card>
                        <Statistic
                            title={
                                <Space>
                                    <ExclamationCircleOutlined style={{ color: '#fa8c16' }} />
                                    <span>Expiring Soon</span>
                                </Space>
                            }
                            value={stats.expiringSoon}
                            valueStyle={{ color: '#fa8c16' }}
                        />
                    </Card>
                </Col>
            </Row>

            {/* Filters */}
            <Card style={{ marginBottom: 24 }}>
                <div className={styles.filtersGrid}>
                    <Input
                        placeholder="Search by name..."
                        prefix={<SearchOutlined />}
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        allowClear
                        style={{ flex: 1 }}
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
                            <Select.Option value="pending">
                                <Tag color="warning">Pending</Tag>
                            </Select.Option>
                            <Select.Option value="approved">
                                <Tag color="success">Approved</Tag>
                            </Select.Option>
                            <Select.Option value="denied">
                                <Tag color="error">Denied</Tag>
                            </Select.Option>
                            <Select.Option value="expired">
                                <Tag>Expired</Tag>
                            </Select.Option>
                            <Select.Option value="revoked">
                                <Tag>Revoked</Tag>
                            </Select.Option>
                        </Select>
                        <Select
                            placeholder="Filter by type"
                            value={typeFilter}
                            onChange={setTypeFilter}
                            style={{ flex: 1 }}
                        >
                            <Select.Option value="all">All Types</Select.Option>
                            {Object.entries(TYPE_CONFIG).map(([value, config]) => (
                                <Select.Option key={value} value={value}>
                                    <Tag color={config.color}>{config.label}</Tag>
                                </Select.Option>
                            ))}
                        </Select>
                    </div>
                    <Text type="secondary" style={{ textAlign: 'center', display: 'block' }}>
                        Showing {filteredData.length} of {accommodations.length} requests
                    </Text>
                </div>
            </Card>

            {/* Accommodations Table */}
            <Card title="Accommodation Requests">
                <Table
                    dataSource={filteredData}
                    columns={columns}
                    rowKey="_id"
                    expandable={{
                        expandedRowRender: (record) => (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                <div><span style={{ color: '#999', fontSize: 12 }}>Requested By: </span>{record.requested_by?.first_name} {record.requested_by?.last_name}</div>
                                <div><span style={{ color: '#999', fontSize: 12 }}>Requested: </span>{dayjs(record.requested_at).format('MMM D, YYYY')}</div>
                                {record.status === 'approved' && record.expiry_date && (
                                    <div><span style={{ color: '#999', fontSize: 12 }}>Expiry: </span>{dayjs(record.expiry_date).format('MMM D, YYYY')}</div>
                                )}
                                <Space wrap>
                                    {record.status === 'pending' && (
                                        <>
                                            <Button type="primary" size="small" onClick={() => handleApprove(record)} style={{ background: 'linear-gradient(135deg, #52c41a 0%, #73d13d 100%)', border: 'none' }}>Approve</Button>
                                            <Button danger size="small" onClick={() => handleDeny(record)}>Deny</Button>
                                        </>
                                    )}
                                    {record.status === 'approved' && (
                                        <Popconfirm title="Revoke this accommodation?" onConfirm={() => handleRevoke(record._id)} okText="Revoke" okButtonProps={{ danger: true }}>
                                            <Button danger size="small">Revoke</Button>
                                        </Popconfirm>
                                    )}
                                </Space>
                            </div>
                        ),
                        expandRowByClick: true,
                    }}
                    pagination={{
                        pageSize: 20,
                        showSizeChanger: true,
                        showTotal: (total, range) => `${range[0]}-${range[1]} of ${total} requests`
                    }}
                />
            </Card>

            {/* Device-Exempt Students */}
            <Card
                title={
                    <Space>
                        <MobileOutlined style={{ color: '#8c8c8c' }} />
                        <span>Device-Exempt Students</span>
                        {exemptStudents.length > 0 && (
                            <Tag>{exemptStudents.length}</Tag>
                        )}
                    </Space>
                }
                style={{ marginTop: 24 }}
                extra={
                    <Text type="secondary" style={{ fontSize: 12 }}>
                        Students without smartphones (set by teachers)
                    </Text>
                }
            >
                {exemptLoading ? (
                    <div style={{ textAlign: 'center', padding: '24px 0' }}>
                        <Spin />
                    </div>
                ) : exemptStudents.length === 0 ? (
                    <Text type="secondary">
                        No device-exempt students. Teachers can mark students as exempt if they don't have a smartphone.
                    </Text>
                ) : (
                    <Table
                        dataSource={exemptStudents}
                        rowKey="_id"
                        pagination={false}
                        size="small"
                        columns={[
                            {
                                title: 'Student',
                                key: 'student',
                                render: (_, record) => (
                                    <Space>
                                        <UserOutlined style={{ color: '#8c8c8c' }} />
                                        <div>
                                            <Text strong style={{ textDecoration: 'line-through', color: '#8c8c8c' }}>
                                                {record.first_name} {record.last_name}
                                            </Text>
                                            {record.student_details?.grade_level && (
                                                <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                                                    Grade {record.student_details.grade_level}
                                                </Text>
                                            )}
                                        </div>
                                    </Space>
                                )
                            },
                            {
                                title: 'Reason',
                                dataIndex: 'device_exempt_reason',
                                key: 'reason',
                                render: (reason) => reason || 'No smartphone'
                            },
                            {
                                title: 'Set By',
                                key: 'setBy',
                                render: (_, record) => (
                                    record.device_exempt_by ? (
                                        <Text>
                                            {record.device_exempt_by.first_name} {record.device_exempt_by.last_name}
                                        </Text>
                                    ) : (
                                        <Text type="secondary">—</Text>
                                    )
                                )
                            },
                            {
                                title: 'Date',
                                dataIndex: 'device_exempt_at',
                                key: 'date',
                                render: (date) => date ? dayjs(date).format('MMM D, YYYY') : '—'
                            }
                        ]}
                    />
                )}
            </Card>

            {/* Modals */}
            <ApproveAccommodationModal
                open={approveModalVisible}
                onCancel={handleModalClose}
                request={selectedRequest}
            />

            <DenyAccommodationModal
                open={denyModalVisible}
                onCancel={handleModalClose}
                request={selectedRequest}
            />

            <AccommodationDetailModal
                open={detailModalVisible}
                onCancel={() => {
                    setDetailModalVisible(false);
                    setSelectedRequest(null);
                }}
                request={selectedRequest}
                onApprove={() => {
                    setDetailModalVisible(false);
                    handleApprove(selectedRequest);
                }}
                onDeny={() => {
                    setDetailModalVisible(false);
                    handleDeny(selectedRequest);
                }}
                onRevoke={() => handleRevoke(selectedRequest)}
            />
        </div>
    );
};

export default AccommodationsPage;
