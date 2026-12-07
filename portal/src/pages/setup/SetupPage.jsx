/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SetupPage.jsx
 * @description Full-page setup wizard container shown after EdLink sync
 *              when schedule_setup_completed = false
 * @module portal/pages/setup/SetupPage
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Result, Typography } from 'antd';
import { LaptopOutlined } from '@ant-design/icons';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import SetupWizard from './SetupWizard';
import DevMenu from '../../components/shared/DevMenu';

const { Paragraph } = Typography;

/**
 * Dedicated Setup Page for schedule configuration wizard
 *
 * @component
 * @returns {React.ReactElement} Full-page setup wizard
 */
function SetupPage() {
  useDocumentTitle('Setup');
  const navigate = useNavigate();
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleSetupComplete = () => {
    // Set flag in localStorage to show success modal
    localStorage.setItem('setupJustCompleted', 'true');
    // Navigate to period policies tab so admin can set up restrictions
    navigate('/schedule#period-policies');
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: 'linear-gradient(135deg, #f5f7fa 0%, #e8eef5 100%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '20px'
    }}>
      {isMobile ? (
        <Result
          icon={<LaptopOutlined style={{ color: '#1890ff' }} />}
          title="Please use a computer for setup"
          subTitle={
            <Paragraph style={{ maxWidth: 400, margin: '0 auto' }}>
              The school setup wizard involves building bell schedules, assigning calendars, and drawing geofences — it's much easier on a larger screen. Please revisit this page on a laptop or desktop.
            </Paragraph>
          }
        />
      ) : (
        <SetupWizard
          visible={true}
          onComplete={handleSetupComplete}
          fullPage={true}
        />
      )}
      <DevMenu />
    </div>
  );
}

export default SetupPage;
