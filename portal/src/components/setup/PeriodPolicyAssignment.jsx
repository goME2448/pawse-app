/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PeriodPolicyAssignment.jsx
 * @description Two-panel drag-drop interface for assigning policies
 *              to bell schedule periods
 * @module portal/components/setup/PeriodPolicyAssignment
 */

import { useState, useEffect, useMemo } from 'react';
import { Row, Col, Card, Space, Typography, Tag, Empty, Spin, Alert, message, Button, Form, Input, Select, Checkbox, Tooltip, Collapse, Popconfirm } from 'antd';
import { ClockCircleOutlined, LockOutlined, CheckCircleOutlined, AlertOutlined, HolderOutlined, AppstoreOutlined, PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, ThunderboltOutlined, StarFilled, InfoCircleOutlined } from '@ant-design/icons';
import api from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import PolicyEditor from '../admin/policies/PolicyEditor';
import styles from './PeriodPolicyAssignment.module.css';

const { Title, Text } = Typography;

/**
 * Period Policy Assignment Component - Drag & Drop Interface
 *
 * Two-panel layout:
 * LEFT: Policy library showing available policies
 * RIGHT: Periods grouped by bell schedule where policies are assigned
 */
function PeriodPolicyAssignment({ hideHelp = false }) {
  const { user } = useAuthStore();
  const schoolId = user?.schoolId;
  const [periods, setPeriods] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [bellSchedules, setBellSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [assignments, setAssignments] = useState({});
  const [showTip, setShowTip] = useState(!hideHelp);
  const [saving, setSaving] = useState(false);

  // Drag & drop state
  const [draggedPolicy, setDraggedPolicy] = useState(null);
  const [dragOverPeriod, setDragOverPeriod] = useState(null);
  const [selectedPolicy, setSelectedPolicy] = useState(null);

  // Policy editor state
  const [isEditorVisible, setIsEditorVisible] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState(null);
  const [creatingPolicy, setCreatingPolicy] = useState(false);
  const [form] = Form.useForm();

  // Filter/search state
  const [searchText, setSearchText] = useState('');
  const [filterType, setFilterType] = useState('all'); // 'all', 'instructional', 'non-instructional'
  const [showUnassignedOnly, setShowUnassignedOnly] = useState(false);

  // Bulk assign state
  const [bulkAssigning, setBulkAssigning] = useState(false);

  useEffect(() => {
    if (schoolId) {
      fetchData();
    }
  }, [schoolId]);

  const fetchData = async () => {
    try {
      setLoading(true);

      // Fetch periods, policies, and bell schedules
      const [periodsRes, policiesRes, schedulesRes] = await Promise.all([
        api.get('/admin/periods/with-policies'),
        api.get(`/admin/policies/schools/${schoolId}/policies`),
        api.get('/admin/setup/data')
      ]);

      // Filter to only manual periods
      const manualPeriods = periodsRes.data.filter(
        period => period.is_manual_override || !period.is_edlink_managed
      );

      setPeriods(manualPeriods);
      setPolicies(policiesRes.data);
      setBellSchedules(schedulesRes.data.data?.bellSchedules || []);

      // Pre-populate assignments from existing period policies
      const existingAssignments = {};
      manualPeriods.forEach((period) => {
        if (period.policy_id?._id) {
          existingAssignments[period._id] = period.policy_id._id;
        }
      });
      setAssignments(existingAssignments);

    } catch (err) {
      console.error('Error fetching data:', err);
      setError('Failed to load periods and policies. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Get all period IDs that share the same name (for grouped updates)
  const getPeriodsWithSameName = (periodId) => {
    const targetPeriod = periods.find(p => p._id === periodId);
    if (!targetPeriod) return [periodId];
    return periods
      .filter(p => p.name === targetPeriod.name && p.type === targetPeriod.type)
      .map(p => p._id);
  };

  const handleAssignmentChange = async (periodId, policyId) => {
    setSaving(true);
    try {
      // Get all periods with the same name (grouped periods should all have same policy)
      const periodIds = getPeriodsWithSameName(periodId);

      if (policyId) {
        // Assign policy to all periods with same name
        await Promise.all(periodIds.map(id =>
          api.put(`/admin/periods/${id}/policy`, { policy_id: policyId })
        ));
        setAssignments(prev => {
          const newAssignments = { ...prev };
          periodIds.forEach(id => { newAssignments[id] = policyId; });
          return newAssignments;
        });
      } else {
        // Unassign policy from all periods with same name
        await Promise.all(periodIds.map(id =>
          api.delete(`/admin/periods/${id}/policy`)
        ));
        setAssignments(prev => {
          const newAssignments = { ...prev };
          periodIds.forEach(id => { delete newAssignments[id]; });
          return newAssignments;
        });
      }

      // Refresh periods to get updated data
      const periodsRes = await api.get('/admin/periods/with-policies');
      const manualPeriods = periodsRes.data.filter(
        period => period.is_manual_override || !period.is_edlink_managed
      );
      setPeriods(manualPeriods);
    } catch (err) {
      console.error('Error updating policy assignment:', err);
      message.error(err.response?.data?.message || 'Failed to update policy assignment');
    } finally {
      setSaving(false);
    }
  };

  // Drag and drop handlers
  const handleDragStart = (policy) => {
    setDraggedPolicy(policy);
  };

  const handleDragOver = (e, periodId) => {
    e.preventDefault();
    setDragOverPeriod(periodId);
  };

  const handleDragLeave = () => {
    setDragOverPeriod(null);
  };

  const handleDrop = async (e, period) => {
    e.preventDefault();
    if (draggedPolicy) {
      await handleAssignmentChange(period._id, draggedPolicy._id);
      message.success(`Assigned ${draggedPolicy.name} to ${period.name}`);
      setDraggedPolicy(null);
    }
    setDragOverPeriod(null);
  };

  const handleDragEnd = () => {
    setDraggedPolicy(null);
    setDragOverPeriod(null);
  };

  const handlePolicyClick = (policy) => {
    // Toggle selection
    if (selectedPolicy?._id === policy._id) {
      setSelectedPolicy(null);
    } else {
      setSelectedPolicy(policy);
    }
  };

  const handlePeriodClick = async (period) => {
    if (selectedPolicy) {
      try {
        await handleAssignmentChange(period._id, selectedPolicy._id);
        message.success(`Assigned ${selectedPolicy.name} to ${period.name}`);
        // Keep policy selected for multiple assignments - user can click policy again to deselect
      } catch (err) {
        console.error('Error in handlePeriodClick:', err);
      }
    }
  };

  const handleUnassign = async (e, periodId) => {
    e.stopPropagation();
    await handleAssignmentChange(periodId, null);
    message.success('Policy unassigned successfully');
  };

  // Policy creation/editing handlers
  const handleCreatePolicy = () => {
    setEditingPolicy(null);
    setIsEditorVisible(true);
  };

  const handleEditPolicy = (policy) => {
    setEditingPolicy(policy);
    setIsEditorVisible(true);
  };

  const handleEditorOk = async (policyData) => {
    setCreatingPolicy(true);
    try {
      if (editingPolicy) {
        // Update existing policy
        await api.put(`/admin/policies/schools/${schoolId}/policies/${editingPolicy.policy_id}`, policyData);
        message.success('Policy updated successfully!');
      } else {
        // Create new policy
        await api.post(`/admin/policies/schools/${schoolId}/policies`, policyData);
        message.success('Policy created successfully!');
      }

      // Refresh policies list
      const policiesRes = await api.get(`/admin/policies/schools/${schoolId}/policies`);
      setPolicies(policiesRes.data);

      setIsEditorVisible(false);
      setEditingPolicy(null);
      form.resetFields();
    } catch (err) {
      console.error('Error saving policy:', err);
      message.error(err.response?.data?.message || 'Failed to save policy');
    } finally {
      setCreatingPolicy(false);
    }
  };

  const handleEditorCancel = () => {
    setIsEditorVisible(false);
    setEditingPolicy(null);
    form.resetFields();
  };

  const handleDeletePolicy = async (policy) => {
    try {
      await api.delete(`/admin/policies/schools/${schoolId}/policies/${policy.policy_id}`);
      message.success(`Policy "${policy.name}" deleted successfully!`);

      // Refresh policies list
      const policiesRes = await api.get(`/admin/policies/schools/${schoolId}/policies`);
      setPolicies(policiesRes.data);

      // Refresh periods to clear any assignments to the deleted policy
      const periodsRes = await api.get('/admin/periods/with-policies');
      const manualPeriods = periodsRes.data.filter(
        period => period.is_manual_override || !period.is_edlink_managed
      );
      setPeriods(manualPeriods);

      // Update assignments state
      const existingAssignments = {};
      manualPeriods.forEach((period) => {
        if (period.policy_id?._id) {
          existingAssignments[period._id] = period.policy_id._id;
        }
      });
      setAssignments(existingAssignments);
    } catch (err) {
      console.error('Error deleting policy:', err);
      message.error(err.response?.data?.message || 'Failed to delete policy');
    }
  };

  // Bulk assign a policy to all periods
  const handleBulkAssign = async (policyId, includeNonInstructional = false) => {
    setBulkAssigning(true);
    try {
      const response = await api.put('/admin/periods/bulk-assign-policy', {
        policy_id: policyId,
        include_non_instructional: includeNonInstructional
      });

      message.success(response.data.message || 'Policy assigned to all periods');

      // Refresh data
      await fetchData();
    } catch (err) {
      console.error('Error bulk assigning policy:', err);
      message.error(err.response?.data?.message || 'Failed to bulk assign policy');
    } finally {
      setBulkAssigning(false);
    }
  };

  // Clear all policy assignments
  const handleClearAllAssignments = async () => {
    setBulkAssigning(true);
    try {
      // Get all periods with assignments and clear them
      const periodsWithAssignments = periods.filter(p => assignments[p._id]);

      for (const period of periodsWithAssignments) {
        await api.delete(`/admin/periods/${period._id}/policy`);
      }

      message.success(`Cleared policy assignments from ${periodsWithAssignments.length} periods`);

      // Refresh data
      await fetchData();
    } catch (err) {
      console.error('Error clearing assignments:', err);
      message.error(err.response?.data?.message || 'Failed to clear assignments');
    } finally {
      setBulkAssigning(false);
    }
  };

  // Get the color for a schedule based on its name
  const getScheduleColor = (scheduleName) => {
    const nameLower = scheduleName.toLowerCase();

    const colorMap = {
      'red': '#ff4d4f',
      'black': '#434343',
      'blue': '#1890ff',
      'green': '#52c41a',
      'orange': '#fa8c16',
      'purple': '#722ed1',
      'pink': '#eb2f96',
      'cyan': '#13c2c2',
      'yellow': '#faad14',
      'gold': '#faad14',
    };

    for (const [colorName, colorValue] of Object.entries(colorMap)) {
      if (nameLower.includes(colorName)) {
        return colorValue;
      }
    }

    // A/B/C/D patterns
    if (nameLower.includes(' a') || nameLower.includes('a-day')) return '#1890ff';
    if (nameLower.includes(' b') || nameLower.includes('b-day')) return '#52c41a';
    if (nameLower.includes(' c') || nameLower.includes('c-day')) return '#fa8c16';
    if (nameLower.includes(' d') || nameLower.includes('d-day')) return '#722ed1';

    return '#8c8c8c';
  };

  // Group periods by period name (since same period across different schedules should have same policy)
  const groupedPeriods = useMemo(() => {
    const grouped = {};

    periods.forEach(period => {
      const periodKey = period.name; // Group by period name

      if (!grouped[periodKey]) {
        // Find which schedules this period appears in
        const schedulesForPeriod = [];
        bellSchedules.forEach(schedule => {
          const periodInSchedule = schedule.periods?.find(
            p => p.period_name === period.name && p.period_type === period.type
          );
          if (periodInSchedule) {
            schedulesForPeriod.push({
              name: schedule.name,
              color: getScheduleColor(schedule.name)
            });
          }
        });

        grouped[periodKey] = {
          period: period, // Use first occurrence as representative
          schedules: schedulesForPeriod,
          type: period.type
        };
      }
    });

    // Convert to array and sort by period name
    return Object.values(grouped).sort((a, b) => {
      // Sort by type first (class periods first, then others)
      const typeOrder = { 'class': 0, 'study_hall': 1, 'passing': 2, 'lunch': 3, 'break': 4, 'free': 5, 'other': 6 };
      const aOrder = typeOrder[a.type] ?? 99;
      const bOrder = typeOrder[b.type] ?? 99;

      if (aOrder !== bOrder) return aOrder - bOrder;

      // Then sort by name
      return a.period.name.localeCompare(b.period.name);
    });
  }, [periods, bellSchedules]);

  // Filter periods based on search and filters
  const filteredPeriods = useMemo(() => {
    let filtered = groupedPeriods;

    // Filter by type
    if (filterType === 'instructional') {
      filtered = filtered.filter(g => ['class', 'study_hall'].includes(g.type));
    } else if (filterType === 'non-instructional') {
      filtered = filtered.filter(g => !['class', 'study_hall'].includes(g.type));
    }

    // Filter by unassigned only
    if (showUnassignedOnly) {
      filtered = filtered.filter(g => !assignments[g.period._id]);
    }

    // Filter by search text
    if (searchText.trim()) {
      const searchLower = searchText.toLowerCase();
      filtered = filtered.filter(g =>
        g.period.name.toLowerCase().includes(searchLower) ||
        g.type.toLowerCase().includes(searchLower) ||
        g.schedules.some(s => s.name.toLowerCase().includes(searchLower))
      );
    }

    return filtered;
  }, [groupedPeriods, filterType, showUnassignedOnly, searchText, assignments]);

  // Calculate stats
  const stats = useMemo(() => {
    const instructionalPeriodGroups = groupedPeriods.filter(g =>
      ['class', 'study_hall'].includes(g.type)
    );
    const assigned = instructionalPeriodGroups.filter(g => assignments[g.period._id]).length;
    const total = instructionalPeriodGroups.length;
    const unassigned = total - assigned;
    return { total, assigned, unassigned };
  }, [groupedPeriods, assignments]);

  // Format time to 12-hour format
  const formatTime = (time) => {
    if (!time) return '';
    const timeParts = time.match(/(\d{1,2}):(\d{2})/);
    if (!timeParts) return time;

    let hours = parseInt(timeParts[1]);
    const minutes = timeParts[2];
    const period = hours >= 12 ? 'PM' : 'AM';
    if (hours > 12) hours -= 12;
    if (hours === 0) hours = 12;

    return `${hours}:${minutes} ${period}`;
  };

  // Get periods assigned to a specific policy
  const getPeriodsForPolicy = (policyId) => {
    return periods.filter(p => assignments[p._id] === policyId);
  };

  // Extract base period name by removing schedule day suffixes (Black, Red, A, B, etc.)
  const getBasePeriodName = (periodName) => {
    // Common schedule day patterns to remove
    const suffixPatterns = [
      /\s+(Black|Red|Blue|Green|Gold|White|Orange|Purple)$/i,
      /\s+[A-D]$/i,  // Single letter day suffixes
      /\s+(A-Day|B-Day|C-Day|D-Day)$/i,
      /\s+(Mon|Tue|Wed|Thu|Fri|Monday|Tuesday|Wednesday|Thursday|Friday)$/i,
    ];

    let baseName = periodName;
    for (const pattern of suffixPatterns) {
      baseName = baseName.replace(pattern, '');
    }
    return baseName.trim();
  };

  // Get unique base period names for display
  const getUniquePeriodNames = (periodsList) => {
    const baseNames = new Set();
    periodsList.forEach(period => {
      baseNames.add(getBasePeriodName(period.name));
    });
    return Array.from(baseNames).sort((a, b) => {
      // Sort numerically if periods start with numbers (1st, 2nd, etc.)
      const aNum = parseInt(a);
      const bNum = parseInt(b);
      if (!isNaN(aNum) && !isNaN(bNum)) return aNum - bNum;
      return a.localeCompare(b);
    });
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 40 }}>
        <Spin size="large" tip="Loading periods and policies..." />
      </div>
    );
  }

  if (error) {
    return (
      <Alert
        message="Error Loading Data"
        description={error}
        type="error"
        showIcon
      />
    );
  }

  if (periods.length === 0) {
    return (
      <Alert
        message="No Periods Available"
        description="Please create periods in the Bell Schedules tab before assigning policies."
        type="warning"
        showIcon
      />
    );
  }

  return (
    <div>
      {showTip && (
        <Alert
          message="Assign policies to periods"
          description={
            <div>
              <p style={{ marginBottom: 8 }}>
                <strong>Drag policies to periods or click-to-assign.</strong> Control student device access during specific times of the day.
              </p>
              <p style={{ marginBottom: 0, fontSize: 13, color: '#666' }}>
                💡 <strong>Tip:</strong> Drag a policy card to a period bin, or click a policy then click a period. While not typically needed, you can assign policies to non-instructional periods if desired.
              </p>
            </div>
          }
          type="info"
          showIcon
          closable
          onClose={() => setShowTip(false)}
          style={{ marginBottom: 20 }}
        />
      )}


      {/* Selected Policy Banner */}
      {selectedPolicy && (
        <Alert
          message={
            <Space>
              <Text>Selected:</Text>
              <Text strong>{selectedPolicy.name}</Text>
              <Text type="secondary">• Click periods to assign (stays selected) • Click policy or X to deselect</Text>
            </Space>
          }
          type="warning"
          showIcon
          closable
          onClose={() => setSelectedPolicy(null)}
          style={{ marginBottom: 16 }}
        />
      )}

      {/* Filters and Quick Actions */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Row gutter={[16, 12]} align="middle">
          <Col xs={24} sm={12} md={8}>
            <Input
              placeholder="Search periods..."
              prefix={<SearchOutlined />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              allowClear
            />
          </Col>
          <Col xs={24} sm={12} md={5}>
            <Select
              style={{ width: '100%' }}
              value={filterType}
              onChange={setFilterType}
              options={[
                { label: 'All Periods', value: 'all' },
                { label: 'Instructional Only', value: 'instructional' },
                { label: 'Non-Instructional Only', value: 'non-instructional' }
              ]}
            />
          </Col>
          <Col xs={24} sm={12} md={5}>
            <Checkbox
              checked={showUnassignedOnly}
              onChange={(e) => setShowUnassignedOnly(e.target.checked)}
            >
              Unassigned only
            </Checkbox>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Space.Compact style={{ width: '100%' }}>
              <Select
                style={{ flex: 1 }}
                placeholder="Assign to all periods..."
                onChange={(policyId) => {
                  if (policyId) {
                    handleBulkAssign(policyId, false);
                  }
                }}
                loading={bulkAssigning}
                disabled={bulkAssigning || policies.length === 0}
                value={null}
                suffixIcon={<ThunderboltOutlined />}
              >
                {policies.map(policy => (
                  <Select.Option key={policy._id} value={policy._id}>
                    {policy.name}
                  </Select.Option>
                ))}
              </Select>
              <Popconfirm
                title="Clear all assignments?"
                description="This will unassign policies from all periods."
                onConfirm={handleClearAllAssignments}
                okText="Clear All"
                cancelText="Cancel"
                okButtonProps={{ danger: true }}
              >
                <Button
                  danger
                  icon={<DeleteOutlined />}
                  disabled={bulkAssigning || Object.keys(assignments).length === 0}
                  loading={bulkAssigning}
                />
              </Popconfirm>
            </Space.Compact>
          </Col>
        </Row>
      </Card>

      {/* Two-Panel Layout */}
      <Row gutter={[16, 16]} className={styles.panelRow}>
        {/* LEFT PANEL: Policy Library */}
        <Col span={12}>
          <Card
            title={
              <Space>
                <AppstoreOutlined />
                <span>Policy Library</span>
                <Tag color="blue">{policies.length} policies</Tag>
              </Space>
            }
            extra={
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={handleCreatePolicy}
                size="small"
              >
                Create Policy
              </Button>
            }
            size="small"
            className={styles.panelCard}
            style={{ height: 600, overflowY: 'auto' }}
          >
            {policies.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="No policies available"
              >
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={handleCreatePolicy}
                >
                  Create Your First Policy
                </Button>
              </Empty>
            ) : (
              <Space direction="vertical" style={{ width: '100%' }} size="middle">
                <Text type="secondary" style={{ fontSize: 12, fontStyle: 'italic' }}>
                  💡 Click a policy to select it, then click a period to assign. Or drag and drop.
                </Text>
                {[...policies].sort((a, b) => {
                  // Recommended policies first, sorted by sort_order
                  if (a.is_recommended && !b.is_recommended) return -1;
                  if (!a.is_recommended && b.is_recommended) return 1;
                  if (a.is_recommended && b.is_recommended) {
                    return (a.sort_order || 999) - (b.sort_order || 999);
                  }
                  // Non-recommended sorted by name
                  return a.name.localeCompare(b.name);
                }).map(policy => {
                  const assignedPeriods = getPeriodsForPolicy(policy._id);
                  const isDragging = draggedPolicy?._id === policy._id;
                  const isSelected = selectedPolicy?._id === policy._id;

                  // Determine colors based on theme_color (recommended) or default
                  const themeColor = policy.theme_color;
                  const hasThemeColor = policy.is_recommended && themeColor;

                  // For recommended policies with theme color, use it; otherwise use default
                  const cardBg = isSelected
                    ? '#fffbe6'
                    : hasThemeColor
                      ? `${themeColor}08` // Very light tint of theme color
                      : '#fafafa';
                  const cardBorder = isSelected
                    ? '2px solid #faad14'
                    : hasThemeColor
                      ? `2px solid ${themeColor}40` // Theme color with transparency
                      : '2px solid #e8e8e8';
                  const handleBg = hasThemeColor
                    ? `${themeColor}20` // Light theme color for handle
                    : '#f0f0f0';
                  const handleBorder = hasThemeColor
                    ? `2px solid ${themeColor}40`
                    : '2px solid #d9d9d9';

                  return (
                    <div
                      key={policy._id}
                      draggable
                      onDragStart={() => handleDragStart(policy)}
                      onDragEnd={handleDragEnd}
                      onClick={() => handlePolicyClick(policy)}
                      style={{
                        display: 'flex',
                        alignItems: 'stretch',
                        background: cardBg,
                        border: cardBorder,
                        borderRadius: '8px',
                        cursor: isDragging ? 'grabbing' : 'pointer',
                        transition: 'all 0.2s',
                        boxShadow: isSelected ? '0 2px 8px rgba(250,173,20,0.3)' : (isDragging ? '0 4px 12px rgba(0,0,0,0.15)' : '0 1px 3px rgba(0,0,0,0.08)'),
                        opacity: isDragging ? 0.5 : 1,
                        transform: isDragging ? 'scale(0.95)' : 'scale(1)',
                        overflow: 'hidden'
                      }}
                    >
                      {/* Grab Handle / Color Stripe */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 32,
                          background: handleBg,
                          borderRight: handleBorder,
                          flexShrink: 0
                        }}
                      >
                        <HolderOutlined style={{ color: hasThemeColor ? themeColor : '#8c8c8c', fontSize: 16 }} />
                      </div>

                      {/* Policy Content */}
                      <div style={{ flex: 1, padding: '14px 16px', minWidth: 0 }} className={styles.policyContent}>
                        <div style={{ marginBottom: 8 }}>
                          <Space style={{ width: '100%', justifyContent: 'space-between' }} className={styles.policyHeader}>
                            <Space size={8}>
                              <LockOutlined style={{ color: themeColor || '#ff4d4f', fontSize: 18, flexShrink: 0 }} />
                              <Text strong style={{ fontSize: 15, wordBreak: 'break-word' }}>{policy.name}</Text>
                            </Space>
                            <Space size={4} className={styles.policyActions}>
                              {policy.is_recommended && (
                                <Tooltip title={`Pawse's recommended policy: ${policy.name}`}>
                                  <Tag color={themeColor || 'purple'} icon={<StarFilled />}>
                                    Recommended
                                  </Tag>
                                </Tooltip>
                              )}
                              <Button
                                type="text"
                                size="small"
                                icon={<EditOutlined />}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleEditPolicy(policy);
                                }}
                                style={{ padding: '0 4px', height: 22 }}
                              />
                              <Popconfirm
                                  title="Delete this policy?"
                                  description={policy.is_recommended
                                    ? "This is a recommended policy. It will be removed for your school only."
                                    : "This will unassign it from all periods."}
                                  onConfirm={(e) => {
                                    e?.stopPropagation();
                                    handleDeletePolicy(policy);
                                  }}
                                  onCancel={(e) => e?.stopPropagation()}
                                  okText="Delete"
                                  cancelText="Cancel"
                                  okButtonProps={{ danger: true }}
                                >
                                  <Button
                                    type="text"
                                    size="small"
                                    danger
                                    icon={<DeleteOutlined />}
                                    onClick={(e) => e.stopPropagation()}
                                    style={{ padding: '0 4px', height: 22 }}
                                  />
                                </Popconfirm>
                            </Space>
                          </Space>
                        </div>

                        <Space direction="vertical" size={4} style={{ width: '100%' }}>
                          {policy.description && (
                            <Text type="secondary" style={{ fontSize: 12 }}>
                              {policy.description}
                            </Text>
                          )}

                          {assignedPeriods.length > 0 && (
                            <div style={{ marginTop: 4 }}>
                              <Text type="secondary" style={{ fontSize: 12 }}>
                                Assigned to:
                              </Text>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                                {getUniquePeriodNames(assignedPeriods).map(name => (
                                  <Tag key={name} color="blue" style={{ fontSize: 11, margin: 0 }}>
                                    {name}
                                  </Tag>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Recommendation notes for recommended policies */}
                          {policy.is_recommended && policy.recommendation_notes && Object.keys(policy.recommendation_notes).length > 0 && (
                            <div onClick={(e) => e.stopPropagation()}>
                            <Collapse
                              ghost
                              size="small"
                              style={{ marginTop: 8, marginLeft: -12, marginRight: -12 }}
                              items={[{
                                key: 'notes',
                                label: (
                                  <Text type="secondary" style={{ fontSize: 12 }}>
                                    <InfoCircleOutlined style={{ marginRight: 4 }} />
                                    Why these settings?
                                  </Text>
                                ),
                                children: (
                                  <div
                                    style={{ fontSize: 11, maxHeight: '150px', overflowY: 'auto' }}
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {Object.entries(policy.recommendation_notes).map(([key, note]) => (
                                      <div key={key} style={{ marginBottom: 6 }}>
                                        <Text strong style={{ fontSize: 11 }}>{key}:</Text>{' '}
                                        <Text type="secondary" style={{ fontSize: 11 }}>{note}</Text>
                                      </div>
                                    ))}
                                  </div>
                                ),
                              }]}
                            />
                            </div>
                          )}
                        </Space>
                      </div>
                    </div>
                  );
                })}
              </Space>
            )}
          </Card>
        </Col>

        {/* RIGHT PANEL: Periods */}
        <Col span={12}>
          <Card
            title={
              <Space>
                <ClockCircleOutlined />
                <span>All Periods</span>
                <Tag color="blue">{filteredPeriods.length} of {groupedPeriods.length}</Tag>
              </Space>
            }
            extra={
              <Tooltip title={stats.unassigned > 0 ? `${stats.unassigned} instructional period${stats.unassigned !== 1 ? 's' : ''} need policies` : 'All instructional periods assigned!'}>
                <Tag
                  color={stats.unassigned === 0 ? 'success' : 'warning'}
                  icon={stats.unassigned === 0 ? <CheckCircleOutlined /> : <AlertOutlined />}
                >
                  {stats.assigned}/{stats.total} assigned
                </Tag>
              </Tooltip>
            }
            size="small"
            className={styles.panelCard}
            style={{ height: 600, overflowY: 'auto' }}
          >
            {filteredPeriods.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="No periods match your filters"
                style={{ marginTop: 60 }}
              />
            ) : (
              <Space direction="vertical" style={{ width: '100%' }} size="small">
                {filteredPeriods.map(({ period, schedules, type }) => {
                const assignedPolicyId = assignments[period._id];
                const assignedPolicy = policies.find(p => p._id === assignedPolicyId);
                const isHovered = dragOverPeriod === period._id;
                const isDraggingActive = !!draggedPolicy;
                const hasSelectedPolicy = !!selectedPolicy;
                const isInstructional = ['class', 'study_hall'].includes(type);
                const isNonInstructional = ['passing', 'lunch', 'break', 'free'].includes(type);

                const typeColorMap = {
                  'class': 'blue',
                  'passing': 'default',
                  'lunch': 'orange',
                  'break': 'green',
                  'free': 'cyan',
                  'study_hall': 'purple',
                  'other': 'default'
                };

                return (
                  <div
                    key={period._id}
                    onDragOver={(e) => handleDragOver(e, period._id)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, period)}
                    onClick={() => handlePeriodClick(period)}
                    style={{
                      padding: 12,
                      background: isHovered
                        ? '#e6f7ff'
                        : hasSelectedPolicy
                          ? '#fffbe6'
                          : assignedPolicy
                            ? '#f0f5ff'
                            : '#fafafa',
                      border: isHovered
                        ? '2px solid #1890ff'
                        : (isDraggingActive || hasSelectedPolicy)
                          ? '2px dashed #91d5ff'
                          : assignedPolicy
                            ? '2px solid #d9e8ff'
                            : '2px dashed #d9d9d9',
                      borderRadius: '6px',
                      minHeight: 70,
                      transition: 'all 0.2s',
                      boxShadow: isHovered ? '0 2px 8px rgba(24,144,255,0.2)' : 'none',
                      transform: isHovered ? 'scale(1.02)' : 'scale(1)',
                      cursor: hasSelectedPolicy ? 'pointer' : 'default',
                      opacity: saving ? 0.6 : 1
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div style={{ flex: 1 }}>
                        <Space size={8} style={{ marginBottom: 6 }}>
                          <Text strong style={{ fontSize: 14 }}>{period.name}</Text>
                          <Tag color={typeColorMap[type]} style={{ fontSize: 11 }}>
                            {type?.toUpperCase().replace('_', ' ') || 'N/A'}
                          </Tag>
                        </Space>

                        {/* Show schedules this period appears in */}
                        {schedules.length > 0 && (
                          <div style={{ marginBottom: 6 }}>
                            <Space size={4} wrap>
                              {schedules.map(schedule => (
                                <div
                                  key={schedule.name}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    padding: '2px 8px',
                                    background: 'white',
                                    border: `1px solid ${schedule.color}`,
                                    borderRadius: '4px',
                                    fontSize: 11
                                  }}
                                >
                                  <div
                                    style={{
                                      width: 6,
                                      height: 6,
                                      borderRadius: '50%',
                                      backgroundColor: schedule.color
                                    }}
                                  />
                                  <Text style={{ fontSize: 11 }}>{schedule.name}</Text>
                                </div>
                              ))}
                            </Space>
                          </div>
                        )}
                      </div>

                      {assignedPolicy && (
                        <div
                          onClick={(e) => handleUnassign(e, period._id)}
                          style={{
                            cursor: 'pointer',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            transition: 'background 0.2s',
                            marginLeft: 8
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.background = '#ff4d4f';
                            e.currentTarget.style.color = 'white';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.background = 'transparent';
                            e.currentTarget.style.color = '#8c8c8c';
                          }}
                        >
                          <Text style={{ fontSize: 12, color: 'inherit' }}>✕</Text>
                        </div>
                      )}
                    </div>

                    {assignedPolicy ? (
                      <div style={{ marginTop: 8, padding: 8, background: 'white', borderRadius: 4, border: '1px solid #e8e8e8' }}>
                        <Space size={6}>
                          <LockOutlined style={{ color: assignedPolicy.theme_color || '#ff4d4f', fontSize: 12 }} />
                          <Text strong style={{ fontSize: 12 }}>{assignedPolicy.name}</Text>
                        </Space>
                      </div>
                    ) : (
                      <Text type="secondary" style={{ fontSize: 11, marginTop: 8, display: 'block' }}>
                        {isNonInstructional
                          ? 'Policy not recommended for non-instructional periods'
                          : hasSelectedPolicy
                            ? 'Click to assign selected policy...'
                            : 'Drop policy here...'}
                      </Text>
                    )}
                  </div>
                );
              })}
              </Space>
            )}
          </Card>
        </Col>
      </Row>

      {/* Policy Editor Modal */}
      <PolicyEditor
        open={isEditorVisible}
        onCancel={handleEditorCancel}
        onOk={handleEditorOk}
        editingPolicy={editingPolicy}
        loading={creatingPolicy}
        form={form}
      />
    </div>
  );
}

export default PeriodPolicyAssignment;
