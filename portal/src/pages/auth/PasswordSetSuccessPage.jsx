/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PasswordSetSuccessPage.jsx
 * @description Success confirmation page shown after password setup
 * @module portal/pages/auth/PasswordSetSuccessPage
 */

import React from 'react';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Result, Button } from 'antd';
import { CheckCircleOutlined } from '@ant-design/icons';

/**
 * Success page shown after password setup completes
 *
 * @component
 * @returns {React.ReactElement} Password set success page
 */
const PasswordSetSuccessPage = () => {
    useDocumentTitle('Password Set');
    return (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: '#f0f2f5' }}>
            <Result
                icon={<CheckCircleOutlined />}
                status="success"
                title="Password Set Successfully!"
                subTitle="Your account has been activated. You can now log in on the Pawse Teacher mobile application with your new password."
            />
        </div>
    );
};

export default PasswordSetSuccessPage;