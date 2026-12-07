/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SuperAdminLayout.jsx
 * @description Super admin portal layout with mobile-first drawer navigation for multi-tenant management
 * @module portal/layouts/SuperAdminLayout
 */

import React, { useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { Layout, Menu, Button, Drawer } from 'antd';
import { useAuthStore } from '../store/authStore';
import {
  LogoutOutlined,
  BankOutlined,
  UsergroupAddOutlined,
  DashboardOutlined,
  MenuOutlined,
  CloseOutlined,
  HomeOutlined,
} from '@ant-design/icons';

const { Content } = Layout;

/**
 * Super admin portal navigation menu items
 * Provides access to district, school, and admin management
 * @type {Array<{key: string, icon: JSX.Element, label: JSX.Element}>}
 */
const menuItems = [
  {
    key: '/super-admin/dashboard',
    icon: <DashboardOutlined style={{ fontSize: '20px' }} />,
    label: <Link to="/super-admin/dashboard">Dashboard</Link>,
  },
  {
    key: '/super-admin/schools',
    icon: <BankOutlined style={{ fontSize: '20px' }} />,
    label: <Link to="/super-admin/schools">Schools</Link>,
  },
  {
    key: '/super-admin/admins',
    icon: <UsergroupAddOutlined style={{ fontSize: '20px' }} />,
    label: <Link to="/super-admin/admins">School Admins</Link>,
  },
];

/**
 * Layout component for the super admin portal
 * Mobile-first design with drawer navigation matching admin/teacher layouts
 *
 * @component
 * @param {Object} props
 * @param {Object} props.messageApi - Ant Design message API instance for notifications
 * @returns {JSX.Element} Super admin portal layout with header, drawer navigation, and content area
 */
const SuperAdminLayout = ({ messageApi }) => {
  const logout = useAuthStore((state) => state.logout);
  const location = useLocation();
  const navigate = useNavigate();
  const [drawerVisible, setDrawerVisible] = useState(false);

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
            Super Admin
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
      </div>
      <Menu
        theme="dark"
        mode="inline"
        selectedKeys={[location.pathname]}
        items={menuItems}
        onClick={() => setDrawerVisible(false)}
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

  return (
    <Layout style={{ minHeight: '100vh', background: '#f5f7fa' }}>
      {/* Sticky Header */}
      <div
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 999,
          background: 'linear-gradient(90deg, #1e293b 0%, #0f172a 100%)',
          padding: '12px 16px',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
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
        <div style={{ flex: 1, color: 'white', fontSize: '16px', fontWeight: 600 }}>
          Super Admin
        </div>
        <Button
          type="text"
          icon={<HomeOutlined />}
          onClick={() => navigate('/super-admin/dashboard')}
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
      </div>

      {/* Drawer Navigation */}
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
    </Layout>
  );
};

export default SuperAdminLayout;
