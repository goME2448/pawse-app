/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file UsersPage.jsx
 * @description User management page for viewing and editing staff and students,
 *              with EdLink sync status indicators and dynamic identifier columns
 * @module portal/pages/admin/UsersPage
 */

import React, { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Table, Typography, Alert, Spin, Tag, Button, Modal, Form, message, Tabs, Popconfirm, Space, Input, Card, Row, Col, Statistic } from 'antd';
import { CheckCircleOutlined, UserOutlined, TeamOutlined, CloudSyncOutlined } from '@ant-design/icons';
import api from '../../services/api';
import UserForm from '../../components/admin/UserForm';
import StudentForm from '../../components/admin/StudentForm';
import { useOutletContext } from 'react-router-dom';
import styles from './UsersPage.module.css';

const { Title, Paragraph } = Typography;
const { Search } = Input;

/**
 * Fetches all users (staff and students) for the school
 * @async
 * @returns {Promise<Array>} Array of user objects
 */
const fetchUsers = async () => (await api.get('/admin/users?limit=10000')).data.data;
const updateStaff = async ({ id, ...userData }) => (await api.put(`/admin/users/${id}`, userData)).data;
const updateStudent = async ({ id, ...userData }) => (await api.put(`/admin/users/student/${id}`, userData)).data;
const deleteUser = async (id) => (await api.delete(`/admin/users/${id}`)).data;

/**
 * User management page with staff and student tabs
 *
 * Features:
 * - Separate tabs for staff (admins/teachers) and students
 * - Search filtering by name, email, or student identifiers
 * - Dynamic columns for EdLink student identifiers (e.g., state_id, sis_id)
 * - User statistics cards showing totals and EdLink sync status
 * - Edit/delete functionality with confirmation dialogs
 * - Password reset email sending for staff members
 *
 * @component
 * @returns {React.ReactElement} User management page
 *
 * @example
 * // Route: /users
 * <UsersPage />
 */
const UsersPage = () => {
    useDocumentTitle('Users');
    const [activeTab, setActiveTab] = useState('staff');
    const [modalState, setModalState] = useState({ visible: false, mode: null, record: null });
    const [staffSearch, setStaffSearch] = useState('');
    const [studentSearch, setStudentSearch] = useState('');
    const [resettingUserId, setResettingUserId] = useState(null);
    const [sentResetIds, setSentResetIds] = useState(new Set());
    const [form] = Form.useForm();
    const queryClient = useQueryClient();
    const messageApi = useOutletContext();

    const { data: users = [], isLoading, isError, error } = useQuery({ queryKey: ['users'], queryFn: fetchUsers });

    const filteredData = useMemo(() => {
        const lowerStaffSearch = staffSearch.toLowerCase();
        const lowerStudentSearch = studentSearch.toLowerCase();

        const staff = users.filter(u =>
            (u.user_type === 'admin' || u.user_type === 'teacher') &&
            (u.first_name.toLowerCase().includes(lowerStaffSearch) || u.last_name.toLowerCase().includes(lowerStaffSearch) || u.email_address?.toLowerCase().includes(lowerStaffSearch))
        );
        const students = users.filter(u =>
            u.user_type === 'student' &&
            (u.first_name.toLowerCase().includes(lowerStudentSearch) || u.last_name.toLowerCase().includes(lowerStudentSearch))
        );
        return { staff, students };
    }, [users, staffSearch, studentSearch]);

    const stats = useMemo(() => {
        const totalStaff = users.filter(u => u.user_type === 'admin' || u.user_type === 'teacher').length;
        const totalStudents = users.filter(u => u.user_type === 'student').length;
        const edlinkSyncedStaff = users.filter(u => (u.user_type === 'admin' || u.user_type === 'teacher') && u.edlink_person_id).length;
        const edlinkSyncedStudents = users.filter(u => u.user_type === 'student' && u.edlink_person_id).length;

        return {
            totalStaff,
            totalStudents,
            edlinkSyncedStaff,
            edlinkSyncedStudents,
            totalUsers: totalStaff + totalStudents
        };
    }, [users]);

    const mutationOptions = {
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['users'] });
            handleCancel();
        },
        onError: (err) => messageApi.error(err.response?.data?.message || 'Operation failed.'),
    };

    const updateStaffMutation = useMutation({ ...mutationOptions, mutationFn: updateStaff, onSuccess: () => { mutationOptions.onSuccess(); messageApi.success('Staff updated!'); } });
    const updateStudentMutation = useMutation({ ...mutationOptions, mutationFn: updateStudent, onSuccess: () => { mutationOptions.onSuccess(); messageApi.success('Student updated!'); } });
    const deleteUserMutation = useMutation({ ...mutationOptions, mutationFn: deleteUser, onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['users'] }); messageApi.success('User deleted!'); } });

    const sendResetMutation = useMutation({
        mutationFn: (userId) => api.post(`/admin/users/${userId}/send-reset`),
        onSuccess: (data, userId) => {
            messageApi.success(data.data.message);
            setSentResetIds(prev => new Set(prev).add(userId));
        },
        onError: (error) => messageApi.error(error.response?.data?.message || 'Failed to send reset link.'),
        onSettled: () => setResettingUserId(null),
    });

    const handleSendReset = (userId) => {
        setResettingUserId(userId);
        sendResetMutation.mutate(userId);
    };


    useEffect(() => {
        if (modalState.record) {
            if (modalState.mode === 'editStudent') {
                form.setFieldsValue({
                    firstName: modalState.record.first_name,
                    lastName: modalState.record.last_name,
                    gradeLevel: modalState.record.student_details?.grade_level,
                    account_status: modalState.record.account_status,
                });
            } else if (modalState.mode === 'editStaff') {
                form.setFieldsValue({
                    firstName: modalState.record.first_name,
                    lastName: modalState.record.last_name,
                    email: modalState.record.email_address,
                    userType: modalState.record.user_type,
                    account_status: modalState.record.account_status,
                });
            }
        } else {
            form.resetFields();
        }
    }, [modalState, form]);

    const handleModalOk = () => {
        form.validateFields().then(values => {
            switch (modalState.mode) {
                case 'editStaff':
                    updateStaffMutation.mutate({ id: modalState.record._id, ...values });
                    break;
                case 'editStudent':
                    updateStudentMutation.mutate({ id: modalState.record._id, ...values });
                    break;
                default:
                    break;
            }
        }).catch(info => console.log('Validate Failed:', info));
    };

    const handleCancel = () => setModalState({ visible: false, mode: null, record: null });

    const handleEditClick = (record) => {
        const mode = record.user_type === 'student' ? 'editStudent' : 'editStaff';
        setModalState({ visible: true, mode: mode, record: record });
    };

    const staffColumns = [
        { title: 'Name', key: 'name', sorter: (a, b) => a.last_name.localeCompare(b.last_name), render: (_, r) => `${r.first_name} ${r.last_name}` },
        { title: 'Role', dataIndex: 'user_type', sorter: (a, b) => a.user_type.localeCompare(b.user_type), render: (role) => (<Tag color={role === 'admin' ? 'volcano' : 'green'}>{role?.toUpperCase()}</Tag>) },
        { title: 'Email', dataIndex: 'email_address', responsive: ['md'] },
        { title: 'Status', dataIndex: 'account_status', sorter: (a, b) => a.account_status.localeCompare(b.account_status), render: (status) => (<Tag color={status === 'active' ? 'success' : 'error'}>{status?.toUpperCase() || 'N/A'}</Tag>), responsive: ['md'] },
    ];

    const staffExpandedRow = (record) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div><span style={{ color: '#999', fontSize: 12 }}>Email: </span>{record.email_address}</div>
            <div><span style={{ color: '#999', fontSize: 12 }}>Status: </span><Tag color={record.account_status === 'active' ? 'success' : 'error'}>{record.account_status?.toUpperCase()}</Tag></div>
            <Space wrap>
                <Button type="link" style={{ padding: 0 }} onClick={() => handleEditClick(record)}>Edit</Button>
                {sentResetIds.has(record._id) ? (
                    <Button type="link" icon={<CheckCircleOutlined />} disabled>Sent</Button>
                ) : (
                    <Popconfirm title={`Send password reset to ${record.first_name}?`} onConfirm={() => handleSendReset(record._id)}>
                        <Button type="link" style={{ padding: 0 }} loading={resettingUserId === record._id}>Reset Pass</Button>
                    </Popconfirm>
                )}
                <Popconfirm title={`Delete ${record.first_name}?`} onConfirm={() => deleteUserMutation.mutate(record._id)}>
                    <Button type="link" danger style={{ padding: 0 }}>Delete</Button>
                </Popconfirm>
            </Space>
        </div>
    );

    const studentColumns = [
        { title: 'Name', key: 'name', sorter: (a, b) => a.last_name.localeCompare(b.last_name), render: (_, r) => `${r.first_name} ${r.last_name}` },
        { title: 'Grade', dataIndex: ['student_details', 'grade_level'], sorter: (a, b) => (parseInt(a.student_details?.grade_level, 10) || 0) - (parseInt(b.student_details?.grade_level, 10) || 0) },
        {
            title: 'Device',
            dataIndex: 'account_status',
            key: 'device_status',
            responsive: ['md'],
            render: (status, record) => {
                if (status === 'active' || record.student_details?.onboarding_code_used) {
                    return <Tag color="success">Registered</Tag>;
                }
                return <Tag color="default">Not Registered</Tag>;
            }
        },
        { title: 'Status', dataIndex: 'account_status', sorter: (a, b) => (a.account_status || '').localeCompare(b.account_status || ''), render: (status) => (<Tag color={status === 'active' ? 'success' : 'warning'}>{status?.toUpperCase().replace('_', ' ') || 'N/A'}</Tag>), responsive: ['md'] },
    ];

    const studentExpandedRow = (record) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div><span style={{ color: '#999', fontSize: 12 }}>Device: </span>{record.account_status === 'active' || record.student_details?.onboarding_code_used ? <Tag color="success">Registered</Tag> : <Tag color="default">Not Registered</Tag>}</div>
            <div><span style={{ color: '#999', fontSize: 12 }}>Status: </span><Tag color={record.account_status === 'active' ? 'success' : 'warning'}>{record.account_status?.toUpperCase().replace('_', ' ')}</Tag></div>
            <Space wrap>
                <Button type="link" style={{ padding: 0 }} onClick={() => handleEditClick(record)}>Edit</Button>
                <Popconfirm title={`Delete ${record.first_name}?`} onConfirm={() => deleteUserMutation.mutate(record._id)} okText="Yes" cancelText="No" okButtonProps={{ danger: true }}>
                    <Button type="link" danger style={{ padding: 0 }}>Delete</Button>
                </Popconfirm>
            </Space>
        </div>
    );

    const tabItems = [
        { key: 'staff', label: 'Staff', children: (
            <>
                <Search placeholder="Search Staff" onChange={(e) => setStaffSearch(e.target.value)} style={{ marginBottom: 16 }} />
                <Table
                    dataSource={filteredData.staff}
                    columns={staffColumns}
                    rowKey="_id"
                    loading={isLoading}
                    expandable={{
                        expandedRowRender: staffExpandedRow,
                        expandRowByClick: true,
                    }}
                />
            </>
        )},
        { key: 'students', label: 'Students', children: (
            <>
                <Search placeholder="Search Students" onChange={(e) => setStudentSearch(e.target.value)} style={{ marginBottom: 16 }} />
                <Table
                    dataSource={filteredData.students}
                    columns={studentColumns}
                    rowKey="_id"
                    loading={isLoading}
                    expandable={{
                        expandedRowRender: studentExpandedRow,
                        expandRowByClick: true,
                    }}
                />
            </>
        )},
    ];

    const getModalContent = () => {
        switch (modalState.mode) {
            case 'editStaff':
                return <UserForm form={form} isEditing={true} />;
            case 'editStudent':
                return <StudentForm form={form} />;
            default:
                return null;
        }
    };

    const getModalTitle = () => {
        switch (modalState.mode) {
            case 'editStaff': return 'Edit Staff';
            case 'editStudent': return 'Edit Student';
            default: return '';
        }
    };

    if (isError) return <Alert message="Error fetching users" description={error.message} type="error" showIcon />;

    return (
        <div>
            <div style={{ marginBottom: 24 }}>
                <Title level={2} style={{ margin: 0 }}>User Management</Title>
                <Paragraph style={{ marginTop: 8 }}>
                    Users are automatically synced from your Student Information System via EdLink.
                </Paragraph>
            </div>

            <Row gutter={[16, 16]} style={{ marginBottom: 24 }} className={styles.statsRow}>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="Total Users"
                            value={stats.totalUsers}
                            prefix={<TeamOutlined />}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="Staff Members"
                            value={stats.totalStaff}
                            prefix={<UserOutlined />}
                            valueStyle={{ color: '#3b82f6' }}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="Students"
                            value={stats.totalStudents}
                            prefix={<TeamOutlined />}
                            valueStyle={{ color: '#10b981' }}
                        />
                    </Card>
                </Col>
                <Col span={6}>
                    <Card>
                        <Statistic
                            title="EdLink Synced"
                            value={stats.edlinkSyncedStaff + stats.edlinkSyncedStudents}
                            prefix={<CloudSyncOutlined />}
                            suffix={`/ ${stats.totalUsers}`}
                            valueStyle={{ color: '#52c41a' }}
                        />
                    </Card>
                </Col>
            </Row>

            <Tabs defaultActiveKey="staff" items={tabItems} onChange={setActiveTab} />
            <Modal
                title={getModalTitle()}
                open={modalState.visible}
                onOk={handleModalOk}
                onCancel={handleCancel}
                confirmLoading={updateStaffMutation.isPending || updateStudentMutation.isPending}
                destroyOnHidden
            >
                {getModalContent()}
            </Modal>
        </div>
    );
};

export default UsersPage;