/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ProfilePage.jsx
 * @description User profile management page for updating personal information
 *              and requesting password resets (shared across all user types)
 * @module portal/pages/shared/ProfilePage
 */

import React, { useState, useEffect } from 'react';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Card, Typography, Form, Input, Button, Space, message, Alert, List, Popconfirm } from 'antd';
import { UserOutlined, MailOutlined, LockOutlined, SaveOutlined, KeyOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { useAuthStore } from '../../store/authStore';
import { useMutation, useQuery } from '@tanstack/react-query';
import { startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import api from '../../services/api';

const { Title, Text } = Typography;

/**
 * Profile management page (shared across admins and teachers)
 *
 * Features:
 * - Update first/last name and email
 * - Password verification required for changes
 * - Request password reset via email
 *
 * @component
 * @returns {React.ReactElement} Profile management page
 */
const ProfilePage = () => {
    useDocumentTitle('Profile');
    const user = useAuthStore((state) => state.user);
    const updateUser = useAuthStore((state) => state.updateUser);
    const [profileForm] = Form.useForm();
    const [messageApi, contextHolder] = message.useMessage();
    const [passwordEntered, setPasswordEntered] = useState(false);

    useEffect(() => {
        if (user) {
            profileForm.setFieldsValue({
                firstName: user.firstName,
                lastName: user.lastName,
                email: user.email
            });
        }
    }, [user, profileForm]);

    const updateProfileMutation = useMutation({
        mutationFn: (profileData) => api.put('/users/profile', profileData),
        onSuccess: (response) => {
            messageApi.success('Profile updated successfully!');
            // Update the user in the auth store
            if (response.data.user) {
                updateUser(response.data.user);
            }
            profileForm.resetFields(['password']);
            setPasswordEntered(false);
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to update profile.');
        },
    });

    const verifyPasswordMutation = useMutation({
        mutationFn: (password) => api.post('/users/verify-password', { password }),
        onSuccess: () => {
            setPasswordEntered(true);
        },
        onError: () => {
            setPasswordEntered(false);
        }
    });

    const sendPasswordResetMutation = useMutation({
        mutationFn: (email) => api.post('/auth/forgot-password', { email }),
        onSuccess: () => {
            messageApi.success('Password reset email sent! Check your inbox for the reset link.');
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to send password reset email.');
        },
    });

    // Passkey management
    const passkeySupported = browserSupportsWebAuthn();
    const [registerLoading, setRegisterLoading] = useState(false);
    const [passkeyPasswordVerified, setPasskeyPasswordVerified] = useState(false);
    const [passkeyPassword, setPasskeyPassword] = useState('');

    const verifyPasskeyPasswordMutation = useMutation({
        mutationFn: (password) => api.post('/users/verify-password', { password }),
        onSuccess: () => {
            setPasskeyPasswordVerified(true);
        },
        onError: () => {
            setPasskeyPasswordVerified(false);
        }
    });

    const passkeysQuery = useQuery({
        queryKey: ['passkeys'],
        queryFn: () => api.get('/auth/passkey').then(res => res.data.passkeys),
        enabled: passkeySupported,
    });

    const deletePasskeyMutation = useMutation({
        mutationFn: (credentialId) => api.delete(`/auth/passkey/${credentialId}`),
        onSuccess: () => {
            messageApi.success('Passkey removed.');
            passkeysQuery.refetch();
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to remove passkey.');
        },
    });

    const getDeviceName = () => {
        const ua = navigator.userAgent;
        if (ua.includes('Mac')) return 'Mac';
        if (ua.includes('Windows')) return 'Windows PC';
        if (ua.includes('iPhone')) return 'iPhone';
        if (ua.includes('iPad')) return 'iPad';
        if (ua.includes('Android')) return 'Android';
        if (ua.includes('CrOS')) return 'Chromebook';
        if (ua.includes('Linux')) return 'Linux';
        return 'Passkey';
    };

    const handleRegisterPasskey = async () => {
        setRegisterLoading(true);
        try {
            const optionsRes = await api.post('/auth/passkey/register/options');
            const regResponse = await startRegistration({ optionsJSON: optionsRes.data });
            await api.post('/auth/passkey/register/verify', {
                body: regResponse,
                deviceName: getDeviceName(),
            });
            messageApi.success('Passkey registered successfully!');
            passkeysQuery.refetch();
        } catch (error) {
            if (error.name === 'NotAllowedError') {
                messageApi.info('Passkey registration cancelled.');
            } else {
                messageApi.error(error.response?.data?.message || 'Failed to register passkey.');
            }
        } finally {
            setRegisterLoading(false);
        }
    };

    const handleUpdateProfile = () => {
        profileForm.validateFields().then(values => {
            updateProfileMutation.mutate(values);
        }).catch(info => console.log('Validate Failed:', info));
    };

    const handleSendPasswordReset = () => {
        if (user && user.email) {
            sendPasswordResetMutation.mutate(user.email);
        }
    };

    const userTypeDisplay = user?.userType === 'teacher' ? 'Teacher' : 'Administrator';

    return (
        <>
            {contextHolder}
            <div>
                <div style={{ marginBottom: 24 }}>
                    <Title level={2} style={{ margin: 0 }}>Manage Profile</Title>
                    <Text type="secondary">Update your account information and security settings</Text>
                </div>

                {/* Profile Information Card */}
                <Card
                    title={
                        <Space>
                            <UserOutlined style={{ fontSize: '18px', color: '#3b82f6' }} />
                            <span>Profile Information</span>
                        </Space>
                    }
                    style={{ marginBottom: 24 }}
                >
                    <Form
                        form={profileForm}
                        layout="vertical"
                        onFinish={handleUpdateProfile}
                    >
                        <Form.Item
                            name="firstName"
                            label="First Name"
                            rules={[{ required: true, message: 'Please enter your first name' }]}
                        >
                            <Input size="large" />
                        </Form.Item>
                        <Form.Item
                            name="lastName"
                            label="Last Name"
                            rules={[{ required: true, message: 'Please enter your last name' }]}
                        >
                            <Input size="large" />
                        </Form.Item>
                        <Form.Item
                            name="email"
                            label="Email Address"
                            rules={[
                                { required: true, message: 'Please enter your email' },
                                { type: 'email', message: 'Please enter a valid email' }
                            ]}
                        >
                            <Input size="large" prefix={<MailOutlined />} />
                        </Form.Item>

                        <Alert
                            message="Security Note"
                            description="Changing your information requires password verification to prevent unauthorized access."
                            type="info"
                            showIcon
                            style={{ marginBottom: 16 }}
                        />

                        <Form.Item
                            name="password"
                            label="Current Password (required to save changes)"
                            rules={[{ required: true, message: 'Please enter your password to confirm changes' }]}
                            validateStatus={passwordEntered ? 'success' : undefined}
                            hasFeedback
                        >
                            <Input.Password
                                size="large"
                                placeholder="Enter your password to confirm"
                                onChange={(e) => {
                                    const password = e.target.value;
                                    if (password.length >= 8) {
                                        verifyPasswordMutation.mutate(password);
                                    } else {
                                        setPasswordEntered(false);
                                    }
                                }}
                            />
                        </Form.Item>

                        <Form.Item>
                            <Button
                                type="primary"
                                htmlType="submit"
                                size="large"
                                icon={<SaveOutlined />}
                                loading={updateProfileMutation.isPending}
                                style={{
                                    background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                                    border: 'none',
                                    fontWeight: '600'
                                }}
                            >
                                Update Profile
                            </Button>
                        </Form.Item>
                    </Form>
                </Card>

                {/* Change Password Card */}
                <Card
                    title={
                        <Space>
                            <LockOutlined style={{ fontSize: '18px', color: '#3b82f6' }} />
                            <span>Password Management</span>
                        </Space>
                    }
                >
                    <Alert
                        message="Password Reset"
                        description="For security purposes, we’ll send a password reset link to your email. If you’re having trouble accessing your account, please contact us at support@pawseapp.com, and a support specialist will respond within 48 hours."
                        type="info"
                        showIcon
                        style={{ marginBottom: 16 }}
                    />
                    <Button
                        icon={<LockOutlined />}
                        onClick={handleSendPasswordReset}
                        loading={sendPasswordResetMutation.isPending}
                        size="large"
                        style={{
                            borderColor: '#3b82f6',
                            color: '#3b82f6'
                        }}
                    >
                        Send Password Reset Email
                    </Button>
                </Card>

                {/* Passkey Management Card */}
                {passkeySupported && (
                    <Card
                        title={
                            <Space>
                                <KeyOutlined style={{ fontSize: '18px', color: '#3b82f6' }} />
                                <span>Passkey Management</span>
                            </Space>
                        }
                        style={{ marginTop: 24 }}
                        extra={passkeyPasswordVerified ? (
                            <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={handleRegisterPasskey}
                                loading={registerLoading}
                                style={{
                                    background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                                    border: 'none',
                                }}
                            >
                                Add Passkey
                            </Button>
                        ) : null}
                    >
                        <Alert
                            message="What are passkeys?"
                            description="Passkeys let you sign in using your fingerprint, face, or screen lock instead of a password. They are more secure and convenient than passwords."
                            type="info"
                            showIcon
                            style={{ marginBottom: 16 }}
                        />
                        {!passkeyPasswordVerified ? (
                            <div>
                                <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
                                    Enter your password to manage passkeys.
                                </Text>
                                <Space.Compact style={{ width: '100%' }}>
                                    <Input.Password
                                        size="large"
                                        placeholder="Enter your password"
                                        value={passkeyPassword}
                                        onChange={(e) => {
                                            setPasskeyPassword(e.target.value);
                                            setPasskeyPasswordVerified(false);
                                        }}
                                        onPressEnter={() => {
                                            if (passkeyPassword.length >= 8) {
                                                verifyPasskeyPasswordMutation.mutate(passkeyPassword);
                                            }
                                        }}
                                    />
                                    <Button
                                        type="primary"
                                        size="large"
                                        onClick={() => verifyPasskeyPasswordMutation.mutate(passkeyPassword)}
                                        loading={verifyPasskeyPasswordMutation.isPending}
                                        disabled={passkeyPassword.length < 8}
                                        style={{
                                            background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                                            border: 'none',
                                        }}
                                    >
                                        Verify
                                    </Button>
                                </Space.Compact>
                            </div>
                        ) : (
                            <List
                                loading={passkeysQuery.isLoading}
                                dataSource={passkeysQuery.data || []}
                                locale={{ emptyText: 'No passkeys registered yet.' }}
                                renderItem={(passkey) => (
                                    <List.Item
                                        actions={[
                                            <Popconfirm
                                                key="delete"
                                                title="Remove this passkey?"
                                                description="You will no longer be able to sign in with this passkey."
                                                onConfirm={() => deletePasskeyMutation.mutate(passkey.id)}
                                                okText="Remove"
                                                cancelText="Cancel"
                                            >
                                                <Button danger icon={<DeleteOutlined />} size="small">
                                                    Remove
                                                </Button>
                                            </Popconfirm>
                                        ]}
                                    >
                                        <List.Item.Meta
                                            avatar={<KeyOutlined style={{ fontSize: '20px', color: '#8b5cf6' }} />}
                                            title={passkey.device_name}
                                            description={`Added ${new Date(passkey.created_at).toLocaleDateString()}${
                                                passkey.last_used_at
                                                    ? ` \u2022 Last used ${new Date(passkey.last_used_at).toLocaleDateString()}`
                                                    : ' \u2022 Never used'
                                            }`}
                                        />
                                    </List.Item>
                                )}
                            />
                        )}
                    </Card>
                )}
            </div>
        </>
    );
};

export default ProfilePage;
