/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TeacherPoliciesPage.jsx
 * @description Teacher policy management page for creating, editing, and
 *              assigning class-specific device restriction policies
 * @module portal/pages/teacher/TeacherPoliciesPage
 */

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import {
    Card,
    Typography,
    Table,
    Tag,
    Space,
    Button,
    Empty,
    Spin,
    Popconfirm,
    Form,
    Tooltip,
    Grid,
    Alert,
    Result
} from 'antd';

const { useBreakpoint } = Grid;
import {
    PlusOutlined,
    EditOutlined,
    DeleteOutlined,
    LockOutlined,
    UnlockOutlined,
    BookOutlined,
    LinkOutlined,
    CloseOutlined
} from '@ant-design/icons';
import api from '../../services/api';
import { useOutletContext } from 'react-router-dom';
import TeacherPolicyEditor from '../../components/teacher/TeacherPolicyEditor';
import AssignPolicyModal from '../../components/teacher/AssignPolicyModal';

const { Title, Text } = Typography;

/**
 * Teacher policy management page
 *
 * Features:
 * - Create/edit policies with whitelist or blacklist mode
 * - Assign policies to multiple classes
 * - Responsive layout (table on desktop, cards on mobile)
 * - Policy CRUD with confirmation dialogs
 * - Dismissible info box explaining how class policies work
 *
 * @component
 * @returns {React.ReactElement} Teacher policies page
 *
 * @example
 * // Route: /teacher/policies
 * <TeacherPoliciesPage />
 */
const TeacherPoliciesPage = () => {
    useDocumentTitle('My Policies');
    const { messageApi, teacherPermissions } = useOutletContext();
    const queryClient = useQueryClient();
    const screens = useBreakpoint();
    const isMobile = !screens.md; // true for screens smaller than 768px
    const [form] = Form.useForm();
    const [editorVisible, setEditorVisible] = useState(false);
    const [editingPolicy, setEditingPolicy] = useState(null);
    const [assignModalVisible, setAssignModalVisible] = useState(false);
    const [assigningPolicy, setAssigningPolicy] = useState(null);
    const [selectedClasses, setSelectedClasses] = useState([]);
    const [showInfoBox, setShowInfoBox] = useState(() => {
        return localStorage.getItem('teacher-policies-info-dismissed') !== 'true';
    });

    const handleDismissInfo = () => {
        setShowInfoBox(false);
        localStorage.setItem('teacher-policies-info-dismissed', 'true');
    };

    // Fetch teacher policies
    const { data: policiesData, isLoading } = useQuery({
        queryKey: ['teacher-policies'],
        queryFn: async () => {
            const response = await api.get('/teacher/policies');
            return response.data;
        },
    });
    // Handle both old format (array) and new format ({ teacherPolicies, recommendedPolicies })
    const policies = Array.isArray(policiesData) ? policiesData : (policiesData?.teacherPolicies || []);

    // Create policy mutation
    const createPolicyMutation = useMutation({
        mutationFn: (policyData) => api.post('/teacher/policies', policyData),
        onSuccess: () => {
            messageApi.success('Policy created successfully');
            setEditorVisible(false);
            setEditingPolicy(null);
            queryClient.invalidateQueries(['teacher-policies']);
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to create policy');
        },
    });

    // Update policy mutation
    const updatePolicyMutation = useMutation({
        mutationFn: ({ id, policyData }) => api.put(`/teacher/policies/${id}`, policyData),
        onSuccess: () => {
            messageApi.success('Policy updated successfully');
            setEditorVisible(false);
            setEditingPolicy(null);
            queryClient.invalidateQueries(['teacher-policies']);
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to update policy');
        },
    });

    // Delete policy mutation
    const deletePolicyMutation = useMutation({
        mutationFn: (id) => api.delete(`/teacher/policies/${id}`),
        onSuccess: () => {
            messageApi.success('Policy deleted successfully');
            queryClient.invalidateQueries(['teacher-policies']);
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to delete policy');
        },
    });

    // Bulk assign policy mutation
    const bulkAssignMutation = useMutation({
        mutationFn: ({ policyId, classIds }) => api.post(`/teacher/policies/${policyId}/bulk-assign`, { class_ids: classIds }),
        onSuccess: () => {
            messageApi.success('Class assignments updated successfully');
            setAssignModalVisible(false);
            setAssigningPolicy(null);
            setSelectedClasses([]);
            queryClient.invalidateQueries(['teacher-policies']);
            queryClient.invalidateQueries(['teacher-class-roster']);
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to update assignments');
        },
    });

    const handleCreatePolicy = () => {
        setEditingPolicy(null);
        setEditorVisible(true);
    };

    const handleEditPolicy = (policy) => {
        setEditingPolicy(policy);
        setEditorVisible(true);
    };

    const handleDeletePolicy = (policyId) => {
        deletePolicyMutation.mutate(policyId);
    };

    const handleSavePolicy = (policyData) => {
        if (editingPolicy) {
            updatePolicyMutation.mutate({ id: editingPolicy._id, policyData });
        } else {
            createPolicyMutation.mutate(policyData);
        }
    };

    const handleOpenAssignModal = (policy) => {
        setAssigningPolicy(policy);
        setAssignModalVisible(true);
    };

    const handleBulkAssign = (classIds) => {
        bulkAssignMutation.mutate({ policyId: assigningPolicy._id, classIds });
    };

    const columns = [
        {
            title: 'Policy Name',
            dataIndex: 'name',
            key: 'name',
            render: (name, record) => (
                <Space direction="vertical" size={0}>
                    <Text strong>{name}</Text>
                    {record.description && (
                        <Text type="secondary" style={{ fontSize: '12px' }}>
                            {record.description}
                        </Text>
                    )}
                </Space>
            ),
        },
        {
            title: 'Rules',
            key: 'rules',
            width: 200,
            render: (_, record) => {
                const allowApps = record.rules?.allow?.appKeys?.length || 0;
                const allowCats = record.rules?.allow?.categoryKeys?.length || 0;
                const blockApps = record.rules?.block?.appKeys?.length || 0;
                const blockCats = record.rules?.block?.categoryKeys?.length || 0;

                if (record.mode === 'allow_specific') {
                    return (
                        <Space size={4} wrap>
                            {allowApps > 0 && <Tag color="green">{allowApps} apps</Tag>}
                            {allowCats > 0 && <Tag color="green">{allowCats} categories</Tag>}
                            {allowApps === 0 && allowCats === 0 && (
                                <Text type="secondary" style={{ fontSize: '12px' }}>None allowed</Text>
                            )}
                        </Space>
                    );
                } else {
                    return (
                        <Space size={4} wrap>
                            {blockApps > 0 && <Tag color="red">{blockApps} apps</Tag>}
                            {blockCats > 0 && <Tag color="red">{blockCats} categories</Tag>}
                            {blockApps === 0 && blockCats === 0 && (
                                <Text type="secondary" style={{ fontSize: '12px' }}>Nothing blocked</Text>
                            )}
                        </Space>
                    );
                }
            },
        },
        {
            title: 'Assigned Classes',
            key: 'assignedClasses',
            width: 200,
            render: (_, record) => {
                const count = record.assigned_classes?.length || 0;
                return (
                    <Space>
                        <BookOutlined style={{ color: count > 0 ? '#1890ff' : '#d9d9d9' }} />
                        <Text>{count} {count === 1 ? 'class' : 'classes'}</Text>
                        <Tooltip title="Assign Classes">
                            <Button
                                type="text"
                                icon={<LinkOutlined />}
                                onClick={() => handleOpenAssignModal(record)}
                                style={{ color: '#1890ff' }}
                                size="small"
                            />
                        </Tooltip>
                    </Space>
                );
            },
        },
        {
            title: 'Status',
            dataIndex: 'active',
            key: 'active',
            width: 100,
            render: (active) => (
                <Tag color={active ? 'success' : 'default'}>
                    {active ? 'Active' : 'Inactive'}
                </Tag>
            ),
        },
        {
            title: 'Actions',
            key: 'actions',
            width: 150,
            render: (_, record) => (
                <Space size="small">
                    <Tooltip title="Edit Policy">
                        <Button
                            type="text"
                            icon={<EditOutlined />}
                            onClick={() => handleEditPolicy(record)}
                        />
                    </Tooltip>
                    <Tooltip title="Delete Policy">
                        <Popconfirm
                            title="Delete Policy"
                            description={
                                record.assigned_classes?.length > 0
                                    ? `This policy is assigned to ${record.assigned_classes.length} class(es). Deleting it will revert those classes to the school default policy.`
                                    : "Are you sure you want to delete this policy?"
                            }
                            onConfirm={() => handleDeletePolicy(record._id)}
                            okText="Delete"
                            cancelText="Cancel"
                            okButtonProps={{ danger: true }}
                        >
                            <Button
                                type="text"
                                danger
                                icon={<DeleteOutlined />}
                            />
                        </Popconfirm>
                    </Tooltip>
                </Space>
            ),
        },
    ];

    if (isLoading) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '400px' }}>
                <Spin size="large" />
            </div>
        );
    }

    // Guard: custom policies disabled by admin
    if (teacherPermissions?.teacher_allow_custom_policies === false) {
        return (
            <Result
                status="403"
                title="Custom Policies Disabled"
                subTitle="Your school administrator has disabled custom policy creation for teachers. You can still use admin-defined recommended policies when assigning policies to your classes."
            />
        );
    }

    return (
        <div>
            {/* Header */}
            <div style={{ marginBottom: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
                <div>
                    <Title level={2} style={{
                        margin: 0,
                        marginBottom: 8,
                        background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                        backgroundClip: 'text'
                    }}>
                        My Class Policies
                    </Title>
                    <Text type="secondary">Create and manage policies for your classes</Text>
                </div>
                <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={handleCreatePolicy}
                    size="large"
                    style={{
                        background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                        border: 'none'
                    }}
                >
                    Create Policy
                </Button>
            </div>

            {/* Info Alert */}
            {showInfoBox && (
                <Card
                    style={{ marginBottom: 24, background: '#f0f9ff', border: '1px solid #91caff' }}
                    bodyStyle={{ padding: '16px' }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                        <Space direction="vertical" size={4}>
                            <Text strong style={{ color: '#0958d9' }}>About Class Policies</Text>
                            <Text style={{ fontSize: '14px' }}>
                                Class policies only apply during your scheduled periods. When a policy is not assigned to a class,
                                the school's default policy automatically applies. You can reuse the same policy across multiple classes.
                            </Text>
                        </Space>
                        <Button
                            type="text"
                            icon={<CloseOutlined />}
                            onClick={handleDismissInfo}
                            style={{ color: '#0958d9', flexShrink: 0 }}
                            size="small"
                        />
                    </div>
                </Card>
            )}

            {/* Policies Table/Cards */}
            {policies.length === 0 ? (
                <Card>
                    <Empty
                        description="No policies created yet"
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                    >
                        <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={handleCreatePolicy}
                            style={{
                                background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                                border: 'none'
                            }}
                        >
                            Create Your First Policy
                        </Button>
                    </Empty>
                </Card>
            ) : isMobile ? (
                /* Mobile Card Layout */
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {policies.map(policy => {
                        const allowApps = policy.rules?.allow?.appKeys?.length || 0;
                        const allowCats = policy.rules?.allow?.categoryKeys?.length || 0;
                        const blockApps = policy.rules?.block?.appKeys?.length || 0;
                        const blockCats = policy.rules?.block?.categoryKeys?.length || 0;
                        const classCount = policy.assigned_classes?.length || 0;

                        return (
                            <Card key={policy._id} size="small">
                                {/* Header: Name + Mode */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                                    <div style={{ flex: 1 }}>
                                        <Text strong style={{ fontSize: 16 }}>{policy.name}</Text>
                                        {policy.description && (
                                            <div>
                                                <Text type="secondary" style={{ fontSize: 12 }}>{policy.description}</Text>
                                            </div>
                                        )}
                                    </div>
                                    <Tag color={policy.active ? 'success' : 'default'} style={{ marginLeft: 8 }}>
                                        {policy.active ? 'Active' : 'Inactive'}
                                    </Tag>
                                </div>

                                {/* Mode + Rules */}
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                                    {policy.mode === 'allow_specific' ? (
                                        <Tag icon={<UnlockOutlined />} color="success">Whitelist</Tag>
                                    ) : (
                                        <Tag icon={<LockOutlined />} color="error">Blacklist</Tag>
                                    )}
                                    {policy.mode === 'allow_specific' ? (
                                        <>
                                            {allowApps > 0 && <Tag color="green">{allowApps} apps</Tag>}
                                            {allowCats > 0 && <Tag color="green">{allowCats} categories</Tag>}
                                        </>
                                    ) : (
                                        <>
                                            {blockApps > 0 && <Tag color="red">{blockApps} apps</Tag>}
                                            {blockCats > 0 && <Tag color="red">{blockCats} categories</Tag>}
                                        </>
                                    )}
                                </div>

                                {/* Classes + Actions */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, borderTop: '1px solid #f0f0f0' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                        <BookOutlined style={{ color: classCount > 0 ? '#1890ff' : '#d9d9d9' }} />
                                        <Text type="secondary">{classCount} {classCount === 1 ? 'class' : 'classes'}</Text>
                                    </div>
                                    <Space size="small">
                                        <Button
                                            type="text"
                                            icon={<LinkOutlined />}
                                            onClick={() => handleOpenAssignModal(policy)}
                                            style={{ color: '#1890ff' }}
                                            size="small"
                                        />
                                        <Button
                                            type="text"
                                            icon={<EditOutlined />}
                                            onClick={() => handleEditPolicy(policy)}
                                            size="small"
                                        />
                                        <Popconfirm
                                            title="Delete Policy"
                                            description={
                                                classCount > 0
                                                    ? `This policy is assigned to ${classCount} class(es). Deleting it will revert those classes to the school default policy.`
                                                    : "Are you sure you want to delete this policy?"
                                            }
                                            onConfirm={() => handleDeletePolicy(policy._id)}
                                            okText="Delete"
                                            cancelText="Cancel"
                                            okButtonProps={{ danger: true }}
                                        >
                                            <Button
                                                type="text"
                                                danger
                                                icon={<DeleteOutlined />}
                                                size="small"
                                            />
                                        </Popconfirm>
                                    </Space>
                                </div>
                            </Card>
                        );
                    })}
                    <Text type="secondary" style={{ textAlign: 'center', padding: 8 }}>
                        {policies.length} {policies.length === 1 ? 'policy' : 'policies'}
                    </Text>
                </div>
            ) : (
                /* Desktop Table Layout */
                <Card>
                    <Table
                        columns={columns}
                        dataSource={policies}
                        rowKey="_id"
                        pagination={{
                            pageSize: 10,
                            showSizeChanger: false,
                            showTotal: (total) => `Total ${total} ${total === 1 ? 'policy' : 'policies'}`,
                        }}
                    />
                </Card>
            )}

            {/* Policy Editor Modal */}
            <TeacherPolicyEditor
                open={editorVisible}
                onCancel={() => {
                    setEditorVisible(false);
                    setEditingPolicy(null);
                }}
                onOk={handleSavePolicy}
                editingPolicy={editingPolicy}
                loading={createPolicyMutation.isPending || updatePolicyMutation.isPending}
                form={form}
            />

            {/* Assign Policy Modal */}
            <AssignPolicyModal
                open={assignModalVisible}
                onCancel={() => {
                    setAssignModalVisible(false);
                    setAssigningPolicy(null);
                    setSelectedClasses([]);
                }}
                onOk={handleBulkAssign}
                policy={assigningPolicy}
                loading={bulkAssignMutation.isPending}
                selectedClasses={selectedClasses}
                setSelectedClasses={setSelectedClasses}
            />
        </div>
    );
};

export default TeacherPoliciesPage;
