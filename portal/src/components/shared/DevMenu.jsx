/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DevMenu.jsx
 * @description Development-only floating menu for testing utilities
 * @module portal/components/shared/DevMenu
 *
 * @note Only renders when import.meta.env.MODE === 'development'
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Dropdown, message, Switch, Space } from 'antd';
import { ToolOutlined, CalendarOutlined, SettingOutlined } from '@ant-design/icons';
import { useAuthStore } from '../../store/authStore';
import api from '../../services/api';

/**
 * Floating development menu with testing utilities
 * Provides quick access to:
 * - Toggle setup mode (enter/exit setup wizard)
 * - Clear calendar days for testing
 *
 * @component
 * @returns {JSX.Element|null} Floating button with dropdown menu, or null in production
 */
function DevMenu() {
  const [loading, setLoading] = useState(false);
  const [setupComplete, setSetupComplete] = useState(true);
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const isDev = import.meta.env.MODE === 'development';

  // Fetch current setup status on mount
  useEffect(() => {
    if (!isDev) return;

    const fetchStatus = async () => {
      if (!user?.schoolMongoId) return;
      try {
        const res = await api.get(`/dev/school-status/${user.schoolMongoId}`);
        setSetupComplete(res.data.schedule_setup_completed);
      } catch (error) {
        console.error('Failed to fetch school status:', error);
      }
    };
    fetchStatus();
  }, [user?.schoolMongoId, isDev]);

  // Only render in development
  if (!isDev) {
    return null;
  }

  /**
   * Toggle school setup_completed flag and navigate accordingly
   */
  const handleToggleSetup = async () => {
    try {
      setLoading(true);

      if (!user?.schoolMongoId) {
        message.error('No school ID found in user data. Try logging out and back in.');
        return;
      }

      const res = await api.post('/dev/toggle-setup', { schoolId: user.schoolMongoId });
      const newStatus = res.data.school.schedule_setup_completed;
      setSetupComplete(newStatus);

      message.success(res.data.message);

      // Navigate to appropriate page based on new status
      setTimeout(() => {
        if (newStatus) {
          navigate('/dashboard');
        } else {
          navigate('/setup');
        }
      }, 500);
    } catch (error) {
      console.error('Error toggling setup:', error);
      message.error(error.response?.data?.message || 'Failed to toggle setup');
    } finally {
      setLoading(false);
    }
  };

  /**
   * Clear all calendar days for testing
   */
  const handleClearCalendar = async () => {
    try {
      setLoading(true);
      await api.delete('/admin/calendar/clear');
      message.success('Calendar cleared!');
    } catch (error) {
      console.error('Error clearing calendar:', error);
      message.error(error.response?.data?.message || 'Failed to clear calendar');
    } finally {
      setLoading(false);
    }
  };

  const menuItems = [
    {
      key: 'toggle-setup',
      icon: <SettingOutlined />,
      label: (
        <Space>
          <span>{setupComplete ? 'Enter Setup Mode' : 'Exit Setup Mode'}</span>
          <Switch size="small" checked={!setupComplete} style={{ pointerEvents: 'none' }} />
        </Space>
      ),
      onClick: handleToggleSetup,
    },
    {
      key: 'clear-calendar',
      icon: <CalendarOutlined />,
      label: 'Clear Calendar Days',
      onClick: handleClearCalendar,
    },
    {
      type: 'divider',
    },
    {
      key: 'info',
      label: 'Dev Tools',
      disabled: true,
      style: { fontSize: '11px', color: '#999' },
    },
  ];

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 20,
        right: 20,
        zIndex: 9999,
      }}
    >
      <Dropdown menu={{ items: menuItems }} placement="topRight" trigger={['click']}>
        <Button
          type="primary"
          shape="circle"
          size="large"
          icon={<ToolOutlined />}
          loading={loading}
          style={{
            width: 56,
            height: 56,
            background: 'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)',
            border: 'none',
            boxShadow: '0 4px 12px rgba(245, 158, 11, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        />
      </Dropdown>
    </div>
  );
}

export default DevMenu;
