/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file CalendarAssignment.jsx
 * @description Calendar interface for assigning bell schedules to specific
 *              dates with drag-drop and click-to-paint functionality
 * @module portal/components/setup/CalendarAssignment
 */

import { useState, useEffect } from 'react';
import { Calendar, Badge, Select, Button, Space, Typography, Modal, message, Alert, Checkbox, Card, Input, Popconfirm } from 'antd';
import { CalendarOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import minMax from 'dayjs/plugin/minMax';

dayjs.extend(minMax);
import styles from './CalendarAssignment.module.css';

const { Text, Title } = Typography;

/**
 * Calendar Assignment Component
 *
 * Allows admins to assign bell schedules to specific dates
 * Supports bulk operations (apply to all Mondays, date ranges, etc.)
 */
function CalendarAssignment({
  bellSchedules = [],
  value = {},
  onChange,
  sessions = [],
  hideHelp = false
}) {
  const [assignments, setAssignments] = useState(value);
  const [dateNotes, setDateNotes] = useState({}); // Store notes for each date
  const [selectedDate, setSelectedDate] = useState(null);
  const [dateModalVisible, setDateModalVisible] = useState(false);
  const [currentSchedule, setCurrentSchedule] = useState(null);
  const [currentNote, setCurrentNote] = useState('');
  const [currentMonth, setCurrentMonth] = useState(dayjs());

  // Sync internal state with value prop when it changes
  useEffect(() => {
    setAssignments(value || {});
  }, [value]);

  // Month editor state
  const [editorMonth, setEditorMonth] = useState(dayjs());
  const [selectedScheduleForPainting, setSelectedScheduleForPainting] = useState(null);
  const [draggedSchedule, setDraggedSchedule] = useState(null);
  const [showTip, setShowTip] = useState(!hideHelp);

  const handleAssignmentsChange = (newAssignments) => {
    setAssignments(newAssignments);
    if (onChange) {
      onChange(newAssignments);
    }
  };

  const handleDateClick = (date, e) => {
    e.stopPropagation();
    setSelectedDate(date);
    const dateKey = date.format('YYYY-MM-DD');
    setCurrentSchedule(assignments[dateKey] || null);
    setCurrentNote(dateNotes[dateKey] || '');
    setDateModalVisible(true);
  };

  const handleSaveDateAssignment = () => {
    if (!selectedDate) return;

    const dateKey = selectedDate.format('YYYY-MM-DD');
    const newAssignments = { ...assignments };
    const newNotes = { ...dateNotes };

    // Update schedule assignment
    if (currentSchedule) {
      newAssignments[dateKey] = currentSchedule;
    } else {
      delete newAssignments[dateKey];
    }

    // Update notes
    if (currentNote && currentNote.trim()) {
      newNotes[dateKey] = currentNote.trim();
    } else {
      delete newNotes[dateKey];
    }

    handleAssignmentsChange(newAssignments);
    setDateNotes(newNotes);
    setDateModalVisible(false);

    if (currentSchedule === 'NO_SCHOOL') {
      message.success('Marked as No School');
    } else if (currentSchedule) {
      const schedule = bellSchedules.find(s => s.id === currentSchedule);
      message.success(`Assigned ${schedule?.name || 'schedule'}`);
    } else {
      message.success('Assignment cleared');
    }
  };

  const handleClearDateAssignment = () => {
    if (!selectedDate) return;

    const dateKey = selectedDate.format('YYYY-MM-DD');
    const newAssignments = { ...assignments };
    const newNotes = { ...dateNotes };

    delete newAssignments[dateKey];
    delete newNotes[dateKey];

    handleAssignmentsChange(newAssignments);
    setDateNotes(newNotes);
    setCurrentSchedule(null);
    setCurrentNote('');

    message.success('Cleared assignment and notes');
  };

  const handleDayClickInEditor = (date) => {
    // Don't allow assignment to weekends
    if (date.day() === 0 || date.day() === 6) {
      return;
    }

    if (selectedScheduleForPainting) {
      const dateKey = date.format('YYYY-MM-DD');
      const newAssignments = { ...assignments };

      if (selectedScheduleForPainting === 'CLEAR_DAY') {
        // Clear the day's assignment
        delete newAssignments[dateKey];
      } else {
        newAssignments[dateKey] = selectedScheduleForPainting;
      }
      handleAssignmentsChange(newAssignments);
    }
  };

  const handleDayDragOver = (e) => {
    e.preventDefault();
  };

  const handleDayDrop = (e, date) => {
    e.preventDefault();

    // Don't allow assignment to weekends
    if (date.day() === 0 || date.day() === 6) {
      setDraggedSchedule(null);
      return;
    }

    if (draggedSchedule) {
      const dateKey = date.format('YYYY-MM-DD');
      const newAssignments = { ...assignments };

      if (draggedSchedule.id === 'CLEAR_DAY') {
        // Clear the day's assignment
        delete newAssignments[dateKey];
      } else {
        newAssignments[dateKey] = draggedSchedule.id;
      }
      handleAssignmentsChange(newAssignments);
      setDraggedSchedule(null);
    }
  };

  const handleClearMonth = (month) => {
    const monthStart = month.startOf('month');
    const monthEnd = month.endOf('month');
    const newAssignments = { ...assignments };
    const newNotes = { ...dateNotes };
    let current = monthStart;
    let count = 0;

    while (current.isBefore(monthEnd) || current.isSame(monthEnd, 'day')) {
      const dateKey = current.format('YYYY-MM-DD');
      if (newAssignments[dateKey]) {
        delete newAssignments[dateKey];
        count++;
      }
      if (newNotes[dateKey]) {
        delete newNotes[dateKey];
      }
      current = current.add(1, 'day');
    }

    handleAssignmentsChange(newAssignments);
    setDateNotes(newNotes);
    message.success(`Cleared ${count} assignments from ${month.format('MMMM YYYY')}`);
  };



  const getScheduleForDate = (date) => {
    const dateKey = date.format('YYYY-MM-DD');
    return assignments[dateKey];
  };

  // Get color for schedule based on name detection (same logic as bell schedule builder)
  const getScheduleColor = (scheduleId) => {
    if (!scheduleId) return '#d9d9d9';

    const schedule = bellSchedules.find(s => s.id === scheduleId);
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
    const index = bellSchedules.findIndex(s => s.id === scheduleId);
    return defaultColors[index % defaultColors.length];
  };

  const dateCellRender = (date) => {
    const scheduleId = getScheduleForDate(date);
    const dateKey = date.format('YYYY-MM-DD');
    const hasNote = dateNotes[dateKey] && dateNotes[dateKey].trim();

    return (
      <div
        onClick={(e) => handleDateClick(date, e)}
        style={{
          padding: '2px 4px',
          cursor: 'pointer',
          minHeight: '40px',
          width: '100%'
        }}
      >
        {scheduleId === 'NO_SCHOOL' ? (
          <Badge
            color="#8c8c8c"
            text={<Text style={{ fontSize: 11 }}>No School</Text>}
          />
        ) : scheduleId ? (
          <Badge
            color={getScheduleColor(scheduleId)}
            text={<Text style={{ fontSize: 11 }}>{bellSchedules.find(s => s.id === scheduleId)?.name}</Text>}
          />
        ) : null}
        {hasNote && (
          <div style={{ fontSize: 10, color: '#8c8c8c', marginTop: 2 }}>
            📝
          </div>
        )}
      </div>
    );
  };

  const getAssignedDatesCount = () => {
    return Object.keys(assignments).length;
  };

  const getDateRangeFromSessions = () => {
    if (!sessions || sessions.length === 0) return { start: dayjs(), end: dayjs().add(180, 'day') };

    const dates = sessions.reduce((acc, session) => {
      if (session.start_date) acc.push(dayjs(session.start_date));
      if (session.end_date) acc.push(dayjs(session.end_date));
      return acc;
    }, []);

    if (dates.length === 0) return { start: dayjs(), end: dayjs().add(180, 'day') };

    return {
      start: dayjs.min(dates),
      end: dayjs.max(dates)
    };
  };

  const { start: schoolYearStart, end: schoolYearEnd } = getDateRangeFromSessions();

  if (bellSchedules.length === 0) {
    return (
      <Alert
        message="No Bell Schedules Available"
        description="Please create at least one bell schedule in the previous step before assigning dates."
        type="warning"
        showIcon
      />
    );
  }

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <Title level={4} style={{ marginBottom: 4 }}>Assign Schedules to Calendar</Title>
        <Text type="secondary" style={{ fontSize: 13 }}>
          Map your bell schedules to specific dates throughout the school year
        </Text>
      </div>

      {showTip && (
        <Alert
          message="Assign Schedules Month-by-Month"
          description={
            <div>
              <p style={{ marginBottom: 12, fontWeight: 500 }}>
                📅 <strong>How this works:</strong> Navigate through each month and assign your bell schedules to specific dates.
                Pawse will use these assignments to know which schedule runs on each day of the school year.
              </p>
              <p style={{ marginBottom: 8 }}>
                <strong>Two ways to assign:</strong> Drag schedules onto days, or click a schedule to select it,
                then click multiple days to paint quickly. Use "No School" for holidays and breaks.
              </p>
              <p style={{ marginBottom: 0, fontSize: 13, color: '#666' }}>
                💡 <strong>Tip:</strong> Weekends are disabled to prevent accidental assignments. You can always
                come back and adjust dates later in the Calendar Manager.
              </p>
            </div>
          }
          type="info"
          showIcon
          closable
          onClose={() => setShowTip(false)}
          style={{ marginBottom: 12 }}
        />
      )}

      {/* Schedule Palette */}
      <Card size="small" style={{ marginBottom: 12 }}>
        <Space direction="vertical" style={{ width: '100%' }} size="small">
          <div>
            <Text strong style={{ fontSize: 14 }}>Bell Schedules - Drag onto days or click to select:</Text>
            <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              {bellSchedules.map(schedule => (
                <div
                  key={schedule.id}
                  draggable
                  onDragStart={() => setDraggedSchedule(schedule)}
                  onDragEnd={() => setDraggedSchedule(null)}
                  onClick={() => setSelectedScheduleForPainting(
                    selectedScheduleForPainting === schedule.id ? null : schedule.id
                  )}
                  style={{
                    padding: '8px 12px',
                    background: selectedScheduleForPainting === schedule.id ? getScheduleColor(schedule.id) : '#f0f0f0',
                    color: selectedScheduleForPainting === schedule.id ? 'white' : '#000',
                    borderRadius: '4px',
                    cursor: 'grab',
                    border: selectedScheduleForPainting === schedule.id ? '2px solid #000' : '2px solid transparent',
                    fontWeight: selectedScheduleForPainting === schedule.id ? 600 : 400,
                    fontSize: 13,
                    transition: 'all 0.2s',
                    userSelect: 'none'
                  }}
                >
                  {schedule.name}
                </div>
              ))}
              <div
                draggable
                onDragStart={() => setDraggedSchedule({ id: 'NO_SCHOOL' })}
                onDragEnd={() => setDraggedSchedule(null)}
                onClick={() => setSelectedScheduleForPainting(
                  selectedScheduleForPainting === 'NO_SCHOOL' ? null : 'NO_SCHOOL'
                )}
                style={{
                  padding: '8px 12px',
                  background: selectedScheduleForPainting === 'NO_SCHOOL' ? '#8c8c8c' : '#f0f0f0',
                  color: selectedScheduleForPainting === 'NO_SCHOOL' ? 'white' : '#000',
                  borderRadius: '4px',
                  cursor: 'grab',
                  border: selectedScheduleForPainting === 'NO_SCHOOL' ? '2px solid #000' : '2px solid transparent',
                  fontWeight: selectedScheduleForPainting === 'NO_SCHOOL' ? 600 : 400,
                  fontSize: 13,
                  transition: 'all 0.2s',
                  userSelect: 'none'
                }}
              >
                🚫 No School
              </div>
              <div
                draggable
                onDragStart={() => setDraggedSchedule({ id: 'CLEAR_DAY' })}
                onDragEnd={() => setDraggedSchedule(null)}
                onClick={() => setSelectedScheduleForPainting(
                  selectedScheduleForPainting === 'CLEAR_DAY' ? null : 'CLEAR_DAY'
                )}
                style={{
                  padding: '8px 12px',
                  background: selectedScheduleForPainting === 'CLEAR_DAY' ? '#ff4d4f' : '#fff1f0',
                  color: selectedScheduleForPainting === 'CLEAR_DAY' ? 'white' : '#ff4d4f',
                  borderRadius: '4px',
                  cursor: 'grab',
                  border: selectedScheduleForPainting === 'CLEAR_DAY' ? '2px solid #000' : '2px solid #ffccc7',
                  fontWeight: selectedScheduleForPainting === 'CLEAR_DAY' ? 600 : 400,
                  fontSize: 13,
                  transition: 'all 0.2s',
                  userSelect: 'none'
                }}
              >
                ✕ Clear Day
              </div>
            </div>
          </div>
        </Space>
      </Card>

      {/* Month Navigation and Clear */}
      <div className={styles.monthNav}>
        <Button onClick={() => setEditorMonth(editorMonth.subtract(1, 'month'))}>
          ← Prev
        </Button>
        <Text strong style={{ fontSize: 16 }}>{editorMonth.format('MMMM YYYY')}</Text>
        <div className={styles.monthButtons}>
          <Button type="primary" onClick={() => setEditorMonth(editorMonth.add(1, 'month'))}>
            Next →
          </Button>
          {getAssignedDatesCount() > 0 && (
            <Popconfirm
              title={`Clear all assignments from ${editorMonth.format('MMMM YYYY')}?`}
              description="This will delete all schedules assigned to this month. This action cannot be undone."
              onConfirm={() => handleClearMonth(editorMonth)}
              okText="Yes, Clear Month"
              cancelText="Cancel"
              okButtonProps={{ danger: true }}
            >
              <Button danger>
                Clear
              </Button>
            </Popconfirm>
          )}
        </div>
      </div>

      {/* Month Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(7, 1fr)',
        gap: 6,
        marginBottom: 12
      }}>
        {/* Day headers */}
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
          <div key={day} style={{
            padding: '6px',
            textAlign: 'center',
            fontWeight: 600,
            color: '#8c8c8c',
            fontSize: 11
          }}>
            {day}
          </div>
        ))}

        {/* Empty cells for days before month starts */}
        {Array(editorMonth.startOf('month').day()).fill(null).map((_, idx) => (
          <div key={`empty-${idx}`} style={{ minHeight: '70px' }} />
        ))}

        {/* Days of the month */}
        {Array(editorMonth.daysInMonth()).fill(null).map((_, dayIndex) => {
          const date = editorMonth.date(dayIndex + 1);
          const dateKey = date.format('YYYY-MM-DD');
          const scheduleId = assignments[dateKey];
          const isWeekend = date.day() === 0 || date.day() === 6;
          const isToday = date.isSame(dayjs(), 'day');

          return (
            <div
              key={dayIndex}
              onClick={() => handleDayClickInEditor(date)}
              onDragOver={handleDayDragOver}
              onDrop={(e) => handleDayDrop(e, date)}
              style={{
                minHeight: '70px',
                padding: '6px',
                border: isToday ? '2px solid #1890ff' : '1px solid #d9d9d9',
                borderRadius: '4px',
                background: isWeekend ? '#f5f5f5' : (isToday ? '#e6f7ff' : 'white'),
                cursor: isWeekend ? 'not-allowed' : (selectedScheduleForPainting ? 'pointer' : 'default'),
                opacity: isWeekend ? 0.6 : 1,
                transition: 'all 0.2s',
                position: 'relative',
                boxShadow: isToday ? '0 0 0 1px #1890ff' : 'none'
              }}
            >
              <div style={{ fontSize: 11, fontWeight: isToday ? 700 : 500, marginBottom: 3, color: isToday ? '#1890ff' : 'inherit' }}>
                {dayIndex + 1}
              </div>
              {scheduleId && (
                <div style={{
                  padding: '3px 5px',
                  background: scheduleId === 'NO_SCHOOL' ? '#8c8c8c' : getScheduleColor(scheduleId),
                  color: 'white',
                  borderRadius: '3px',
                  fontSize: 9,
                  fontWeight: 500,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}>
                  {scheduleId === 'NO_SCHOOL' ? 'No School' : bellSchedules.find(s => s.id === scheduleId)?.name}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Date Editor Modal */}
      <Modal
        title={selectedDate ? `Edit ${selectedDate.format('MMMM D, YYYY')}` : 'Edit Date'}
        open={dateModalVisible}
        onOk={handleSaveDateAssignment}
        onCancel={() => setDateModalVisible(false)}
        okText="Save"
        width={500}
      >
        <Space direction="vertical" style={{ width: '100%' }} size="large">
          <div>
            <Text strong>Bell Schedule:</Text>
            <Select
              style={{ width: '100%', marginTop: 8 }}
              placeholder="Select a bell schedule or mark as no school"
              value={currentSchedule}
              onChange={setCurrentSchedule}
              allowClear
              options={[
                { value: 'NO_SCHOOL', label: '🚫 No School', style: { fontWeight: 500 } },
                { type: 'divider' },
                ...bellSchedules.map(s => ({
                  value: s.id,
                  label: s.name
                }))
              ]}
            />
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 6 }}>
              Leave empty if this date hasn't been scheduled yet
            </Text>
          </div>

          <div>
            <Text strong>Notes (optional):</Text>
            <Input.TextArea
              style={{ marginTop: 8 }}
              placeholder="Add notes for this day (e.g., 'Early release at 1:30 PM', 'Assembly 2nd period')"
              value={currentNote}
              onChange={(e) => setCurrentNote(e.target.value)}
              rows={3}
              maxLength={200}
              showCount
            />
          </div>

          {(currentSchedule || currentNote) && (
            <Button
              danger
              block
              onClick={handleClearDateAssignment}
            >
              Clear Assignment & Notes
            </Button>
          )}
        </Space>
      </Modal>

    </div>
  );
}

export default CalendarAssignment;
