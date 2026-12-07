/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file LegalAcceptancePage.jsx
 * @description Click-through legal acceptance page shown to new users before accessing the portal.
 *              Admins must accept T&C + DPA + Direct Notice. Teachers must accept T&C only.
 * @module portal/pages/auth/LegalAcceptancePage
 */

import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Checkbox, Button, Typography, message, Space } from 'antd';
import { useMutation } from '@tanstack/react-query';
import api from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const { Title, Paragraph, Link: AntLink } = Typography;

const WEBSITE_URL = import.meta.env.VITE_WEBSITE_URL || 'https://www.pawseapp.com';

export default function LegalAcceptancePage() {
  useDocumentTitle('Accept Terms | Pawse');
  const navigate = useNavigate();
  const { user, updateUser } = useAuthStore();
  const [messageApi, contextHolder] = message.useMessage();

  const isAdmin = user?.userType === 'admin';

  const [termsChecked, setTermsChecked] = useState(false);
  const [dpaChecked, setDpaChecked] = useState(false);
  const [directNoticeChecked, setDirectNoticeChecked] = useState(false);

  const allChecked = isAdmin
    ? termsChecked && dpaChecked && directNoticeChecked
    : termsChecked;

  const acceptMutation = useMutation({
    mutationFn: () => api.post('/auth/accept-terms'),
    onSuccess: () => {
      updateUser({ ...user, termsAccepted: true });

      if (isAdmin) {
        navigate('/dashboard');
      } else {
        navigate('/teacher/dashboard');
      }
    },
    onError: (error) => {
      messageApi.error(error.response?.data?.message || 'Failed to accept terms. Please try again.');
    },
  });

  // If user already accepted, redirect
  if (user?.termsAccepted) {
    if (isAdmin) {
      navigate('/dashboard', { replace: true });
    } else {
      navigate('/teacher/dashboard', { replace: true });
    }
    return null;
  }

  return (
    <>
      {contextHolder}
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #f5f7fa 0%, #e8eef5 100%)',
        padding: '24px',
      }}>
        <Card style={{
          width: '100%',
          maxWidth: 560,
          borderRadius: '12px',
          boxShadow: '0 8px 24px rgba(59, 130, 246, 0.12)',
          border: '1px solid rgba(59, 130, 246, 0.1)',
        }}>
          <Title level={3} style={{ textAlign: 'center', marginBottom: 8 }}>
            Welcome to Pawse
          </Title>
          <Paragraph style={{ textAlign: 'center', color: '#666', marginBottom: 32 }}>
            Before you get started, please review and accept the following.
          </Paragraph>

          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            <Checkbox
              checked={termsChecked}
              onChange={(e) => setTermsChecked(e.target.checked)}
            >
              I have read and agree to the{' '}
              <AntLink href={`${WEBSITE_URL}/terms`} target="_blank">
                Terms &amp; Conditions
              </AntLink>
            </Checkbox>

            {isAdmin && (
              <>
                <Checkbox
                  checked={dpaChecked}
                  onChange={(e) => setDpaChecked(e.target.checked)}
                >
                  I have read and agree to the{' '}
                  <AntLink href={`${WEBSITE_URL}/dpa`} target="_blank">
                    Data Protection Addendum
                  </AntLink>
                </Checkbox>

                <Checkbox
                  checked={directNoticeChecked}
                  onChange={(e) => setDirectNoticeChecked(e.target.checked)}
                >
                  I have reviewed the{' '}
                  <AntLink href={`${WEBSITE_URL}/direct-notice`} target="_blank">
                    Direct Notice
                  </AntLink>
                  {' '}regarding the collection, use, and disclosure of children&apos;s personal information and, on behalf of my school, consent to Pawse&apos;s practices described therein
                </Checkbox>
              </>
            )}
          </Space>

          <Button
            type="primary"
            size="large"
            block
            disabled={!allChecked}
            loading={acceptMutation.isPending}
            onClick={() => acceptMutation.mutate()}
            style={{ marginTop: 32, height: 48, borderRadius: 8 }}
          >
            I Accept
          </Button>
        </Card>
      </div>
    </>
  );
}
