/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AdminsPage.jsx
 * @description Super admin page for managing school administrators,
 *              including invite flow, password resets, and status management
 * @module portal/pages/super-admin/AdminsPage
 */

import React, { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Table, Typography, Button, Modal, Form, Input, Spin, Select, Tag, Space, Popconfirm, Alert } from 'antd';
import { CheckCircleOutlined } from '@ant-design/icons';
import api from '../../services/api';
import { useOutletContext } from 'react-router-dom';

const { Title } = Typography;
const { Option } = Select;

/**
 * School Admin management page for super admins
 *
 * Features:
 * - List admins with school filtering and search
 * - Create & invite new school admins (email invitation sent)
 * - Edit admin details and account status
 * - Send password reset links
 * - Delete admin accounts
 *
 * Invite Flow:
 * 1. Super admin creates admin with email
 * 2. Admin receives invitation email to set password
 * 3. After password setup, admin connects school via EdLink
 * 4. School is auto-created from EdLink data
 *
 * @component
 * @returns {React.ReactElement} Admins management page
 */
const AdminsPage = () => {
    useDocumentTitle('Administrators');
    const [modalState, setModalState] = useState({ visible: false, mode: 'create', record: null });
    const [districtFilter, setDistrictFilter] = useState(null);
    const [resettingAdminId, setResettingAdminId] = useState(null);
    const [sentResetIds, setSentResetIds] = useState(new Set());
    const [form] = Form.useForm();
    const queryClient = useQueryClient();
    const messageApi = useOutletContext();

    const { data: admins = [], isLoading: isLoadingAdmins } = useQuery({ queryKey: ['superAdminAdmins'], queryFn: () => api.get('/super-admin/admins').then(res => res.data) });
    const { data: districts = [], isLoading: isLoadingDistricts } = useQuery({ queryKey: ['superAdminDistricts'], queryFn: () => api.get('/super-admin/districts').then(res => res.data) });

    const mutationOptions = {
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['superAdminAdmins'] });
            setModalState({ visible: false, mode: 'create', record: null });
        },
        onError: (error) => {
            if (error.response && error.response.status === 409) {
                messageApi.error(error.response.data.message);
            } else {
                messageApi.error(error.response?.data?.message || 'Operation failed.');
            }
        },
    };

    const createMutation = useMutation({ mutationFn: (data) => api.post('/super-admin/admins', data), ...mutationOptions, onSuccess: () => { mutationOptions.onSuccess(); messageApi.success('Admin created! They will be sent an invitation to set their password.'); } });
    const updateMutation = useMutation({ mutationFn: (data) => api.put(`/super-admin/admins/${data.id}`, data), ...mutationOptions, onSuccess: () => { mutationOptions.onSuccess(); messageApi.success('Admin updated!'); } });
    const deleteMutation = useMutation({ mutationFn: (id) => api.delete(`/super-admin/admins/${id}`), ...mutationOptions, onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['superAdminAdmins'] }); messageApi.success('Admin deleted!'); } });
    const sendResetMutation = useMutation({
        mutationFn: (adminId) => api.post(`/super-admin/admins/${adminId}/send-reset`),
        onSuccess: (data, adminId) => {
            messageApi.success(data.data.message);
            setSentResetIds(prev => new Set(prev).add(adminId));
        },
        onError: (error) => messageApi.error(error.response?.data?.message || 'Failed to send reset link.'),
        onSettled: () => {
            setResettingAdminId(null);
        }
    });
    const handleSendReset = (adminId) => {
        setResettingAdminId(adminId);
        sendResetMutation.mutate(adminId);
    };

    const filteredAdmins = useMemo(() => {
        return admins
            .filter(a => !districtFilter || a.school_id?.district_id?._id === districtFilter);
    }, [admins, districtFilter]);

    useEffect(() => {
        if (modalState.mode === 'edit' && modalState.record) {
            form.setFieldsValue({
                firstName: modalState.record.first_name,
                lastName: modalState.record.last_name,
                email: modalState.record.email_address,
                account_status: modalState.record.account_status,
            });
        } else {
            form.resetFields();
        }
    }, [modalState, form]);

    const showModal = (mode = 'create', record = null) => setModalState({ visible: true, mode, record });

    const handleOk = () => {
        form.validateFields().then(values => {
            if (modalState.mode === 'create') {
                createMutation.mutate(values);
            } else {
                updateMutation.mutate({ id: modalState.record._id, ...values });
            }
        }).catch(info => console.log('Validate Failed:', info));
    };

    const columns = [
        { title: 'Name', key: 'name', sorter: (a, b) => a.last_name.localeCompare(b.last_name), render: (_, record) => `${record.first_name} ${record.last_name}` },
        {
            title: 'Status',
            dataIndex: 'invite_status',
            sorter: (a, b) => (a.invite_status || '').localeCompare(b.invite_status || ''),
            render: (status) => {
                const config = {
                    accepted: { color: 'success', label: 'ACTIVE' },
                    sent: { color: 'processing', label: 'INVITE SENT' },
                    expired: { color: 'error', label: 'INVITE EXPIRED' },
                    suspended: { color: 'warning', label: 'SUSPENDED' },
                };
                const { color, label } = config[status] || { color: 'default', label: 'UNKNOWN' };
                return <Tag color={color}>{label}</Tag>;
            }
        },
    ];

    if (isLoadingAdmins || isLoadingDistricts) return <Spin />;

    return (
        <div>
            <Title level={2} style={{ marginBottom: 8 }}>School Admins</Title>
            <Button type="primary" block onClick={() => showModal('create')} style={{ marginBottom: 16 }}>Create & Invite Admin</Button>
            <Select
                placeholder="Filter by district"
                style={{ width: '100%', marginBottom: 16 }}
                allowClear
                showSearch
                filterOption={(input, option) => option.children.toLowerCase().includes(input.toLowerCase())}
                onChange={value => setDistrictFilter(value)}
            >
                {districts.map(d => <Option key={d._id} value={d._id}>{d.district_name}</Option>)}
            </Select>
            <Table
                dataSource={filteredAdmins}
                columns={columns}
                rowKey="_id"
                expandable={{
                    expandedRowRender: (record) => (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                            <div>
                                <div style={{ fontSize: 12, color: '#999' }}>Email</div>
                                <div>{record.email_address}</div>
                            </div>
                            <div>
                                <div style={{ fontSize: 12, color: '#999' }}>School</div>
                                <div>{record.school_id?.school_name || (record.account_status === 'pending_verification' ? 'Pending Connection' : 'No School')}</div>
                            </div>
                            <div>
                                <div style={{ fontSize: 12, color: '#999' }}>District</div>
                                <div>{record.school_id?.district_id?.district_name || '—'}</div>
                            </div>
                            <Space style={{ marginTop: 4 }} wrap>
                                <Button type="link" style={{ padding: 0 }} onClick={() => showModal('edit', record)}>Edit</Button>
                                {sentResetIds.has(record._id) ? (
                                    <Button type="link" style={{ padding: 0 }} icon={<CheckCircleOutlined />} disabled>Sent</Button>
                                ) : record.invite_status === 'expired' || record.invite_status === 'sent' ? (
                                    <Popconfirm
                                        title={`Resend invite to ${record.email_address}?`}
                                        onConfirm={() => handleSendReset(record._id)}
                                        okText="Yes, Send"
                                        cancelText="No"
                                    >
                                        <Button type="link" style={{ padding: 0 }} loading={resettingAdminId === record._id}>Resend Invite</Button>
                                    </Popconfirm>
                                ) : (
                                    <Popconfirm
                                        title={`Send a password reset link to ${record.email_address}?`}
                                        onConfirm={() => handleSendReset(record._id)}
                                        okText="Yes, Send"
                                        cancelText="No"
                                    >
                                        <Button type="link" style={{ padding: 0 }} loading={resettingAdminId === record._id}>Reset Password</Button>
                                    </Popconfirm>
                                )}
                                <Popconfirm
                                    title={`Delete admin "${record.first_name} ${record.last_name}"?`}
                                    description="This action cannot be undone."
                                    onConfirm={() => deleteMutation.mutate(record._id)}
                                    okText="Yes, Delete"
                                    cancelText="No"
                                    okButtonProps={{ danger: true }}
                                >
                                    <Button type="link" style={{ padding: 0 }} danger>Delete</Button>
                                </Popconfirm>
                            </Space>
                        </div>
                    ),
                }}
            />
            <Modal
                title={modalState.mode === 'create' ? 'Create & Invite New School Admin' : 'Edit School Admin'}
                open={modalState.visible}
                onOk={handleOk}
                onCancel={() => setModalState({ visible: false, mode: 'create', record: null })}
                confirmLoading={createMutation.isPending || updateMutation.isPending}
                destroyOnHidden
            >
                <Form form={form} layout="vertical">
                    <Form.Item name="firstName" label="First Name" rules={[{ required: true }]}>
                        <Input />
                    </Form.Item>
                    <Form.Item name="lastName" label="Last Name" rules={[{ required: true }]}>
                        <Input />
                    </Form.Item>
                    <Form.Item name="email" label="Email Address" rules={[{ required: true, type: 'email' }]}>
                        <Input />
                    </Form.Item>
                    {modalState.mode === 'create' && (
                        <Alert
                            message="Invite Process"
                            description={
                                <div>
                                    <p>1. The admin will receive an email invitation to set their password</p>
                                    <p>2. After setting their password, they'll connect their school via EdLink</p>
                                    <p>3. Their school will be created automatically from EdLink data</p>
                                </div>
                            }
                            type="info"
                            showIcon
                            style={{ marginBottom: 0 }}
                        />
                    )}
                    {modalState.mode === 'edit' && (
                        <Form.Item name="account_status" label="Account Status" rules={[{ required: true }]}>
                            <Select>
                                <Option value="active">Active</Option>
                                <Option value="suspended">Suspended</Option>
                                <Option value="pending_verification">Pending Verification</Option>
                            </Select>
                        </Form.Item>
                    )}
                </Form>
            </Modal>
        </div>
    );
};

export default AdminsPage;