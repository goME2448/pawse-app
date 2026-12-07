/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file CreateExceptionModal.jsx
 * @description Modal for creating policy exceptions (allow apps/categories for class)
 * @module portal/components/shared/CreateExceptionModal
 */

import React, { useState, useEffect } from 'react';
import { Modal, Form, Select, Radio, Space, Alert, Divider, Checkbox } from 'antd';
import { ClockCircleOutlined, TeamOutlined, InfoCircleOutlined } from '@ant-design/icons';
import {
  POLICY_CATEGORIES_WITH_EXAMPLES,
  POLICY_APP_KEYS,
  POLICY_APP_KEYS_MUSIC,
  addMusicApps,
} from '../../config/policyItems';

const { Option } = Select;

/**
 * Modal for creating policy exceptions during class periods
 * Supports two exception types:
 * - allow_all: Unrestricted access for entire class
 * - allow_specific: Allow selected categories/apps for entire class
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.visible - Whether modal is visible
 * @param {Function} props.onCancel - Cancel callback
 * @param {Function} props.onSubmit - Submit callback with form values
 * @param {Array} props.students - Array of student objects in class
 * @param {string} props.periodEndTime - Period end time (HH:mm) for duration calculation
 * @param {boolean} [props.loading=false] - Loading state for submit button
 * @param {Object} [props.currentPolicy=null] - Currently active policy with rules
 * @returns {JSX.Element} Exception creation modal
 */
const CreateExceptionModal = ({
  visible,
  onCancel,
  onSubmit,
  students = [],
  periodEndTime,
  loading = false,
  currentPolicy = null,
  teacherPermissions = null,
}) => {
  const [form] = Form.useForm();
  const [exceptionType, setExceptionType] = useState('allow_all');
  const [currentTime, setCurrentTime] = useState(new Date());
  const [allowMusicApps, setAllowMusicApps] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [selectedApps, setSelectedApps] = useState([]);

  // Check if at least one item is selected (for dynamic warning display)
  const hasAnySelection = selectedCategories.length > 0 || selectedApps.length > 0 || allowMusicApps;

  // Parse current policy to show what's already allowed/blocked
  const currentPolicyInfo = React.useMemo(() => {
    if (!currentPolicy?.rules) return null;

    const explicitlyAllowedCategories = currentPolicy.rules.allow?.categoryKeys || [];
    const explicitlyAllowedApps = currentPolicy.rules.allow?.appKeys || [];
    const explicitlyBlockedCategories = currentPolicy.rules.block?.categoryKeys || [];
    const explicitlyBlockedApps = currentPolicy.rules.block?.appKeys || [];
    const mode = currentPolicy.mode;

    // Determine effective blocked/allowed based on policy mode
    // block_all_except: everything blocked EXCEPT what's in allow list
    // allow_all_except: everything allowed EXCEPT what's in block list
    const isBlockAllMode = mode === 'block_all' || mode === 'block_all_except';

    // For block_all mode: allowed = explicit allow list, blocked = everything else
    // For allow_all mode: blocked = explicit block list, allowed = everything else
    const allCategoryKeys = POLICY_CATEGORIES_WITH_EXAMPLES.map(c => c.key);
    const allAppKeys = POLICY_APP_KEYS;

    let blockedCategories, allowedCategories, blockedApps, allowedApps;

    if (isBlockAllMode) {
      allowedCategories = explicitlyAllowedCategories;
      blockedCategories = allCategoryKeys.filter(k => !explicitlyAllowedCategories.includes(k));
      allowedApps = explicitlyAllowedApps;
      blockedApps = allAppKeys.filter(k => !explicitlyAllowedApps.includes(k));
    } else {
      blockedCategories = explicitlyBlockedCategories;
      allowedCategories = allCategoryKeys.filter(k => !explicitlyBlockedCategories.includes(k));
      blockedApps = explicitlyBlockedApps;
      allowedApps = allAppKeys.filter(k => !explicitlyBlockedApps.includes(k));
    }

    // Check if music apps are already allowed
    const musicAppsAllowed = POLICY_APP_KEYS_MUSIC.some(app => allowedApps.includes(app));

    return {
      allowedCategories,
      allowedApps,
      blockedCategories,
      blockedApps,
      musicAppsAllowed,
      policyName: currentPolicy.name,
      policyMode: mode,
    };
  }, [currentPolicy]);

  const fullAccessDisabled = teacherPermissions?.teacher_allow_full_access_exceptions === false;
  const adminAllowedApps = fullAccessDisabled ? (teacherPermissions?.teacher_exception_allowed_apps ?? []) : null;
  const adminAllowedCategories = fullAccessDisabled ? (teacherPermissions?.teacher_exception_allowed_categories ?? []) : null;
  const adminAllowsMusicApps = fullAccessDisabled ? (teacherPermissions?.teacher_exception_allow_music_apps ?? false) : null;

  // Compute which pickers have visible options (respects both policy blocks and admin allowlist)
  const visibleCategories = POLICY_CATEGORIES_WITH_EXAMPLES
    .filter((cat) => currentPolicyInfo?.blockedCategories?.includes(cat.key))
    .filter((cat) => !fullAccessDisabled || (adminAllowedCategories && adminAllowedCategories.includes(cat.key)));
  const visibleApps = POLICY_APP_KEYS
    .filter((app) => currentPolicyInfo?.blockedApps?.includes(app))
    .filter((app) => !fullAccessDisabled || (adminAllowedApps && adminAllowedApps.includes(app)));
  const showMusicApps = !currentPolicyInfo?.musicAppsAllowed && (!fullAccessDisabled || adminAllowsMusicApps);

  useEffect(() => {
    if (visible) {
      form.resetFields();
      const defaultType = fullAccessDisabled ? 'allow_specific' : 'allow_all';
      setExceptionType(defaultType);
      setAllowMusicApps(false);
      setSelectedCategories([]);
      setSelectedApps([]);
      setCurrentTime(new Date()); // Refresh time for accurate duration options
      if (students.length > 0) {
        form.setFieldsValue({
          exceptionType: defaultType,
          studentIds: students.map((s) => s._id),
        });
      }
    }
  }, [visible, students, form, fullAccessDisabled]);

  // Update current time every minute when modal is visible
  useEffect(() => {
    if (!visible) return;

    // Also refresh immediately when modal opens
    setCurrentTime(new Date());

    const interval = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);

    return () => clearInterval(interval);
  }, [visible]);

  const handleOk = () => {
    form.validateFields().then((values) => {
      if (values.exceptionType === 'allow_specific') {
        const hasCategories = values.allowedCategories && values.allowedCategories.length > 0;
        const hasApps = values.allowedApps && values.allowedApps.length > 0;
        const hasMusicApps = allowMusicApps;

        if (!hasCategories && !hasApps && !hasMusicApps) {
          form.setFields([
            {
              name: 'allowedCategories',
              errors: ['Please select at least one category, app, or enable music apps'],
            },
          ]);
          return;
        }

        // Add music apps to the allowed apps list if checkbox is checked
        if (allowMusicApps) {
          values.allowedApps = addMusicApps(values.allowedApps || []);
        }
      }
      onSubmit(values);
    });
  };

  const handleCancel = () => {
    form.resetFields();
    setExceptionType('allow_all');
    setAllowMusicApps(false);
    setSelectedCategories([]);
    setSelectedApps([]);
    onCancel();
  };

  const handleExceptionTypeChange = (e) => {
    const newType = e.target.value;
    setExceptionType(newType);
    // All students always included for class-wide exceptions
    form.setFieldsValue({
      studentIds: students.map((s) => s._id),
    });
  };

  /**
   * Generate duration options based on remaining period time
   * @returns {Array<{label: string, value: number|string}>}
   */
  const getDurationOptions = () => {
    const options = [];
    let maxMinutes = 120;

    if (periodEndTime) {
      const [endHours, endMinutes] = periodEndTime.split(':').map(Number);
      const now = currentTime;
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const endTime = new Date(today.getTime());
      endTime.setHours(endHours, endMinutes, 0, 0);

      const remainingMs = endTime - now;
      const remainingMinutes = Math.floor(remainingMs / 60000);

      if (remainingMinutes < 15) {
        return [{ label: 'Until end of period', value: 'rest_of_period' }];
      }

      maxMinutes = remainingMinutes;
    }

    for (let mins = 15; mins <= Math.min(maxMinutes, 120); mins += 15) {
      options.push({ label: `${mins} minutes`, value: mins });
    }

    options.push({ label: 'Until end of period', value: 'rest_of_period' });

    return options;
  };

  return (
    <Modal
      title={
        <Space>
          <TeamOutlined />
          Create Exception
        </Space>
      }
      open={visible}
      onOk={handleOk}
      onCancel={handleCancel}
      confirmLoading={loading}
      width={650}
      okText="Grant Exception"
      okButtonProps={{
        style: {
          backgroundColor: '#f59e0b',
          borderColor: '#f59e0b',
          color: 'white',
          fontWeight: 500,
        },
      }}
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{
          exceptionType: 'allow_all',
          studentIds: students.map((s) => s._id),
        }}
      >
        <Alert
          message={`Class-wide exception (${students.length} students)`}
          description="Exception will be granted to all students in the class"
          type="info"
          showIcon
          icon={<TeamOutlined />}
          style={{ marginBottom: 20 }}
        />

        <Form.Item name="exceptionType" label="Exception Type" rules={[{ required: true }]}>
          <Radio.Group onChange={handleExceptionTypeChange} style={{ width: '100%' }}>
            <Space direction="vertical" style={{ width: '100%' }}>
              <Radio value="allow_all" style={{ width: '100%' }} disabled={fullAccessDisabled}>
                <Space direction="vertical" size={0}>
                  <span style={{ fontWeight: 500 }}>Allow All Apps & Categories</span>
                  <span style={{ fontSize: '12px', color: '#8c8c8c' }}>
                    {fullAccessDisabled
                      ? 'Disabled by school administrator'
                      : 'Unrestricted access to all apps (entire class)'}
                  </span>
                </Space>
              </Radio>
              <Radio value="allow_specific" style={{ width: '100%' }}>
                <Space direction="vertical" size={0}>
                  <span style={{ fontWeight: 500 }}>Allow Specific Apps/Categories</span>
                  <span style={{ fontSize: '12px', color: '#8c8c8c' }}>
                    Choose specific apps and categories (entire class)
                  </span>
                </Space>
              </Radio>
            </Space>
          </Radio.Group>
        </Form.Item>

        <Form.Item
            name="duration"
            label="Duration"
            rules={[{ required: true, message: 'Please select a duration' }]}
          >
            <Select placeholder="Select duration" size="large" suffixIcon={<ClockCircleOutlined />}>
              {getDurationOptions().map((option) => (
                <Option key={option.value} value={option.value}>
                  {option.label}
                </Option>
              ))}
            </Select>
          </Form.Item>

        {exceptionType === 'allow_specific' && (
          <>
            {visibleCategories.length > 0 && (
              <Form.Item
                name="allowedCategories"
                label={<span style={{ fontWeight: 500 }}>Allow Categories</span>}
              >
                <Select
                  mode="multiple"
                  placeholder="Select blocked categories to temporarily allow"
                  size="large"
                  showSearch
                  onChange={(values) => setSelectedCategories(values || [])}
                  filterOption={(input, option) => option.label.toLowerCase().includes(input.toLowerCase())}
                  options={visibleCategories.map((cat) => {
                    const match = cat.label.match(/^(.+?)\s*(\(.+\))$/);
                    const categoryName = match ? match[1] : cat.label;
                    const examples = match ? match[2] : '';
                    return {
                      value: cat.key,
                      label: `${categoryName} ${examples}`,
                    };
                  })}
                />
              </Form.Item>
            )}

            {visibleApps.length > 0 && (
              <Form.Item
                name="allowedApps"
                label={<span style={{ fontWeight: 500 }}>Allow Apps</span>}
              >
                <Select
                  mode="multiple"
                  placeholder="Select blocked apps to temporarily allow"
                  size="large"
                  showSearch
                  onChange={(values) => setSelectedApps(values || [])}
                  filterOption={(input, option) => option.label.toLowerCase().includes(input.toLowerCase())}
                  options={visibleApps.map((app) => ({
                    value: app,
                    label: app,
                  }))}
                />
              </Form.Item>
            )}

            {showMusicApps && (
              <>
                <Divider style={{ margin: '12px 0' }} />
                <Checkbox
                  checked={allowMusicApps}
                  onChange={(e) => setAllowMusicApps(e.target.checked)}
                  style={{ marginBottom: 16 }}
                >
                  <Space direction="vertical" size={0}>
                    <span><strong>Allow Music Apps</strong></span>
                    <span style={{ color: '#8c8c8c', fontSize: 12 }}>
                      Spotify, Apple Music, YouTube Music, and other streaming apps
                    </span>
                  </Space>
                </Checkbox>
              </>
            )}

            {!hasAnySelection && (
              <Alert
                message="Select at least one item to temporarily allow"
                type="warning"
                showIcon
                style={{ marginBottom: 16 }}
              />
            )}
          </>
        )}
      </Form>
    </Modal>
  );
};

export default CreateExceptionModal;
