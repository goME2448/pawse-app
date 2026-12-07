/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file BellScheduleBuilder.jsx
 * @description Bell schedule builder with period library for creating
 *              multiple schedule templates (regular, block, assembly, etc.)
 * @module portal/components/setup/BellScheduleBuilder
 */

import { useState, useEffect } from 'react';
import { Row, Col, Card, Button, List, Typography, Space, Modal, Input, Empty, message, TimePicker, Popconfirm, Tag, Tooltip, Select, Alert } from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined, ClockCircleOutlined, CopyOutlined, CloseCircleOutlined, HolderOutlined, SwapOutlined, ClearOutlined, CheckCircleOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';

dayjs.extend(customParseFormat);
import styles from './BellScheduleBuilder.module.css';

const { Title, Text } = Typography;

/**
 * Available period types with emoji labels
 * @type {Array<{value: string, label: string}>}
 */
const PERIOD_TYPES = [
  { value: 'class', label: '📚 Class Period' },
  { value: 'passing', label: '🚶 Passing Period' },
  { value: 'lunch', label: '🍽️ Lunch' },
  { value: 'advisory', label: '📋 Advisory' },
  { value: 'flex', label: '🎯 Flex/Study Hall' },
  { value: 'assembly', label: '🏛️ Assembly' },
  { value: 'collaboration', label: '👥 Collaboration' },
  { value: 'other', label: '⏰ Other' }
];

/**
 * Bell Schedule Builder with Period Library
 *
 * Left side: Build bell schedule templates by adding periods and setting times
 * Right side: Period library showing available periods to add
 */
function BellScheduleBuilder({ value = [], onChange, periodLibrary = [], onPeriodLibraryChange, hideHelp = false }) {
  const [schedules, setSchedules] = useState(value);
  const [selectedSchedule, setSelectedSchedule] = useState(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [newScheduleName, setNewScheduleName] = useState('');
  const [showNameModal, setShowNameModal] = useState(false);
  const [renameSchedule, setRenameSchedule] = useState(null);
  const [renameModalVisible, setRenameModalVisible] = useState(false);
  const [renameName, setRenameName] = useState('');

  // Editor state
  const [templatePeriods, setTemplatePeriods] = useState([]);

  // Period creation state
  const [createPeriodModalVisible, setCreatePeriodModalVisible] = useState(false);
  const [editingPeriodLib, setEditingPeriodLib] = useState(null);
  const [newPeriodName, setNewPeriodName] = useState('');
  const [newPeriodType, setNewPeriodType] = useState('class');

  // Drag and drop state
  const [draggedIndex, setDraggedIndex] = useState(null);
  const [draggedLibraryPeriod, setDraggedLibraryPeriod] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);

  // Sync internal state with value prop when it changes
  useEffect(() => {
    setSchedules(value || []);
  }, [value]);

  const handleSchedulesChange = (newSchedules) => {
    setSchedules(newSchedules);
    if (onChange) {
      onChange(newSchedules);
    }
  };

  // Convert 24-hour time to 12-hour format
  const formatTime = (time) => {
    if (!time) return '—';

    // Handle formats like "08:00" or "8:00 AM"
    const timeParts = time.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!timeParts) return time;

    let hours = parseInt(timeParts[1]);
    const minutes = timeParts[2];
    let period = timeParts[3];

    // If no AM/PM specified, assume 24-hour format
    if (!period) {
      period = hours >= 12 ? 'PM' : 'AM';
      if (hours > 12) hours -= 12;
      if (hours === 0) hours = 12;
    }

    return `${hours}:${minutes} ${period}`;
  };

  // Get color for schedule based on name detection
  const getScheduleColor = (schedule) => {
    if (!schedule) return '#d9d9d9';

    const nameLower = schedule.name.toLowerCase();
    const colorMap = {
      'red': '#ff4d4f',
      'black': '#434343',
      'blue': '#1890ff',
      'green': '#52c41a',
      'gold': '#faad14',
      'yellow': '#fadb14',
      'orange': '#fa8c16',
      'purple': '#722ed1',
      'pink': '#eb2f96',
      'gray': '#8c8c8c',
      'grey': '#8c8c8c',
      'white': '#d9d9d9',
      'silver': '#bfbfbf',
      'maroon': '#a8071a',
      'navy': '#003a8c',
      'teal': '#13c2c2',
      'lime': '#a0d911',
      'brown': '#8c6239'
    };

    // Check for color words in the schedule name
    for (const [colorName, colorValue] of Object.entries(colorMap)) {
      if (nameLower.includes(colorName)) {
        return colorValue;
      }
    }

    // Check for A/B naming patterns
    if (nameLower.includes(' a') || nameLower.endsWith(' a') || nameLower.includes('(a)')) {
      return '#1890ff';
    }
    if (nameLower.includes(' b') || nameLower.endsWith(' b') || nameLower.includes('(b)')) {
      return '#52c41a';
    }

    // Default colors if no pattern detected
    const defaultColors = ['#1890ff', '#52c41a', '#fa8c16', '#722ed1', '#eb2f96', '#13c2c2'];
    const index = schedules.findIndex(s => s.id === schedule.id);
    return defaultColors[index % defaultColors.length];
  };

  const handleCreateSchedule = () => {
    setNewScheduleName('');
    setShowNameModal(true);
  };

  const handleConfirmCreate = () => {
    if (!newScheduleName.trim()) {
      message.error('Please enter a schedule name');
      return;
    }

    const newSchedule = {
      id: `schedule-${Date.now()}`,
      name: newScheduleName.trim(),
      periods: []
    };

    handleSchedulesChange([...schedules, newSchedule]);
    setShowNameModal(false);
    setSelectedSchedule(newSchedule);
    setTemplatePeriods([]);
    setEditorVisible(true);
  };

  const handleEditSchedule = (schedule) => {
    setSelectedSchedule(schedule);
    // Ensure all periods have unique keys, then sort by start time
    const periodsWithKeys = (schedule.periods || []).map((p, idx) => ({
      ...p,
      key: p.key || `period-${Date.now()}-${idx}`
    }));
    const sortedPeriods = sortPeriodsByTime(periodsWithKeys);
    setTemplatePeriods(sortedPeriods);
    setEditorVisible(true);
  };

  const handleCloneSchedule = (schedule) => {
    const clonedSchedule = {
      ...schedule,
      id: `schedule-${Date.now()}`,
      name: `${schedule.name} (Copy)`,
      periods: schedule.periods.map(p => ({ ...p, key: `period-${Date.now()}-${Math.random()}` }))
    };

    handleSchedulesChange([...schedules, clonedSchedule]);
    message.success(`Cloned "${schedule.name}"`);
  };

  const handleDeleteSchedule = (scheduleId) => {
    handleSchedulesChange(schedules.filter(s => s.id !== scheduleId));
    message.success('Schedule deleted');
  };

  const handleRenameSchedule = (schedule) => {
    setRenameSchedule(schedule);
    setRenameName(schedule.name);
    setRenameModalVisible(true);
  };

  const handleConfirmRename = () => {
    if (!renameName.trim()) {
      message.error('Please enter a schedule name');
      return;
    }

    const updated = schedules.map(s =>
      s.id === renameSchedule.id ? { ...s, name: renameName.trim() } : s
    );
    handleSchedulesChange(updated);
    setRenameModalVisible(false);
    setRenameSchedule(null);
    setRenameName('');
    message.success('Schedule renamed');
  };

  // Period creation/edit functions
  const handleCreateNewPeriod = () => {
    setEditingPeriodLib(null);
    setNewPeriodName('');
    setNewPeriodType('class');
    setCreatePeriodModalVisible(true);
  };

  const handleEditPeriodLib = (period) => {
    setEditingPeriodLib(period);
    setNewPeriodName(period.name);
    setNewPeriodType(period.type);
    setCreatePeriodModalVisible(true);
  };

  const handleConfirmCreatePeriod = () => {
    if (!newPeriodName.trim()) {
      message.error('Please enter a period name');
      return;
    }

    if (editingPeriodLib) {
      // Update existing period
      if (onPeriodLibraryChange) {
        const updated = periodLibrary.map(p =>
          p.id === editingPeriodLib.id
            ? { ...p, name: newPeriodName.trim(), type: newPeriodType }
            : p
        );
        onPeriodLibraryChange(updated);
      }
      message.success('Period updated');
    } else {
      // Create new period
      const newPeriod = {
        id: `period-${Date.now()}`,
        name: newPeriodName.trim(),
        type: newPeriodType
      };

      if (onPeriodLibraryChange) {
        onPeriodLibraryChange([...periodLibrary, newPeriod]);
      }
      message.success('Period created');
    }

    setCreatePeriodModalVisible(false);
    setEditingPeriodLib(null);
    setNewPeriodName('');
    setNewPeriodType('class');
  };

  const handleDeletePeriod = (periodId) => {
    if (onPeriodLibraryChange) {
      onPeriodLibraryChange(periodLibrary.filter(p => p.id !== periodId));
    }
    message.success('Period deleted');
  };

  // Drag and drop handlers for timeline
  const handleDragStart = (index) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e, index) => {
    e.preventDefault();

    // If dragging from library, just allow drop (don't reorder)
    if (draggedLibraryPeriod) {
      setDragOverIndex(index);
      return;
    }

    // Otherwise, handle reordering within timeline
    if (draggedIndex === null || draggedIndex === index) return;

    const newPeriods = [...templatePeriods];
    const draggedItem = newPeriods[draggedIndex];
    newPeriods.splice(draggedIndex, 1);
    newPeriods.splice(index, 0, draggedItem);

    // Apply auto-fill after reordering
    const withAutoFill = applyAutoFillStartTimes(newPeriods);
    setTemplatePeriods(withAutoFill);
    setDraggedIndex(index);
  };

  const handleDragLeave = () => {
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDraggedLibraryPeriod(null);
    setDragOverIndex(null);
  };

  // Drag handlers for library periods
  const handleLibraryPeriodDragStart = (period) => {
    setDraggedLibraryPeriod(period);
  };

  // Drop handler for timeline periods (replace with library period)
  const handleTimelineDrop = (e, targetIndex) => {
    e.preventDefault();

    if (draggedLibraryPeriod) {
      // Replacing timeline period with library period, preserving times
      const targetPeriod = templatePeriods[targetIndex];
      const replacementPeriod = {
        key: `template-period-${Date.now()}`,
        period_id: draggedLibraryPeriod.id,
        period_name: draggedLibraryPeriod.name,
        period_type: draggedLibraryPeriod.type,
        start_time: targetPeriod.start_time,
        end_time: targetPeriod.end_time,
        duration: targetPeriod.duration
      };

      const updated = [...templatePeriods];
      updated[targetIndex] = replacementPeriod;
      setTemplatePeriods(updated);
      message.success(`Replaced with ${draggedLibraryPeriod.name}`);
    }
  };

  // Template editor functions
  const handleAddPeriodToTemplate = (period) => {
    const newPeriod = {
      key: `template-period-${Date.now()}`,
      period_id: period.id,
      period_name: period.name,
      period_type: period.type,
      start_time: null,
      end_time: null,
      duration: null
    };

    const updated = [...templatePeriods, newPeriod];
    const withAutoFill = applyAutoFillStartTimes(updated);
    setTemplatePeriods(withAutoFill);
  };

  const handleRemovePeriodFromTemplate = (key) => {
    const updated = templatePeriods.filter(p => p.key !== key);
    const withAutoFill = applyAutoFillStartTimes(updated);
    setTemplatePeriods(withAutoFill);
  };

  const handleClearPeriodTimes = (key) => {
    const updated = templatePeriods.map(period => {
      if (period.key === key) {
        return {
          ...period,
          start_time: null,
          end_time: null,
          duration: null
        };
      }
      return period;
    });
    setTemplatePeriods(updated);
    message.success('Times cleared');
  };

  const handleTimeChange = (key, field, value) => {
    // Find the index of the period being changed
    const changedIndex = templatePeriods.findIndex(p => p.key === key);

    const updated = templatePeriods.map((period, index) => {
      // Update the changed period
      if (period.key === key) {
        const updatedPeriod = { ...period, [field]: value };
        updatedPeriod.duration = calculateDuration(updatedPeriod.start_time, updatedPeriod.end_time);
        return updatedPeriod;
      }

      // If clearing a time (start or end), also clear times for periods BELOW to avoid conflicts
      if (value === null && index > changedIndex) {
        return {
          ...period,
          start_time: null,
          end_time: null,
          duration: null
        };
      }

      return period;
    });

    // Sort by time if start time was changed (and not clearing), then always apply auto-fill
    const sorted = (field === 'start_time' && value !== null) ? sortPeriodsByTime(updated) : updated;
    // Always apply auto-fill after any time change
    const final = applyAutoFillStartTimes(sorted);
    setTemplatePeriods(final);
  };

  const calculateDuration = (start, end) => {
    if (!start || !end) return null;
    const startTime = dayjs(start, 'HH:mm');
    const endTime = dayjs(end, 'HH:mm');
    return endTime.diff(startTime, 'minute');
  };

  const sortPeriodsByTime = (periodsToSort) => {
    return [...periodsToSort].sort((a, b) => {
      if (!a.start_time) return 1;
      if (!b.start_time) return -1;
      return a.start_time.localeCompare(b.start_time);
    });
  };

  // Auto-fill start times based on previous period's end time
  const applyAutoFillStartTimes = (periods) => {
    return periods.map((period, index) => {
      if (index === 0) return period;

      const prevPeriod = periods[index - 1];
      // Only auto-fill if current period has no start time AND previous period has an end time
      if (!period.start_time && prevPeriod.end_time) {
        const updatedPeriod = { ...period, start_time: prevPeriod.end_time };
        updatedPeriod.duration = calculateDuration(updatedPeriod.start_time, updatedPeriod.end_time);
        return updatedPeriod;
      }

      return period;
    });
  };

  const hasUnsetTimes = templatePeriods.length > 0 && templatePeriods.some(p => !p.start_time || !p.end_time);

  const handleSaveTemplate = () => {
    // Validate - find periods with invalid times
    const invalidPeriods = templatePeriods.filter(p => !p.start_time || !p.end_time);
    if (invalidPeriods.length > 0) {
      const names = invalidPeriods.map(p => p.period_name).join(', ');
      message.error(`Please set valid times for: ${names}`);
      return;
    }

    const updated = schedules.map(s =>
      s.id === selectedSchedule.id ? { ...s, periods: templatePeriods } : s
    );
    handleSchedulesChange(updated);
    setEditorVisible(false);
    setTemplatePeriods([]);
    message.success('Schedule saved');
  };

  const getTotalDuration = (schedule) => {
    if (!schedule.periods || schedule.periods.length === 0) return '0 min';
    const totalMinutes = schedule.periods.reduce((sum, period) => sum + (period.duration || 0), 0);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return hours > 0 ? `${hours}h ${minutes}m` : `${minutes} min`;
  };

  const getPeriodTypeIcon = (type) => {
    const icons = {
      class: '📚',
      passing: '🚶',
      lunch: '🍽️',
      advisory: '📋',
      flex: '🎯',
      assembly: '🏛️',
      collaboration: '👥',
      other: '⏰'
    };
    return icons[type] || '⏰';
  };

  // Sort period library by type for organized display
  const getSortedPeriodLibrary = () => {
    const typeOrder = ['class', 'passing', 'lunch', 'advisory', 'flex', 'assembly', 'collaboration', 'other'];
    return [...periodLibrary].sort((a, b) => {
      const aIndex = typeOrder.indexOf(a.type);
      const bIndex = typeOrder.indexOf(b.type);
      if (aIndex !== bIndex) {
        return aIndex - bIndex;
      }
      // If same type, sort alphabetically by name
      return a.name.localeCompare(b.name);
    });
  };

  // Get visual indicator for color-coded periods (Red/Black, A/B, Blue/Gold, etc.)
  const getPeriodVariant = (periodName) => {
    const nameLower = periodName.toLowerCase();

    // Map of common color words to their hex values and background colors
    const colorMap = {
      'red': { color: '#ff4d4f', bgColor: '#fff1f0' },
      'black': { color: '#434343', bgColor: '#f5f5f5' },
      'blue': { color: '#1890ff', bgColor: '#e6f7ff' },
      'green': { color: '#52c41a', bgColor: '#f6ffed' },
      'gold': { color: '#faad14', bgColor: '#fffbe6' },
      'yellow': { color: '#fadb14', bgColor: '#feffe6' },
      'orange': { color: '#fa8c16', bgColor: '#fff7e6' },
      'purple': { color: '#722ed1', bgColor: '#f9f0ff' },
      'pink': { color: '#eb2f96', bgColor: '#fff0f6' },
      'gray': { color: '#8c8c8c', bgColor: '#fafafa' },
      'grey': { color: '#8c8c8c', bgColor: '#fafafa' },
      'white': { color: '#d9d9d9', bgColor: '#ffffff' },
      'silver': { color: '#bfbfbf', bgColor: '#fafafa' },
      'maroon': { color: '#a8071a', bgColor: '#fff1f0' },
      'navy': { color: '#003a8c', bgColor: '#e6f7ff' },
      'teal': { color: '#13c2c2', bgColor: '#e6fffb' },
      'lime': { color: '#a0d911', bgColor: '#fcffe6' },
      'brown': { color: '#8c6239', bgColor: '#fff9f0' }
    };

    // Check for color words in the period name
    for (const [colorName, colorValue] of Object.entries(colorMap)) {
      if (nameLower.includes(colorName)) {
        return colorValue;
      }
    }

    // Check for A/B naming patterns
    if (nameLower.includes(' a') || nameLower.endsWith(' a') || nameLower.includes('(a)')) {
      return { color: '#1890ff', bgColor: '#e6f7ff' };
    }
    if (nameLower.includes(' b') || nameLower.endsWith(' b') || nameLower.includes('(b)')) {
      return { color: '#52c41a', bgColor: '#f6ffed' };
    }
    if (nameLower.includes(' c') || nameLower.endsWith(' c') || nameLower.includes('(c)')) {
      return { color: '#722ed1', bgColor: '#f9f0ff' };
    }
    if (nameLower.includes(' d') || nameLower.endsWith(' d') || nameLower.includes('(d)')) {
      return { color: '#fa8c16', bgColor: '#fff7e6' };
    }

    return null;
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <Title level={4} style={{ margin: 0 }}>Bell Schedules</Title>
          <Text type="secondary">Create templates for different day types</Text>
        </div>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={handleCreateSchedule}
        >
          Create Schedule
        </Button>
      </div>

      {schedules.length === 0 ? (
        <Card>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <div>
                <p>No bell schedules yet</p>
                <Text type="secondary">
                  Create your first schedule (e.g., "Regular Day", "Early Release")
                </Text>
              </div>
            }
          >
            <Button type="primary" icon={<PlusOutlined />} onClick={handleCreateSchedule}>
              Create Your First Schedule
            </Button>
          </Empty>
        </Card>
      ) : (
        <List
          grid={{ gutter: 16, xs: 1, sm: 1, md: 2, lg: 2, xl: 2 }}
          dataSource={schedules}
          renderItem={(schedule) => (
            <List.Item>
              <Card
                hoverable
                style={{
                  borderLeft: `4px solid ${getScheduleColor(schedule)}`,
                  borderRadius: '8px'
                }}
                title={
                  <Space>
                    <ClockCircleOutlined style={{ color: getScheduleColor(schedule) }} />
                    <span>{schedule.name}</span>
                  </Space>
                }
                extra={
                  <Space onClick={(e) => e.stopPropagation()}>
                    <Tooltip title="Rename">
                      <Button
                        type="text"
                        size="small"
                        icon={<EditOutlined />}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRenameSchedule(schedule);
                        }}
                      />
                    </Tooltip>
                    <Tooltip title="Duplicate">
                      <Button
                        type="text"
                        size="small"
                        icon={<CopyOutlined />}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCloneSchedule(schedule);
                        }}
                      />
                    </Tooltip>
                    <Popconfirm
                      title="Delete this bell schedule template?"
                      description="This cannot be undone."
                      onConfirm={(e) => {
                        e?.stopPropagation();
                        handleDeleteSchedule(schedule.id);
                      }}
                      onCancel={(e) => e?.stopPropagation()}
                      okText="Delete"
                      cancelText="Cancel"
                      okButtonProps={{ danger: true }}
                    >
                      <Tooltip title="Delete">
                        <Button
                          type="text"
                          size="small"
                          icon={<DeleteOutlined />}
                          danger
                          onClick={(e) => e.stopPropagation()}
                        />
                      </Tooltip>
                    </Popconfirm>
                  </Space>
                }
                onClick={() => handleEditSchedule(schedule)}
              >
                <div style={{ minHeight: 60 }}>
                  <Text type="secondary">
                    {schedule.periods.length} period{schedule.periods.length !== 1 ? 's' : ''}
                  </Text>
                  {schedule.periods.length > 0 && (
                    <>
                      <br />
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {formatTime(schedule.periods[0].start_time)} - {formatTime(schedule.periods[schedule.periods.length - 1].end_time)}
                      </Text>
                    </>
                  )}
                </div>
                <Button
                  type="link"
                  icon={<EditOutlined />}
                  style={{ padding: 0, marginTop: 8 }}
                >
                  Edit Schedule
                </Button>
              </Card>
            </List.Item>
          )}
        />
      )}

      {/* Name Entry Modal */}
      <Modal
        title="Create Bell Schedule"
        open={showNameModal}
        onOk={handleConfirmCreate}
        onCancel={() => setShowNameModal(false)}
        okText="Create"
      >
        <div style={{ marginBottom: 16 }}>
          <Text>Enter a name for this bell schedule:</Text>
        </div>
        <Input
          placeholder="e.g., Regular Day, Early Release, A Day"
          value={newScheduleName}
          onChange={(e) => setNewScheduleName(e.target.value)}
          onPressEnter={handleConfirmCreate}
          autoFocus
        />
        <div style={{ marginTop: 12 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            💡 Examples: "Regular Day", "Early Release Wednesday", "A Day (Block)", "Assembly Day"
          </Text>
        </div>
      </Modal>

      {/* Rename Modal */}
      <Modal
        title="Rename Bell Schedule"
        open={renameModalVisible}
        onOk={handleConfirmRename}
        onCancel={() => setRenameModalVisible(false)}
        okText="Rename"
      >
        <div style={{ marginBottom: 16 }}>
          <Text>Enter a new name for this bell schedule:</Text>
        </div>
        <Input
          placeholder="e.g., Regular Day, Early Release, A Day"
          value={renameName}
          onChange={(e) => setRenameName(e.target.value)}
          onPressEnter={handleConfirmRename}
          autoFocus
        />
      </Modal>

      {/* Create/Edit Period Modal */}
      <Modal
        title={editingPeriodLib ? 'Edit Period' : 'Create New Period'}
        open={createPeriodModalVisible}
        onOk={handleConfirmCreatePeriod}
        onCancel={() => {
          setCreatePeriodModalVisible(false);
          setEditingPeriodLib(null);
        }}
        okText={editingPeriodLib ? 'Save' : 'Create'}
        zIndex={1050}
      >
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <div>
            <Text>Period Name:</Text>
            <Input
              placeholder="e.g., Period 1, Period 1 A, Homeroom"
              value={newPeriodName}
              onChange={(e) => setNewPeriodName(e.target.value)}
              onPressEnter={handleConfirmCreatePeriod}
              autoFocus
              style={{ marginTop: 8 }}
            />
          </div>

          <div>
            <Text>Period Type:</Text>
            <Select
              value={newPeriodType}
              onChange={setNewPeriodType}
              style={{ width: '100%', marginTop: 8 }}
              options={PERIOD_TYPES}
            />
          </div>
        </Space>
      </Modal>

      {/* Template Editor Modal */}
      <Modal
        title={
          <Space>
            <div style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              backgroundColor: getScheduleColor(selectedSchedule),
              display: 'inline-block'
            }} />
            <span>Edit: {selectedSchedule?.name || 'Schedule'}</span>
          </Space>
        }
        open={editorVisible}
        onCancel={() => setEditorVisible(false)}
        width={1200}
        style={{ maxWidth: '95vw' }}
        footer={null}
        destroyOnClose
      >
        <Row gutter={[16, 16]} className={styles.editorRow}>
          {/* Left: Template Builder */}
          <Col span={14}>
            <Card
              title="Schedule Timeline"
              size="small"
              className={styles.timelineCard}
              style={{
                height: 600,
                overflowY: 'auto'
              }}
            >
              {!hideHelp && (
                <Alert
                  message="Schedule Builder Tips"
                  description={
                    <div style={{ fontSize: 12 }}>
                      <p style={{ margin: 0, marginBottom: 6 }}>
                        📋 <strong>Click periods</strong> from the library to add them to your schedule
                      </p>
                      <p style={{ margin: 0, marginBottom: 6 }}>
                        🔄 <strong>Drag to replace:</strong> Drag a period from the library onto an existing period to replace it (preserves times)
                      </p>
                      <p style={{ margin: 0, marginBottom: 6 }}>
                        🕐 <strong>Auto-fills times:</strong> Start times auto-fill from previous period's end time
                      </p>
                      <p style={{ margin: 0, marginBottom: 6 }}>
                        ↕️ <strong>Drag to reorder:</strong> Use the <HolderOutlined /> handle to manually reorder periods
                      </p>
                      <p style={{ margin: 0, fontSize: 11, color: '#8c8c8c' }}>
                        💡 Don't worry - you can adjust these schedules anytime in the Calendar Manager
                      </p>
                    </div>
                  }
                  type="info"
                  showIcon
                  style={{ marginBottom: 16 }}
                  closable
                />
              )}
              {templatePeriods.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="No periods added yet. Click periods from the library on the right to add them."
                />
              ) : (
                <List
                  dataSource={templatePeriods}
                  renderItem={(period, index) => (
                    <List.Item
                      key={period.key}
                      draggable
                      onDragStart={() => handleDragStart(index)}
                      onDragOver={(e) => handleDragOver(e, index)}
                      onDragLeave={handleDragLeave}
                      onDrop={(e) => handleTimelineDrop(e, index)}
                      onDragEnd={handleDragEnd}
                      style={{
                        cursor: draggedIndex === index ? 'grabbing' : (draggedLibraryPeriod ? 'copy' : 'grab'),
                        opacity: draggedIndex === index ? 0.5 : 1,
                        transition: 'all 0.2s',
                        backgroundColor: dragOverIndex === index
                          ? '#e6f7ff'
                          : (draggedLibraryPeriod ? '#f0f5ff' : 'transparent'),
                        border: dragOverIndex === index ? '2px dashed #1890ff' : '2px solid transparent',
                        borderRadius: '4px',
                        padding: dragOverIndex === index ? '6px' : '8px'
                      }}
                      actions={[
                        <Tooltip title="Clear times">
                          <Button
                            type="text"
                            size="small"
                            icon={<ClearOutlined />}
                            onClick={() => handleClearPeriodTimes(period.key)}
                          />
                        </Tooltip>,
                        <Tooltip title="Remove">
                          <Button
                            type="text"
                            size="small"
                            icon={<CloseCircleOutlined />}
                            danger
                            onClick={() => handleRemovePeriodFromTemplate(period.key)}
                          />
                        </Tooltip>
                      ]}
                    >
                      <Space size="small" style={{ marginRight: 12 }}>
                        {dragOverIndex === index && draggedLibraryPeriod ? (
                          <SwapOutlined style={{ fontSize: 16, color: '#1890ff', animation: 'pulse 1s infinite' }} />
                        ) : (
                          <HolderOutlined style={{ fontSize: 16, color: '#8c8c8c', cursor: 'grab' }} />
                        )}
                      </Space>
                      <List.Item.Meta
                        avatar={<Text style={{ fontSize: 24 }}>{getPeriodTypeIcon(period.period_type)}</Text>}
                        title={
                          <Space>
                            <Text strong>{period.period_name}</Text>
                            {dragOverIndex === index && draggedLibraryPeriod && (
                              <Tag color="blue" style={{ fontSize: 11, padding: '0 4px' }}>
                                Replace with {draggedLibraryPeriod.name}
                              </Tag>
                            )}
                          </Space>
                        }
                        description={
                          <div className={styles.periodTimes}>
                            <div className={styles.timePickers}>
                              <TimePicker
                                value={period.start_time ? dayjs(period.start_time, 'HH:mm') : null}
                                onChange={(value) => handleTimeChange(period.key, 'start_time', value ? value.format('HH:mm') : null)}
                                format="h:mm A"
                                use12Hours
                                size="small"
                                placeholder="Start"
                              />
                              <Text type="secondary" className={styles.toText}>to</Text>
                              <TimePicker
                                value={period.end_time ? dayjs(period.end_time, 'HH:mm') : null}
                                onChange={(value) => handleTimeChange(period.key, 'end_time', value ? value.format('HH:mm') : null)}
                                format="h:mm A"
                                use12Hours
                                size="small"
                                placeholder="End"
                                defaultOpenValue={
                                  period.start_time
                                    ? dayjs(period.start_time, 'HH:mm')
                                    : dayjs('08:00', 'HH:mm')
                                }
                              />
                            </div>
                            {period.start_time && period.end_time ? (
                              <Tag icon={<CheckCircleOutlined />} color="success">
                                {period.duration > 0 ? `${period.duration} min` : '✓'}
                              </Tag>
                            ) : (
                              <Tag color="orange">Set times</Tag>
                            )}
                          </div>
                        }
                      />
                    </List.Item>
                  )}
                />
              )}
            </Card>
            <div style={{ marginTop: 16, textAlign: 'right' }}>
              <Space>
                <Button onClick={() => setEditorVisible(false)}>Cancel</Button>
                <Button type="primary" onClick={handleSaveTemplate} disabled={hasUnsetTimes || templatePeriods.length === 0}>
                  Save Schedule
                </Button>
              </Space>
            </div>
          </Col>

          {/* Right: Period Library */}
          <Col span={10}>
            <Card
              title="Period Library"
              extra={
                <Button
                  type="primary"
                  size="small"
                  icon={<PlusOutlined />}
                  onClick={handleCreateNewPeriod}
                >
                  New Period
                </Button>
              }
              size="small"
              className={styles.libraryCard}
              style={{ height: 600, overflowY: 'auto' }}
            >
              {periodLibrary.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={
                    <div>
                      <p>No periods in library yet</p>
                      <Text type="secondary">
                        Click "New Period" above to create your first period
                      </Text>
                    </div>
                  }
                />
              ) : (
                <List
                  size="small"
                  dataSource={getSortedPeriodLibrary()}
                  renderItem={(period) => {
                    const variant = getPeriodVariant(period.name);
                    return (
                      <List.Item
                        key={period.id}
                        draggable
                        onDragStart={() => handleLibraryPeriodDragStart(period)}
                        onDragEnd={handleDragEnd}
                        style={{
                          cursor: 'grab',
                          padding: '8px 8px 8px 12px',
                          opacity: draggedLibraryPeriod?.id === period.id ? 0.5 : 1,
                          transition: 'all 0.2s',
                          backgroundColor: variant ? variant.bgColor : 'transparent',
                          borderLeft: variant ? `4px solid ${variant.color}` : '4px solid transparent',
                          borderRadius: '4px',
                          marginBottom: '4px'
                        }}
                        onClick={() => handleAddPeriodToTemplate(period)}
                        actions={[
                        <Tooltip key="edit" title="Edit">
                          <Button
                            type="text"
                            size="small"
                            icon={<EditOutlined />}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleEditPeriodLib(period);
                            }}
                          />
                        </Tooltip>,
                        <Popconfirm
                          key="delete"
                          title="Delete this period?"
                          description="This will remove it from your library."
                          onConfirm={(e) => {
                            e?.stopPropagation();
                            handleDeletePeriod(period.id);
                          }}
                          onCancel={(e) => e?.stopPropagation()}
                          okText="Delete"
                          cancelText="Cancel"
                          okButtonProps={{ danger: true }}
                        >
                          <Button
                            type="text"
                            size="small"
                            icon={<DeleteOutlined />}
                            danger
                            onClick={(e) => e.stopPropagation()}
                          />
                        </Popconfirm>
                      ]}
                    >
                      <List.Item.Meta
                        avatar={
                          <Space size={4}>
                            <HolderOutlined style={{ fontSize: 14, color: '#bfbfbf' }} />
                            <Text style={{ fontSize: 20 }}>{getPeriodTypeIcon(period.type)}</Text>
                          </Space>
                        }
                        title={
                          <Text style={{ fontSize: 13 }}>
                            {period.name}
                            <Tooltip title="Click to add • Drag to replace">
                              <PlusOutlined style={{ marginLeft: 8, fontSize: 11, color: '#1890ff' }} />
                            </Tooltip>
                          </Text>
                        }
                      />
                    </List.Item>
                    );
                  }}
                />
              )}
            </Card>
          </Col>
        </Row>
      </Modal>
    </div>
  );
}

export default BellScheduleBuilder;
