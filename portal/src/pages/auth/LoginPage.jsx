/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file LoginPage.jsx
 * @description Multi-step login page with email verification, password auth,
 *              and optional MFA code verification
 * @module portal/pages/auth/LoginPage
 */

import React, { useState, useEffect, useRef } from 'react';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Form, Input, Button, Card, Modal, Typography, Divider, Space } from 'antd';
import { KeyOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { startAuthentication, startRegistration, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import api from '../../services/api';

const { Paragraph, Text } = Typography;

/**
 * Login page with multi-step authentication flow
 *
 * Flow:
 * 1. Email entry - checks account status
 * 2. Password entry - authenticates user
 * 3. MFA code (optional) - verifies email code if MFA enabled
 *
 * Handles routing based on user type (admin, teacher, super_admin)
 * and onboarding state (schedule setup).
 *
 * @component
 * @param {Object} props
 * @param {Object} props.messageApi - Ant Design message API instance
 * @returns {React.ReactElement} Login page
 */
const LoginPage = ({ messageApi }) => {
    useDocumentTitle('Login');
    const navigate = useNavigate();
    const login = useAuthStore((state) => state.login);
    const [form] = Form.useForm();
    const [modalForm] = Form.useForm();

    // Login flow states
    const [loginStep, setLoginStep] = useState('email'); // 'email', 'password', 'mfa'
    const [userEmail, setUserEmail] = useState('');
    const [mfaToken, setMfaToken] = useState(null);
    const [isLoading, setIsLoading] = useState(false);

    // Passkey state
    const [passkeyAvailable, setPasskeyAvailable] = useState(false);
    const [passkeyLoading, setPasskeyLoading] = useState(false);

    // Resend MFA state
    const [resendCooldown, setResendCooldown] = useState(0);

    // Passkey setup prompt (shown after MFA if user has no passkeys)
    const [showPasskeyPrompt, setShowPasskeyPrompt] = useState(false);
    const [passkeySetupLoading, setPasskeySetupLoading] = useState(false);
    const [pendingLogin, setPendingLogin] = useState(null); // { accessToken, refreshToken, user, nextAction }

    // Auto-trigger passkey auth when user has passkeys
    const passkeyAutoTriggered = useRef(false);
    useEffect(() => {
        if (loginStep === 'password' && passkeyAvailable && !passkeyAutoTriggered.current) {
            passkeyAutoTriggered.current = true;
            handlePasskeyLogin();
        }
    }, [loginStep, passkeyAvailable]);

    // Forgot password modal
    const [isModalVisible, setIsModalVisible] = useState(false);

    // Step 1: Check account status
    const handleEmailSubmit = async (values) => {
        setIsLoading(true);
        try {
            const response = await api.post('/auth/check-account-status', {
                email: values.email,
            });

            const { status, message: responseMessage, user } = response.data;

            if (status === 'not_found') {
                messageApi.info({
                    content: responseMessage || 'If an account exists with this email, a setup link has been sent. Please check your email or contact your administrator.',
                    duration: 8
                });
                setLoginStep('email');
                return;
            }

            if (status === 'active') {
                // Proceed to password step
                setUserEmail(values.email);
                setPasskeyAvailable(response.data.has_passkeys && browserSupportsWebAuthn());
                setLoginStep('password');
            }

        } catch (error) {
            const errorMessage = error.response?.data?.message || 'An error occurred.';
            messageApi.error(errorMessage);
        } finally {
            setIsLoading(false);
        }
    };

    // Shared post-login navigation
    const navigateAfterLogin = async (user, nextAction) => {
        if (nextAction === 'redirect_to_setup') {
            navigate('/setup');
        } else if (user.userType === 'super_admin') {
            navigate('/super-admin/dashboard');
        } else if (user.userType === 'admin') {
            navigate('/dashboard');
        } else if (user.userType === 'teacher') {
            navigate('/teacher/dashboard');
        } else {
            navigate('/dashboard');
        }
    };

    // Step 2: Login with password
    const handlePasswordSubmit = async (values) => {
        setIsLoading(true);
        try {
            const response = await api.post('/auth/login', {
                email: userEmail,
                password: values.password,
            });

            const { accessToken, refreshToken, user, next_action, mfa_required, mfa_token } = response.data;

            if (mfa_required) {
                setMfaToken(mfa_token);
                setLoginStep('mfa');
                setIsLoading(false);
                return;
            }

            const allowedPortalUsers = ['admin', 'teacher', 'super_admin'];
            if (!allowedPortalUsers.includes(user.userType)) {
                messageApi.error('Access denied. This portal is for authorized personnel only.');
                setIsLoading(false);
                return;
            }

            login(accessToken, refreshToken, user);
            messageApi.success('Login successful!');
            await navigateAfterLogin(user, next_action);
        } catch (error) {
            const errorMessage = error.response?.data?.message || 'An unknown error occurred.';
            messageApi.error(errorMessage, 5);
        } finally {
            setIsLoading(false);
        }
    };

    // Step 3: MFA verification
    const handleMfaSubmit = async (values) => {
        setIsLoading(true);
        try {
            const response = await api.post('/auth/login/verify-mfa', {
                mfa_token: mfaToken,
                mfa_code: values.mfaCode,
            });

            const { accessToken, refreshToken, user, next_action } = response.data;

            // After MFA, prompt for passkey setup if they don't have one
            const dismissed = localStorage.getItem('pawse-passkey-prompt-dismissed');
            if (!passkeyAvailable && browserSupportsWebAuthn() && !dismissed && user.userType !== 'student') {
                // Defer login() to avoid auth guard navigating away before modal shows
                setPendingLogin({ accessToken, refreshToken, user, nextAction: next_action });
                setShowPasskeyPrompt(true);
            } else {
                login(accessToken, refreshToken, user);
                messageApi.success('Verification successful!');
                await navigateAfterLogin(user, next_action);
            }
        } catch (error) {
            const errorMessage = error.response?.data?.message || 'Verification failed.';
            messageApi.error(errorMessage, 5);
        } finally {
            setIsLoading(false);
        }
    };

    // Resend MFA code
    const handleResendMfa = async () => {
        try {
            const response = await api.post('/auth/login/resend-mfa', {
                mfa_token: mfaToken,
            });
            setMfaToken(response.data.mfa_token);
            messageApi.success('A new verification code has been sent.');
            // 60-second cooldown
            setResendCooldown(60);
            const interval = setInterval(() => {
                setResendCooldown(prev => {
                    if (prev <= 1) { clearInterval(interval); return 0; }
                    return prev - 1;
                });
            }, 1000);
        } catch (error) {
            const errorMessage = error.response?.data?.message || 'Failed to resend code.';
            messageApi.error(errorMessage);
        }
    };

    // Passkey authentication
    const handlePasskeyLogin = async () => {
        setPasskeyLoading(true);
        try {
            const optionsRes = await api.post('/auth/passkey/authenticate/options', {
                email: userEmail
            });

            const authResponse = await startAuthentication({ optionsJSON: optionsRes.data });

            const verifyRes = await api.post('/auth/passkey/authenticate/verify', {
                email: userEmail,
                authenticationResponse: authResponse
            });

            const { accessToken, refreshToken, user } = verifyRes.data;

            const allowedPortalUsers = ['admin', 'teacher', 'super_admin'];
            if (!allowedPortalUsers.includes(user.userType)) {
                messageApi.error('Access denied. This portal is for authorized personnel only.');
                return;
            }

            login(accessToken, refreshToken, user);
            messageApi.success('Login successful!');
            await navigateAfterLogin(user, verifyRes.data.next_action);
        } catch (error) {
            if (error.name === 'NotAllowedError') {
                messageApi.info('Passkey authentication cancelled.');
            } else {
                const errorMessage = error.response?.data?.message || 'Passkey authentication failed.';
                messageApi.error(errorMessage);
            }
        } finally {
            setPasskeyLoading(false);
        }
    };

    const handleBack = () => {
        if (loginStep === 'password') {
            setLoginStep('email');
            setUserEmail('');
            passkeyAutoTriggered.current = false;
            form.resetFields(['password']);
        } else if (loginStep === 'mfa') {
            setLoginStep('password');
            setMfaToken(null);
            form.resetFields(['mfaCode']);
        }
    };

    const showForgotPasswordModal = () => {
        setIsModalVisible(true);
    };

    const handleForgotPassword = async () => {
        try {
            const values = await modalForm.validateFields();
            await api.post('/auth/forgot-password', { email: values.email });
            messageApi.success('If an account with that email exists, a password reset link has been sent.');
            setIsModalVisible(false);
            modalForm.resetFields();
        } catch (error) {
            messageApi.success('If an account with that email exists, a password reset link has been sent.');
            setIsModalVisible(false);
            modalForm.resetFields();
        }
    };

    const handleCancel = () => {
        setIsModalVisible(false);
        modalForm.resetFields();
    };

    // Passkey prompt handlers
    const finishLoginAndNavigate = () => {
        if (pendingLogin) {
            login(pendingLogin.accessToken, pendingLogin.refreshToken, pendingLogin.user);
            messageApi.success('Verification successful!');
            navigateAfterLogin(pendingLogin.user, pendingLogin.nextAction);
            setPendingLogin(null);
        }
    };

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

    const handlePasskeySetup = async () => {
        setPasskeySetupLoading(true);
        try {
            // Use token directly for API calls without calling login() (which triggers route guard)
            const authHeader = { headers: { Authorization: `Bearer ${pendingLogin.accessToken}` } };
            const optionsRes = await api.post('/auth/passkey/register/options', {}, authHeader);
            const regResponse = await startRegistration({ optionsJSON: optionsRes.data });
            await api.post('/auth/passkey/register/verify', {
                body: regResponse,
                deviceName: getDeviceName(),
            }, authHeader);
            messageApi.success('Passkey registered! You can use it to sign in next time.');
        } catch (error) {
            console.error('Passkey setup error:', error);
            console.error('Response:', error.response?.data);
            if (error.name === 'NotAllowedError') {
                messageApi.info('Passkey setup cancelled.');
            } else {
                messageApi.error(error.response?.data?.message || 'Failed to set up passkey. You can try again later in Settings.');
            }
        } finally {
            setPasskeySetupLoading(false);
            setShowPasskeyPrompt(false);
            finishLoginAndNavigate();
        }
    };

    const handleSkipPasskeySetup = () => {
        localStorage.setItem('pawse-passkey-prompt-dismissed', 'true');
        setShowPasskeyPrompt(false);
        finishLoginAndNavigate();
    };

    return (
        <div style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            height: '100vh',
            background: 'linear-gradient(135deg, #f5f7fa 0%, #e8eef5 100%)'
        }}>
            <Card
                title={loginStep === 'mfa' ? 'Check Your Email' : 'Pawse Portal'}
                style={{
                    width: 400,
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
                {loginStep === 'mfa' ? (
                    <div>
                        <Paragraph>
                            A verification code has been sent to <strong>{userEmail}</strong>.
                            Please enter the code below. The code will expire in 10 minutes.
                        </Paragraph>
                        <Form form={form} onFinish={handleMfaSubmit} layout="vertical">
                            <Form.Item
                                label="Verification Code"
                                name="mfaCode"
                                rules={[{ required: true, message: 'Please enter the 6-digit code.' }]}
                            >
                                <Input.OTP
                                    length={6}
                                    size="large"
                                    inputMode="numeric"
                                    autoFocus
                                    autoComplete="one-time-code"
                                    onChange={(value) => {
                                        if (value.length === 6) {
                                            form.setFieldsValue({ mfaCode: value });
                                            form.submit();
                                        }
                                    }}
                                />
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
                                    loading={isLoading}
                                >
                                    Verify and Log In
                                </Button>
                                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                    <Button
                                        type="link"
                                        onClick={handleResendMfa}
                                        disabled={resendCooldown > 0}
                                        style={{ paddingLeft: 0 }}
                                    >
                                        {resendCooldown > 0 ? `Resend code (${resendCooldown}s)` : 'Resend code'}
                                    </Button>
                                    <Button
                                        type="link"
                                        onClick={handleBack}
                                        style={{ paddingRight: 0 }}
                                    >
                                        Go Back
                                    </Button>
                                </div>
                            </Form.Item>
                        </Form>
                    </div>
                ) : (
                    <Form
                        form={form}
                        onFinish={loginStep === 'email' ? handleEmailSubmit : handlePasswordSubmit}
                        layout="vertical"
                        initialValues={{ email: userEmail }}
                    >
                        {/* Email Step */}
                        {loginStep === 'email' && (
                            <>
                                <Form.Item
                                    label="Email"
                                    name="email"
                                    rules={[
                                        { required: true, message: 'Please enter your email' },
                                        { type: 'email', message: 'Please enter a valid email' }
                                    ]}
                                >
                                    <Input
                                        placeholder="Enter your email address"
                                        size="large"
                                        autoFocus
                                        autoComplete="username"
                                    />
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
                                        loading={isLoading}
                                    >
                                        Continue
                                    </Button>
                                </Form.Item>
                            </>
                        )}

                        {/* Password Step */}
                        {loginStep === 'password' && (
                            <>
                                {/* Hidden email field for browser password manager detection */}
                                <input
                                    type="email"
                                    name="email"
                                    autoComplete="username"
                                    value={userEmail}
                                    readOnly
                                    style={{ position: 'absolute', opacity: 0, height: 0, width: 0, overflow: 'hidden' }}
                                    tabIndex={-1}
                                    aria-hidden="true"
                                />
                                <div style={{ marginBottom: 16, textAlign: 'center' }}>
                                    <Text type="secondary">Logging in as </Text>
                                    <Text strong>{userEmail}</Text>
                                    <Button
                                        type="link"
                                        size="small"
                                        onClick={handleBack}
                                        style={{ marginLeft: 8, fontSize: '12px' }}
                                    >
                                        (Not you?)
                                    </Button>
                                </div>

                                <Form.Item
                                    label="Password"
                                    name="password"
                                    rules={[{ required: true, message: 'Please enter your password' }]}
                                >
                                    <Input.Password
                                        placeholder="Enter your password"
                                        size="large"
                                        autoFocus
                                        autoComplete="current-password"
                                    />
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
                                        loading={isLoading}
                                    >
                                        Log In
                                    </Button>
                                    <Button
                                        type="link"
                                        onClick={showForgotPasswordModal}
                                        style={{ float: 'right', paddingRight: 0 }}
                                    >
                                        Forgot Password?
                                    </Button>
                                </Form.Item>
                                {passkeyAvailable && (
                                    <>
                                        <Divider plain style={{ margin: '4px 0 16px 0' }}>
                                            <Text type="secondary" style={{ fontSize: '12px' }}>OR</Text>
                                        </Divider>
                                        <Button
                                            onClick={handlePasskeyLogin}
                                            loading={passkeyLoading}
                                            style={{
                                                width: '100%',
                                                height: '40px',
                                                fontWeight: '600',
                                                borderColor: '#8b5cf6',
                                                color: '#8b5cf6',
                                            }}
                                            icon={<KeyOutlined />}
                                        >
                                            Sign in with Passkey
                                        </Button>
                                    </>
                                )}
                            </>
                        )}
                    </Form>
                )}
            </Card>

            <Modal
                title="Reset Your Password"
                open={isModalVisible}
                onOk={handleForgotPassword}
                onCancel={handleCancel}
                okText="Send Reset Link"
            >
                <p>Please enter the email address associated with your account. We will send you a link to reset your password.</p>
                <Form form={modalForm} layout="vertical">
                    <Form.Item
                        name="email"
                        label="Email Address"
                        rules={[{ required: true, type: 'email', message: 'Please enter a valid email address' }]}
                    >
                        <Input size="large" />
                    </Form.Item>
                </Form>
            </Modal>

            {/* Passkey setup prompt after login */}
            <Modal
                title={
                    <Space>
                        <KeyOutlined style={{ color: '#8b5cf6' }} />
                        <span>Speed Up Your Next Login</span>
                    </Space>
                }
                open={showPasskeyPrompt}
                footer={null}
                closable={false}
                centered
            >
                <Paragraph>
                    Set up a passkey to sign in instantly with Face ID, Touch ID, or your
                    screen lock — no password or verification code needed.
                </Paragraph>
                <Space direction="vertical" style={{ width: '100%' }} size="middle">
                    <Button
                        type="primary"
                        icon={<KeyOutlined />}
                        onClick={handlePasskeySetup}
                        loading={passkeySetupLoading}
                        block
                        size="large"
                        style={{
                            background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                            border: 'none',
                            fontWeight: '600',
                        }}
                    >
                        Set Up Passkey
                    </Button>
                    <Button
                        onClick={handleSkipPasskeySetup}
                        block
                        size="large"
                    >
                        Maybe Later
                    </Button>
                </Space>
                <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0, fontSize: '12px', textAlign: 'center' }}>
                    You can always set up or manage passkeys in your Profile settings.
                </Paragraph>
            </Modal>
        </div>
    );
};

export default LoginPage;
