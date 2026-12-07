/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TeacherLayout.jsx
 * @description Teacher portal layout with mobile-first navigation drawer and emergency override toggle
 * @module portal/layouts/TeacherLayout
 */

import React, { useState, useMemo, useRef } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { Layout, Menu, Button, Drawer, Switch, Popconfirm, Tooltip, Modal, Select, Spin } from 'antd';
import { useAuthStore } from '../store/authStore';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';
import {
  DashboardOutlined,
  TeamOutlined,
  LogoutOutlined,
  MenuOutlined,
  UserOutlined,
  CloseOutlined,
  IdcardOutlined,
  SafetyOutlined,
  WarningOutlined,
  HomeOutlined,
  MessageOutlined,
  PrinterOutlined,
} from '@ant-design/icons';
import FeedbackModal from '../components/shared/FeedbackModal';
import PrintableRoster from '../components/shared/PrintableRoster';
import { exportRosterToPDF, generateRosterFilename } from '../utils/pdfExport';

const { Content } = Layout;

/**
 * Build teacher portal navigation menu items
 * Filters out "My Policies" if custom policies are disabled by admin
 *
 * @param {Object} teacherPermissions - Permission settings from school
 * @returns {Array<{key: string, icon: JSX.Element, label: JSX.Element}>}
 */
const buildMenuItems = (teacherPermissions) => {
  const items = [
    {
      key: '/teacher/dashboard',
      icon: <DashboardOutlined style={{ fontSize: '20px' }} />,
      label: <Link to="/teacher/dashboard">Dashboard</Link>,
    },
  ];

  if (teacherPermissions?.teacher_allow_custom_policies !== false) {
    items.push({
      key: '/teacher/policies',
      icon: <SafetyOutlined style={{ fontSize: '20px' }} />,
      label: <Link to="/teacher/policies">My Policies</Link>,
    });
  }

  return items;
};

/**
 * Layout component for the teacher portal
 * Provides mobile-first navigation with drawer menu and emergency override controls
 *
 * @component
 * @param {Object} props
 * @param {Object} props.messageApi - Ant Design message API instance for notifications
 * @returns {JSX.Element} Teacher portal layout with header, drawer navigation, and content area
 */
const TeacherLayout = ({ messageApi }) => {
  const logout = useAuthStore((state) => state.logout);
  const user = useAuthStore((state) => state.user);
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [feedbackModalVisible, setFeedbackModalVisible] = useState(false);
  const [printModalVisible, setPrintModalVisible] = useState(false);
  const [selectedClassForPrint, setSelectedClassForPrint] = useState(null);
  const [printRosterData, setPrintRosterData] = useState(null);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const printableRef = useRef(null);

  // Fetch emergency override status from teacher dashboard
  const { data: dashboardData } = useQuery({
    queryKey: ['teacher-dashboard'],
    queryFn: async () => {
      const res = await api.get('/teacher/dashboard-data');
      return res.data;
    },
    enabled: !!user?.schoolMongoId,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
  });

  // Fetch teacher permission settings from school
  const { data: teacherPermissions } = useQuery({
    queryKey: ['teacher-permissions'],
    queryFn: async () => {
      const res = await api.get('/teacher/school-permissions');
      return res.data;
    },
    enabled: !!user?.schoolMongoId,
    staleTime: 10 * 60 * 1000,
  });

  const menuItems = useMemo(() => buildMenuItems(teacherPermissions), [teacherPermissions]);

  // Toggle emergency override
  const overrideMutation = useMutation({
    mutationFn: (isActive) => api.put('/admin/actions/emergency-override', { isActive }),
    onSuccess: () => {
      messageApi.success('Emergency override status updated!');
      queryClient.invalidateQueries({ queryKey: ['teacher-dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['emergencyOverride'] });
    },
    onError: (error) =>
      messageApi.error(error.response?.data?.message || 'Failed to update override status.'),
  });

  // Fetch classes for print modal
  const { data: classesData } = useQuery({
    queryKey: ['teacher-classes'],
    queryFn: () => api.get('/teacher/classes').then(res => res.data),
    enabled: printModalVisible,
  });

  const handleSelectClassForPrint = async (classId) => {
    setSelectedClassForPrint(classId);
    setLoadingRoster(true);
    try {
      const res = await api.get(`/teacher/classes/${classId}/roster/print`);
      setPrintRosterData(res.data);
    } catch (error) {
      messageApi.error('Failed to load roster');
    } finally {
      setLoadingRoster(false);
    }
  };

  const handlePrintPdf = async () => {
    if (!printableRef.current || !printRosterData) return;
    setGeneratingPdf(true);
    try {
      messageApi.loading({ content: 'Generating PDF...', key: 'pdf' });
      const filename = generateRosterFilename(printRosterData.className || 'class');
      await exportRosterToPDF(printableRef.current, filename);
      messageApi.success({ content: 'PDF downloaded successfully', key: 'pdf' });
    } catch (error) {
      messageApi.error({ content: 'Failed to generate PDF: ' + error.message, key: 'pdf' });
    } finally {
      setGeneratingPdf(false);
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
            Teacher Portal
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
          to="/teacher/profile"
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
                Teacher • Manage Profile
              </div>
            </div>
          </div>
        </Link>
        <div
          onClick={() => {
            setDrawerVisible(false);
            setPrintModalVisible(true);
            setSelectedClassForPrint(null);
            setPrintRosterData(null);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 12px',
            marginTop: '8px',
            borderRadius: '8px',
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
          <PrinterOutlined style={{ fontSize: '16px', color: 'rgba(255, 255, 255, 0.65)' }} />
          <span style={{ color: 'rgba(255, 255, 255, 0.85)', fontSize: '13px' }}>
            Print Onboarding Codes
          </span>
        </div>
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

  const isOverrideActive = dashboardData?.emergencyOverrideActive || false;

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
                ? 'All app policies are disabled. Tap to restore policies.'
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
                      Click or tap to activate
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

        {/* Home Button */}
        <Tooltip title="Go to Dashboard">
          <Button
            type="text"
            icon={<HomeOutlined />}
            onClick={() => navigate('/teacher/dashboard')}
            style={{
              color: 'white',
              fontSize: '20px',
              width: 48,
              height: 48,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              background:
                location.pathname === '/teacher/dashboard'
                  ? 'rgba(255, 255, 255, 0.15)'
                  : 'transparent',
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
          <Outlet context={{ messageApi, teacherPermissions }} />
        </div>
      </Content>

      {/* Print Onboarding Codes Modal */}
      <Modal
        title="Print Onboarding Codes"
        open={printModalVisible}
        onCancel={() => { setPrintModalVisible(false); setSelectedClassForPrint(null); setPrintRosterData(null); }}
        footer={printRosterData ? [
          <Button key="cancel" onClick={() => setPrintModalVisible(false)}>Cancel</Button>,
          <Button key="print" type="primary" icon={<PrinterOutlined />} onClick={handlePrintPdf} loading={generatingPdf}>
            Download PDF
          </Button>,
        ] : null}
      >
        <Select
          placeholder="Select a class"
          style={{ width: '100%', marginBottom: 16 }}
          value={selectedClassForPrint}
          onChange={handleSelectClassForPrint}
          loading={!classesData}
        >
          {(classesData?.classes || []).map(c => (
            <Select.Option key={c._id} value={c._id}>{c.name}</Select.Option>
          ))}
        </Select>
        {loadingRoster && <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>}
        {printRosterData && !loadingRoster && (
          <div style={{ fontSize: 13, color: '#8c8c8c' }}>
            {printRosterData.students?.length || 0} students ready. Click Download PDF to generate onboarding codes.
          </div>
        )}
        {/* Hidden PrintableRoster for PDF capture — must be 816px (8.5" at 96 DPI) */}
        {printRosterData && (
          <div ref={printableRef} className="pdf-capture-container" style={{ position: 'absolute', left: '-9999px', top: 0, width: '816px' }}>
            <PrintableRoster rosterData={printRosterData} />
          </div>
        )}
      </Modal>

      {/* Feedback Modal */}
      <FeedbackModal
        visible={feedbackModalVisible}
        onClose={() => setFeedbackModalVisible(false)}
      />
    </Layout>
  );
};

export default TeacherLayout;
