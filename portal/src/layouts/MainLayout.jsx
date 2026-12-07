/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MainLayout.jsx
 * @description Admin portal layout with mobile-first navigation drawer and emergency override toggle
 * @module portal/layouts/MainLayout
 */

import React, { useState, useEffect } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { Layout, Menu, Button, Drawer, Switch, Popconfirm, Tooltip, Badge } from 'antd';
import { useAuthStore } from '../store/authStore';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import DevMenu from '../components/shared/DevMenu';
import api from '../services/api';
import {
  DashboardOutlined,
  UserOutlined,

  LogoutOutlined,
  ClockCircleOutlined,
  MenuOutlined,
  CloseOutlined,
  IdcardOutlined,
  WarningOutlined,
  HomeOutlined,
  SafetyCertificateOutlined,
  FileProtectOutlined,
  MessageOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import FeedbackModal from '../components/shared/FeedbackModal';

const { Content } = Layout;

/**
 * Creates admin portal navigation menu items
 * @param {number} pendingAccommodations - Number of pending accommodation requests
 * @returns {Array<{key: string, icon: JSX.Element, label: JSX.Element}>}
 */
const createMenuItems = (pendingAccommodations = 0) => [
  {
    key: '/dashboard',
    icon: <DashboardOutlined style={{ fontSize: '20px' }} />,
    label: <Link to="/dashboard">Command Center</Link>,
  },
  {
    key: '/compliance',
    icon: <SafetyCertificateOutlined style={{ fontSize: '20px' }} />,
    label: <Link to="/compliance">Compliance Monitor</Link>,
  },
  {
    key: '/schedule',
    icon: <ClockCircleOutlined style={{ fontSize: '20px' }} />,
    label: <Link to="/schedule">Schedule & Policies</Link>,
  },
  {
    key: '/users',
    icon: <UserOutlined style={{ fontSize: '20px' }} />,
    label: <Link to="/users">Users</Link>,
  },
  {
    key: '/accommodations',
    icon: (
      <Badge count={pendingAccommodations} size="small" offset={[4, -2]}>
        <FileProtectOutlined style={{ fontSize: '20px', color: 'inherit' }} />
      </Badge>
    ),
    label: <Link to="/accommodations">Accommodations</Link>,
  },
  {
    key: '/school-settings',
    icon: <SettingOutlined style={{ fontSize: '20px' }} />,
    label: <Link to="/school-settings">Settings</Link>,
  },
];

/**
 * Main layout component for the admin portal
 * Provides mobile-first navigation with drawer menu, emergency override controls,
 * and automatic redirect to setup wizard if school setup is incomplete
 *
 * @component
 * @param {Object} props
 * @param {Object} props.messageApi - Ant Design message API instance for notifications
 * @returns {JSX.Element} Admin portal layout with header, drawer navigation, and content area
 */
const MainLayout = ({ messageApi }) => {
  const logout = useAuthStore((state) => state.logout);
  const user = useAuthStore((state) => state.user);
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [feedbackModalVisible, setFeedbackModalVisible] = useState(false);
  const [, setCheckingSetup] = useState(true);

  // Fetch emergency override status
  const { data: overrideData } = useQuery({
    queryKey: ['emergencyOverride'],
    queryFn: async () => {
      const res = await api.get(`/admin/schools/${user.schoolMongoId}`);
      return { isActive: res.data.is_policy_override_active };
    },
    enabled: !!user?.schoolMongoId,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
  });

  // Fetch pending accommodations count for nav badge
  const { data: accommodationsData } = useQuery({
    queryKey: ['pending-accommodations-count'],
    queryFn: async () => {
      const res = await api.get('/accommodations/pending-count');
      return res.data;
    },
    enabled: !!user?.schoolId,
    staleTime: 60 * 1000,
    refetchInterval: 60000,
  });

  const pendingAccommodationsCount = accommodationsData?.count || 0;
  const menuItems = createMenuItems(pendingAccommodationsCount);

  // Toggle emergency override
  const overrideMutation = useMutation({
    mutationFn: (isActive) => api.put('/admin/actions/emergency-override', { isActive }),
    onSuccess: () => {
      messageApi.success('Emergency override status updated!');
      queryClient.invalidateQueries({ queryKey: ['emergencyOverride'] });
      queryClient.invalidateQueries({ queryKey: ['dashboardData'] });
    },
    onError: (error) =>
      messageApi.error(error.response?.data?.message || 'Failed to update override status.'),
  });

  // Check if setup is complete on mount
  useEffect(() => {
    checkSetupStatus();
  }, []);

  /**
   * Check if school setup wizard has been completed
   * Redirects to /setup if schedule_setup_completed is false
   */
  const checkSetupStatus = async () => {
    try {
      setCheckingSetup(true);

      if (!user?.schoolMongoId) {
        setCheckingSetup(false);
        return;
      }

      const response = await api.get(`/admin/schools/${user.schoolMongoId}`);
      const school = response.data;

      if (!school.schedule_setup_completed) {
        navigate('/setup', { replace: true });
      }
    } catch (error) {
      console.error('Error checking setup status:', error);
    } finally {
      setCheckingSetup(false);
    }
  };

  const menuContent = (
    <>
      <div
        style={{
          padding: '16px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '12px',
          }}
        >
          <div
            style={{
              fontSize: '20px',
              fontWeight: '700',
              color: 'white',
              letterSpacing: '0.5px',
            }}
          >
            Admin Portal
          </div>
          <Button
            type="text"
            icon={<CloseOutlined />}
            onClick={() => setDrawerVisible(false)}
            style={{
              color: 'white',
              fontSize: '16px',
              width: 32,
              height: 32,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          />
        </div>
        <Link
          to="/profile"
          onClick={() => setDrawerVisible(false)}
          style={{ textDecoration: 'none' }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '12px',
              background: 'rgba(59, 130, 246, 0.15)',
              borderRadius: '8px',
              border: '1px solid rgba(59, 130, 246, 0.3)',
              cursor: 'pointer',
              transition: 'all 0.2s',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(59, 130, 246, 0.25)';
              e.currentTarget.style.borderColor = 'rgba(59, 130, 246, 0.5)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(59, 130, 246, 0.15)';
              e.currentTarget.style.borderColor = 'rgba(59, 130, 246, 0.3)';
            }}
          >
            <UserOutlined style={{ fontSize: '18px', color: '#60a5fa' }} />
            <div style={{ flex: 1, color: 'white', fontSize: '14px' }}>
              <div style={{ fontWeight: 500 }}>
                {user?.firstName} {user?.lastName}
              </div>
              <div style={{ fontSize: '12px', color: 'rgba(255, 255, 255, 0.65)' }}>
                Administrator • Manage Profile
              </div>
            </div>
          </div>
        </Link>
      </div>
      <Menu
        theme="dark"
        mode="inline"
        selectedKeys={[location.pathname]}
        items={menuItems}
        style={{
          background: 'transparent',
          border: 'none',
          flex: 1,
          overflow: 'auto',
          paddingTop: '16px',
        }}
        inlineIndent={24}
      />
      <div
        style={{
          padding: '16px',
          borderTop: '1px solid rgba(255, 255, 255, 0.1)',
        }}
      >
        <div
          onClick={() => {
            setDrawerVisible(false);
            setFeedbackModalVisible(true);
          }}
          style={{
            padding: '8px 12px',
            marginBottom: '12px',
            borderRadius: '6px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            cursor: 'pointer',
            transition: 'background 0.2s',
            background: 'transparent',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent';
          }}
        >
          <MessageOutlined style={{ fontSize: '14px', color: 'rgba(255, 255, 255, 0.65)' }} />
          <span style={{ color: 'rgba(255, 255, 255, 0.85)', fontSize: '14px' }}>
            Help Center
          </span>
        </div>
        <Button
          icon={<LogoutOutlined />}
          onClick={() => {
            setDrawerVisible(false);
            logout();
          }}
          block
          size="large"
          style={{
            borderColor: 'rgba(59, 130, 246, 0.5)',
            color: 'white',
            background: 'rgba(59, 130, 246, 0.1)',
            height: '48px',
            fontSize: '16px',
          }}
        >
          Log Out
        </Button>
      </div>
    </>
  );

  const isOverrideActive = overrideData?.isActive || false;

  return (
    <Layout style={{ minHeight: '100vh', background: '#f5f7fa' }}>
      {/* Mobile Header */}
      <div
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 999,
          background: isOverrideActive
            ? 'linear-gradient(90deg, #dc2626 0%, #991b1b 100%)'
            : 'linear-gradient(90deg, #1e293b 0%, #0f172a 100%)',
          padding: '12px 16px',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          transition: 'background 0.3s ease',
        }}
      >
        <Button
          type="text"
          icon={<MenuOutlined />}
          onClick={() => setDrawerVisible(true)}
          style={{
            color: 'white',
            fontSize: '20px',
            width: 48,
            height: 48,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        />

        {/* Emergency Override Toggle */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flex: 1,
          }}
        >
          <Tooltip
            title={
              isOverrideActive
                ? 'All app policies are disabled. Click to restore policies.'
                : 'Emergency Override: Disable all app policies instantly'
            }
          >
            <Popconfirm
              title={isOverrideActive ? 'Deactivate Emergency Override?' : 'Activate Emergency Override?'}
              description={
                isOverrideActive
                  ? 'This will restore all app policies for all students.'
                  : <span>This will disable all app policies for <strong>ALL students</strong>. <strong style={{ color: '#ff4d4f' }}>Use only in emergencies.</strong></span>
              }
              onConfirm={() => overrideMutation.mutate(!isOverrideActive)}
              okText={isOverrideActive ? 'Deactivate' : 'Activate'}
              cancelText="Cancel"
              okButtonProps={isOverrideActive ? {} : { danger: true }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  background: isOverrideActive
                    ? 'rgba(251, 191, 36, 0.2)'
                    : 'rgba(255, 255, 255, 0.1)',
                  border: isOverrideActive
                    ? '2px solid #fbbf24'
                    : '2px solid rgba(255, 255, 255, 0.2)',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  if (!isOverrideActive) {
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.15)';
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.3)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isOverrideActive) {
                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)';
                    e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.2)';
                  }
                }}
              >
                <WarningOutlined
                  style={{
                    fontSize: '18px',
                    color: isOverrideActive ? '#fbbf24' : 'white',
                  }}
                />
                <div style={{ flex: 1, color: 'white' }}>
                  <div
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      lineHeight: 1.2,
                    }}
                  >
                    {isOverrideActive ? 'OVERRIDE ACTIVE' : 'Emergency Override'}
                  </div>
                  {!isOverrideActive && (
                    <div
                      style={{
                        fontSize: '10px',
                        opacity: 0.8,
                        lineHeight: 1.2,
                      }}
                    >
                      Click to activate
                    </div>
                  )}
                </div>
                <Switch
                  checked={isOverrideActive}
                  loading={overrideMutation.isPending}
                  style={{
                    backgroundColor: isOverrideActive ? '#fbbf24' : undefined,
                    pointerEvents: 'none',
                  }}
                />
              </div>
            </Popconfirm>
          </Tooltip>
        </div>

        {/* Home Button — far right */}
        <Tooltip title="Command Center">
          <Button
            type="text"
            icon={<HomeOutlined />}
            onClick={() => navigate('/dashboard')}
            style={{
              color: 'white',
              fontSize: '20px',
              width: 48,
              height: 48,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          />
        </Tooltip>
      </div>

      {/* Mobile Drawer Navigation */}
      <Drawer
        placement="left"
        onClose={() => setDrawerVisible(false)}
        open={drawerVisible}
        closable={false}
        styles={{
          body: {
            padding: 0,
            background: 'linear-gradient(180deg, #1e293b 0%, #0f172a 100%)',
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
          },
        }}
        width={280}
      >
        {menuContent}
      </Drawer>

      <Content
        style={{
          padding: '16px',
          minHeight: 'calc(100vh - 72px)',
        }}
      >
        <div
          style={{
            background: '#fff',
            borderRadius: '12px',
            padding: '20px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
            minHeight: '100%',
          }}
        >
          <Outlet context={messageApi} />
        </div>
      </Content>

      {/* Dev Menu - Only visible in development mode */}
      <DevMenu />

      {/* Feedback Modal */}
      <FeedbackModal
        visible={feedbackModalVisible}
        onClose={() => setFeedbackModalVisible(false)}
      />
    </Layout>
  );
};

export default MainLayout;
