/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SetPasswordPage.jsx
 * @description Password setup page for new users via invite token,
 *              validates token and allows setting initial password
 * @module portal/pages/auth/SetPasswordPage
 */

import React, { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { useMutation } from '@tanstack/react-query';
import { Form, Input, Button, Card, message, Typography, Spin, Alert, Result } from 'antd';
import api from '../../services/api';
import { useAuthStore } from '../../store/authStore';

const { Title, Paragraph } = Typography;

/**
 * Password setup page for invited users
 *
 * Flow:
 * 1. Validates invite token from URL
 * 2. Shows user info and password form
 * 3. Sets password and auto-logs in user
 * 4. Redirects based on user type (admin → dashboard, teacher → dashboard)
 *
 * @component
 * @returns {React.ReactElement} Set password page
 */
const SetPasswordPage = () => {
    useDocumentTitle('Set Password');
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const login = useAuthStore((state) => state.login);
    const [token, setToken] = useState(null);
    const [validating, setValidating] = useState(true);
    const [validationError, setValidationError] = useState(null);
    const [userInfo, setUserInfo] = useState(null);
    const [form] = Form.useForm();
    const logout = useAuthStore((state) => state.logout);
    const [messageApi, contextHolder] = message.useMessage();

    useEffect(() => {
        const urlToken = searchParams.get('token');
        if (!urlToken) {
            setValidating(false);
            return;
        }

        // Validate token on mount
        const validateToken = async () => {
            try {
                const response = await api.get(`/auth/validate-invite/${urlToken}`);
                if (response.data.valid) {
                    setToken(urlToken);
                    setUserInfo(response.data.user);
                } else {
                    setValidationError(response.data.message || 'Invalid token');
                }
            } catch (error) {
                setValidationError(error.response?.data?.message || 'Token is invalid or has expired');
            } finally {
                setValidating(false);
            }
        };

        validateToken();
        logout();
    }, [searchParams]);

    const setPasswordMutation = useMutation({
        mutationFn: (data) => api.post('/auth/set-initial-password', data),
        onSuccess: (response) => {
            const { accessToken, refreshToken, user } = response.data;

            login(accessToken, refreshToken, user);

            if (user.userType === 'teacher') {
                messageApi.success('Account activated! Welcome to Pawse.', 3);
                setTimeout(() => navigate('/teacher/dashboard'), 100);
            } else {
                messageApi.success('Account activated!');
                setTimeout(() => navigate('/dashboard'), 100);
            }
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'An unexpected error occurred.');
        },
    });

    const onFinish = (values) => {
        setPasswordMutation.mutate({ token, password: values.password });
    };

    if (validating) {
        return (
            <>
                {contextHolder}
                <div style={{
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    height: '100vh',
                    background: 'linear-gradient(135deg, #f5f7fa 0%, #e8eef5 100%)'
                }}>
                    <Card style={{
                        width: 400,
                        textAlign: 'center',
                        borderRadius: '12px',
                        boxShadow: '0 8px 24px rgba(59, 130, 246, 0.12)',
                        border: '1px solid rgba(59, 130, 246, 0.1)'
                    }}>
                        <Spin size="large" />
                        <Paragraph style={{ marginTop: 16 }}>Validating your invite...</Paragraph>
                    </Card>
                </div>
            </>
        );
    }

    if (!token || validationError) {
        return (
            <>
                {contextHolder}
                <div style={{
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    height: '100vh',
                    background: 'linear-gradient(135deg, #f5f7fa 0%, #e8eef5 100%)'
                }}>
                    <Result
                        status="error"
                        title="Invalid Link"
                        subTitle={validationError || "No password setup token was found. Please check the link from your invitation email or contact your administrator."}
                        extra={<Button type="primary" onClick={() => navigate('/login')}>Go to Login</Button>}
                    />
                </div>
            </>
        );
    }

    return (
        <>
            {contextHolder}
            <div style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                height: '100vh',
                background: 'linear-gradient(135deg, #f5f7fa 0%, #e8eef5 100%)'
            }}>
            <Card
                title="Welcome to Pawse!"
                style={{
                    width: 450,
                    borderRadius: '12px',
                    boxShadow: '0 8px 24px rgba(59, 130, 246, 0.12)',
                    border: '1px solid rgba(59, 130, 246, 0.1)'
                }}
                headStyle={{
                    background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                    backgroundClip: 'text',
                    fontSize: '24px',
                    fontWeight: '700',
                    textAlign: 'center'
                }}
            >
                {userInfo && (
                    <Alert
                        message={`${userInfo.firstName} ${userInfo.lastName}`}
                        description={
                            <div>
                                <div><strong>Email:</strong> {userInfo.email}</div>
                                <div><strong>Role:</strong> {userInfo.userType === 'admin' ? 'School Administrator' : userInfo.userType}</div>
                            </div>
                        }
                        type="info"
                        showIcon
                        style={{ marginBottom: 16 }}
                    />
                )}
                <Paragraph>Please choose a secure password to activate your account. Passwords must be at least 8 characters long and include at least one number and one special character.</Paragraph>
                <Form form={form} onFinish={onFinish} layout="vertical">
                    <Form.Item
                        name="password"
                        label="New Password"
                        rules={[
                            { required: true, message: 'Please input your new password!' },
                            { min: 8, message: 'Password must be at least 8 characters long.' },
                            { pattern: /[0-9]/, message: 'Password must contain at least one number.' },
                            { pattern: /[!@#$%^&*(),.?":{}|<>]/, message: 'Password must contain at least one special character.' }
                        ]}
                        hasFeedback
                    >
                        <Input.Password />
                    </Form.Item>
                    <Form.Item
                        name="confirm"
                        label="Confirm New Password"
                        dependencies={['password']}
                        hasFeedback
                        rules={[
                            { required: true, message: 'Please confirm your password!' },
                            ({ getFieldValue }) => ({
                                validator(_, value) {
                                    if (!value || getFieldValue('password') === value) {
                                        return Promise.resolve();
                                    }
                                    return Promise.reject(new Error('The two passwords that you entered do not match!'));
                                },
                            }),
                        ]}
                    >
                        <Input.Password />
                    </Form.Item>
                    <Form.Item>
                        <Button
                            type="primary"
                            htmlType="submit"
                            style={{
                                width: '100%',
                                background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                                border: 'none',
                                height: '40px',
                                fontWeight: '600'
                            }}
                            loading={setPasswordMutation.isPending}
                        >
                            Set Password and Activate Account
                        </Button>
                    </Form.Item>
                </Form>
            </Card>
        </div>
        </>
    );
};

export default SetPasswordPage;