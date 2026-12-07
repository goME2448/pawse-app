/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ClassPeriodAssignment.jsx
 * @description Two-panel drag-drop interface for assigning EdLink classes
 *              to bell schedule periods
 * @module portal/components/setup/ClassPeriodAssignment
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { Row, Col, Card, Input, Select, Space, Typography, Tag, Collapse, Empty, Spin, Alert, message, Button } from 'antd';
import { SearchOutlined, AppstoreOutlined, ClockCircleOutlined, BookOutlined, CheckCircleOutlined, UserOutlined, TeamOutlined, HolderOutlined, CalendarOutlined } from '@ant-design/icons';
import api from '../../services/api';
import styles from './ClassPeriodAssignment.module.css';

const { Title, Text } = Typography;
const { Panel } = Collapse;

/**
 * Class Period Assignment Component - Drag & Drop Interface
 *
 * Two-panel layout:
 * LEFT: Courses grouped by course, showing sections
 * RIGHT: Period bins where sections are assigned
 */
function ClassPeriodAssignment({ value, onChange, bellSchedules = [], hideHelp = false }) {
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [assignments, setAssignments] = useState(value || {});
  const [sessions, setSessions] = useState([]);
  const [selectedSessionIds, setSelectedSessionIds] = useState([]);
  const [searchText, setSearchText] = useState('');
  const [debouncedSearchText, setDebouncedSearchText] = useState('');
  const [showTip, setShowTip] = useState(!hideHelp);
  const [draggedSection, setDraggedSection] = useState(null);
  const [dragOverPeriod, setDragOverPeriod] = useState(null);
  const [expandedPeriods, setExpandedPeriods] = useState({});
  const [selectedSection, setSelectedSection] = useState(null);

  // Debounce search text to reduce re-renders while typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchText(searchText);
    }, 300);

    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    fetchData();
  }, []);

  // Sync internal state with value prop when it changes
  useEffect(() => {
    setAssignments(value || {});
  }, [value]);

  // Memoize instructional periods to avoid recalculating
  const periods = useMemo(() => {
    const periodNames = new Set();
    bellSchedules.forEach(schedule => {
      schedule.periods?.forEach(period => {
        // Only include instructional periods (class type)
        if (period.period_name && period.period_type === 'class') {
          periodNames.add(period.period_name);
        }
      });
    });
    return Array.from(periodNames).sort();
  }, [bellSchedules]);

  const fetchData = async () => {
    try {
      setLoading(true);

      // Fetch classes and sessions
      const [classesRes, sessionsRes] = await Promise.all([
        api.get('/class-instances'),
        api.get('/class-instances/sessions')
      ]);

      setClasses(classesRes.data);
      setSessions(sessionsRes.data);

      // Default all sessions to selected
      setSelectedSessionIds(sessionsRes.data.map(s => s._id));

      // Pre-populate assignments from DB only if parent has no data yet (first-time setup)
      // value prop is the source of truth — never merge DB data on top of it,
      // because that would re-add assignments the user intentionally removed
      if (!value || Object.keys(value).length === 0) {
        const existingAssignments = {};
        classesRes.data.forEach((cls) => {
          if (cls.period_names && cls.period_names.length > 0) {
            existingAssignments[cls._id] = cls.period_names[0];
          }
        });

        if (Object.keys(existingAssignments).length > 0) {
          setAssignments(existingAssignments);
          if (onChange) {
            onChange(existingAssignments);
          }
        }
      } else {
        setAssignments(value);
      }
    } catch (err) {
      console.error('Error fetching data:', err);
      setError('Failed to load classes. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleAssignmentChange = (classId, periodName) => {
    const newAssignments = { ...assignments };
    if (periodName) {
      newAssignments[classId] = periodName;
    } else {
      delete newAssignments[classId];
    }
    setAssignments(newAssignments);
    if (onChange) {
      onChange(newAssignments);
    }
  };

  // Memoize filtered classes to avoid re-filtering on every render
  const filteredClasses = useMemo(() => {
    let filtered = classes;

    // Filter by selected sessions
    if (selectedSessionIds.length > 0 && selectedSessionIds.length < sessions.length) {
      filtered = filtered.filter((cls) => {
        if (!cls.session_ids || cls.session_ids.length === 0) return true;
        return cls.session_ids.some(sessionId =>
          selectedSessionIds.includes(sessionId._id || sessionId)
        );
      });
    }

    // Filter by search text (debounced)
    if (debouncedSearchText) {
      const searchLower = debouncedSearchText.toLowerCase();
      filtered = filtered.filter((cls) => {
        // Search by class name
        if (cls.name?.toLowerCase().includes(searchLower)) return true;

        // Search by course name
        if (cls.course_id?.name?.toLowerCase().includes(searchLower)) return true;

        // Search by teacher name
        if (cls.teachers?.some(t => t.name?.toLowerCase().includes(searchLower))) return true;

        return false;
      });
    }

    return filtered;
  }, [classes, selectedSessionIds, sessions.length, debouncedSearchText]);

  // Memoize grouped courses
  const groupedCourses = useMemo(() => {
    const grouped = {};

    filteredClasses.forEach(cls => {
      const courseKey = cls.course_id?._id || 'unknown';
      if (!grouped[courseKey]) {
        grouped[courseKey] = {
          course_id: cls.course_id,
          sections: []
        };
      }
      grouped[courseKey].sections.push(cls);
    });

    return Object.values(grouped).sort((a, b) => {
      const aName = a.course_id?.name || '';
      const bName = b.course_id?.name || '';
      return aName.localeCompare(bName);
    });
  }, [filteredClasses]);

  // Get classes assigned to a specific period
  const getClassesForPeriod = (periodName) => {
    return classes.filter(cls => assignments[cls._id] === periodName);
  };

  // Drag and drop handlers
  const handleDragStart = (section) => {
    setDraggedSection(section);
  };

  const handleDragOver = (e, periodName) => {
    e.preventDefault();
    setDragOverPeriod(periodName);
  };

  const handleDragLeave = () => {
    setDragOverPeriod(null);
  };

  const handleDrop = (e, periodName) => {
    e.preventDefault();
    if (draggedSection) {
      handleAssignmentChange(draggedSection._id, periodName);
      message.success(`Assigned ${draggedSection.name} to ${periodName}`);
      setDraggedSection(null);
    }
    setDragOverPeriod(null);
  };

  const handleDragEnd = () => {
    setDraggedSection(null);
    setDragOverPeriod(null);
  };

  const togglePeriodExpanded = (periodName) => {
    setExpandedPeriods(prev => ({
      ...prev,
      [periodName]: !prev[periodName]
    }));
  };

  const handleSectionClick = (section) => {
    // Toggle selection: if already selected, deselect; otherwise select
    if (selectedSection?._id === section._id) {
      setSelectedSection(null);
    } else {
      setSelectedSection(section);
    }
  };

  const handlePeriodClick = (periodName) => {
    if (selectedSection) {
      handleAssignmentChange(selectedSection._id, periodName);
      message.success(`Assigned ${selectedSection.name} to ${periodName}`);
      setSelectedSection(null);
    }
  };

  // Memoize assignment stats
  const stats = useMemo(() => {
    const total = filteredClasses.length;
    const assigned = filteredClasses.filter(cls => assignments[cls._id]).length;
    const unassigned = total - assigned;
    return { total, assigned, unassigned };
  }, [filteredClasses, assignments]);

  // Color detection function (matches BellScheduleBuilder logic)
  const getScheduleColor = (schedule) => {
    if (!schedule) return '#d9d9d9';

    const nameLower = schedule.name.toLowerCase();

    // Color word mapping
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
      'lime': '#a0d911',
      'magenta': '#eb2f96',
      'violet': '#722ed1',
      'indigo': '#597ef7',
      'teal': '#13c2c2',
      'navy': '#003a8c',
      'maroon': '#a8071a',
      'brown': '#8c5e3a',
      'gray': '#8c8c8c',
      'grey': '#8c8c8c',
      'silver': '#bfbfbf',
      'white': '#ffffff'
    };

    // Check for color words in schedule name
    for (const [colorName, colorValue] of Object.entries(colorMap)) {
      if (nameLower.includes(colorName)) {
        return colorValue;
      }
    }

    // Check for A/B/C/D patterns
    if (nameLower.includes(' a') || nameLower.endsWith(' a') || nameLower === 'a day' || nameLower.includes('a-day')) {
      return '#1890ff'; // Blue for A
    }
    if (nameLower.includes(' b') || nameLower.endsWith(' b') || nameLower === 'b day' || nameLower.includes('b-day')) {
      return '#52c41a'; // Green for B
    }
    if (nameLower.includes(' c') || nameLower.endsWith(' c') || nameLower === 'c day' || nameLower.includes('c-day')) {
      return '#fa8c16'; // Orange for C
    }
    if (nameLower.includes(' d') || nameLower.endsWith(' d') || nameLower === 'd day' || nameLower.includes('d-day')) {
      return '#722ed1'; // Purple for D
    }

    // Default rotation of colors based on schedule index
    const defaultColors = ['#1890ff', '#52c41a', '#fa8c16', '#722ed1', '#eb2f96', '#13c2c2'];
    const index = bellSchedules.findIndex(s => s.id === schedule.id);
    return index >= 0 ? defaultColors[index % defaultColors.length] : '#d9d9d9';
  };

  // Get the color for a period based on which schedule(s) it appears in
  const getPeriodColor = (periodName) => {
    // Find the first schedule that contains this period
    const schedule = bellSchedules.find(sched =>
      sched.periods?.some(p => p.period_name === periodName && p.period_type === 'class')
    );

    return schedule ? getScheduleColor(schedule) : '#d9d9d9';
  };

  // Convert 24-hour time to 12-hour format
  const formatTime = (time) => {
    if (!time) return '';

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

  // Get time range for a period from the first schedule that contains it
  const getPeriodTimeRange = (periodName) => {
    for (const schedule of bellSchedules) {
      const period = schedule.periods?.find(
        p => p.period_name === periodName && p.period_type === 'class'
      );
      if (period && period.start_time && period.end_time) {
        return `${formatTime(period.start_time)} - ${formatTime(period.end_time)}`;
      }
    }
    return null;
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 40 }}>
        <Spin size="large" tip="Loading classes..." />
      </div>
    );
  }

  if (error) {
    return (
      <Alert
        message="Error Loading Classes"
        description={error}
        type="error"
        showIcon
      />
    );
  }

  if (periods.length === 0) {
    return (
      <Alert
        message="No Instructional Periods Available"
        description="Please create at least one instructional period (Class Period type) in the bell schedule step before assigning classes."
        type="warning"
        showIcon
      />
    );
  }

  return (
    <div>
      {showTip && (
        <Alert
          message="Assign classes to periods"
          description={
            <div>
              <p style={{ marginBottom: 12, fontWeight: 500 }}>
                📚 <strong>Final step:</strong> Assign class sections to periods using drag-and-drop OR click-to-assign.
                Each section can only be assigned to one period.
              </p>
              <p style={{ marginBottom: 8 }}>
                <strong>Two ways to assign:</strong> Drag sections to period bins, or click a section then click a period.
              </p>
              <p style={{ marginBottom: 0, fontSize: 13, color: '#666' }}>
                💡 <strong>Tip:</strong> You can skip classes for now and assign them later in the Calendar Manager.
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

      {/* Progress Summary */}
      <Alert
        message={`Progress: ${stats.assigned} / ${stats.total} classes assigned`}
        description={
          stats.unassigned > 0 ? (
            <Text>{stats.unassigned} classes still need period assignments.</Text>
          ) : (
            <Text type="success">All classes have been assigned to periods!</Text>
          )
        }
        type={stats.unassigned > 0 ? 'info' : 'success'}
        icon={stats.unassigned > 0 ? <AppstoreOutlined /> : <CheckCircleOutlined />}
        showIcon
        style={{ marginBottom: 20 }}
      />

      {/* Selected Section Banner */}
      {selectedSection && (
        <Alert
          message={
            <Space>
              <Text>Selected:</Text>
              <Text strong>{selectedSection.name}</Text>
              <Text type="secondary">• Click a period to assign, or click the section again to deselect</Text>
            </Space>
          }
          type="warning"
          showIcon
          closable
          onClose={() => setSelectedSection(null)}
          style={{ marginBottom: 16 }}
        />
      )}

      {/* Filters */}
      <Card size="small" style={{ marginBottom: 16 }}>
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <Row gutter={[16, 12]} className={styles.filterRow}>
            <Col span={14}>
              <Text strong>Search:</Text>
              <Input
                placeholder="Search by courses, classes or teachers"
                prefix={<SearchOutlined />}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                allowClear
                style={{ marginTop: 8 }}
              />
            </Col>
            <Col span={10}>
              <Text strong>Session:</Text>
              <Select
                mode="multiple"
                placeholder="All sessions"
                value={selectedSessionIds}
                onChange={setSelectedSessionIds}
                style={{ width: '100%', marginTop: 8 }}
                options={sessions.map(s => ({
                  label: s.name,
                  value: s._id
                }))}
                maxTagCount={1}
              />
            </Col>
          </Row>
        </Space>
      </Card>

      {/* Two-Panel Layout */}
      <Row gutter={[16, 16]} className={styles.panelRow}>
        {/* LEFT PANEL: Course Library */}
        <Col span={12}>
          <Card
            title={
              <Space>
                <BookOutlined />
                <span>Courses & Sections</span>
                <Tag color="blue">{groupedCourses.length} courses</Tag>
              </Space>
            }
            size="small"
            className={styles.panelCard}
            style={{ height: 600, overflowY: 'auto' }}
          >
            {groupedCourses.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="No courses found with current filters"
              />
            ) : (
              <Collapse
                accordion={false}
                style={{ background: 'white', border: 'none' }}
              >
                {groupedCourses.map(({ course_id, sections }) => {
                  const assignedCount = sections.filter(s => assignments[s._id]).length;
                  return (
                    <Panel
                      header={
                        <Space>
                          <Text strong>{course_id?.name || 'Unknown Course'}</Text>
                          <Tag color={assignedCount === sections.length ? 'green' : 'orange'}>
                            {sections.length} section{sections.length !== 1 ? 's' : ''}
                          </Tag>
                          {assignedCount > 0 && (
                            <Tag color="blue">{assignedCount} assigned</Tag>
                          )}
                        </Space>
                      }
                      key={course_id?._id || 'unknown'}
                    >
                      <Space direction="vertical" style={{ width: '100%' }} size="small">
                        {sections.map(section => {
                          const isAssigned = !!assignments[section._id];
                          const isDragging = draggedSection?._id === section._id;
                          const isSelected = selectedSection?._id === section._id;
                          const teacherNames = section.teachers?.map(t => t.name).join(', ') || 'No teacher assigned';
                          const studentCount = section.student_count || 0;
                          const sessionNames = section.session_ids?.map(s => s.name).join(', ') || 'No session';

                          return (
                            <div
                              key={section._id}
                              draggable
                              onDragStart={() => handleDragStart(section)}
                              onDragEnd={handleDragEnd}
                              onClick={() => handleSectionClick(section)}
                              style={{
                                display: 'flex',
                                alignItems: 'stretch',
                                background: isSelected ? '#fffbe6' : (isAssigned ? '#f0f5ff' : 'white'),
                                border: isSelected ? '2px solid #faad14' : (isAssigned ? '1px solid #1890ff' : '1px solid #e8e8e8'),
                                borderRadius: '6px',
                                cursor: isDragging ? 'grabbing' : 'pointer',
                                transition: 'all 0.2s',
                                boxShadow: isSelected ? '0 2px 8px rgba(250,173,20,0.3)' : (isDragging ? '0 4px 12px rgba(0,0,0,0.15)' : '0 1px 2px rgba(0,0,0,0.05)'),
                                opacity: isDragging ? 0.5 : 1,
                                transform: isDragging ? 'scale(0.95)' : 'scale(1)',
                                overflow: 'hidden'
                              }}
                            >
                              {/* Grab Handle */}
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: 28,
                                  background: isAssigned ? '#d9e8ff' : '#f5f5f5',
                                  borderRight: isAssigned ? '1px solid #adc6ff' : '1px solid #e8e8e8',
                                  flexShrink: 0
                                }}
                              >
                                <HolderOutlined style={{ color: '#8c8c8c', fontSize: 14 }} />
                              </div>

                              {/* Card Content */}
                              <div style={{ flex: 1, padding: '10px 12px' }}>
                                <div style={{ marginBottom: 6 }}>
                                  <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                                    <Text strong style={{ fontSize: 13 }}>{section.name}</Text>
                                    {isAssigned && (
                                      <Tag color="blue" style={{ fontSize: 11, margin: 0 }}>
                                        {assignments[section._id]}
                                      </Tag>
                                    )}
                                  </Space>
                                </div>
                                <Space direction="vertical" size={2} style={{ width: '100%' }}>
                                  <Space size={12} style={{ fontSize: 12 }}>
                                    <Space size={4}>
                                      <UserOutlined style={{ color: '#8c8c8c', fontSize: 11 }} />
                                      <Text type="secondary" style={{ fontSize: 12 }}>
                                        {teacherNames}
                                      </Text>
                                    </Space>
                                    <Space size={4}>
                                      <TeamOutlined style={{ color: '#8c8c8c', fontSize: 11 }} />
                                      <Text type="secondary" style={{ fontSize: 12 }}>
                                        {studentCount} student{studentCount !== 1 ? 's' : ''}
                                      </Text>
                                    </Space>
                                  </Space>
                                  <Space size={4}>
                                    <CalendarOutlined style={{ color: '#8c8c8c', fontSize: 11 }} />
                                    <Text type="secondary" style={{ fontSize: 12 }}>
                                      {sessionNames}
                                    </Text>
                                  </Space>
                                </Space>
                              </div>
                            </div>
                          );
                        })}
                      </Space>
                    </Panel>
                  );
                })}
              </Collapse>
            )}
          </Card>
        </Col>

        {/* RIGHT PANEL: Period Bins */}
        <Col span={12}>
          <Card
            title={
              <Space>
                <ClockCircleOutlined />
                <span>Instructional Periods</span>
                <Tag color="green">{periods.length} periods</Tag>
              </Space>
            }
            size="small"
            className={styles.panelCard}
            style={{ height: 600, overflowY: 'auto' }}
          >
            <Space direction="vertical" style={{ width: '100%' }} size="middle">
              {periods.map(periodName => {
                const assignedClasses = getClassesForPeriod(periodName);
                const periodColor = getPeriodColor(periodName);
                const timeRange = getPeriodTimeRange(periodName);
                const isHovered = dragOverPeriod === periodName;
                const isDraggingActive = !!draggedSection;
                const hasSelectedSection = !!selectedSection;

                return (
                  <div
                    key={periodName}
                    onDragOver={(e) => handleDragOver(e, periodName)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, periodName)}
                    onClick={() => handlePeriodClick(periodName)}
                    style={{
                      padding: 12,
                      background: isHovered ? '#e6f7ff' : (hasSelectedSection ? '#fffbe6' : '#fafafa'),
                      border: isHovered
                        ? `2px solid ${periodColor}`
                        : (isDraggingActive || hasSelectedSection)
                          ? '2px dashed #91d5ff'
                          : '2px dashed #d9d9d9',
                      borderRadius: '8px',
                      minHeight: 80,
                      transition: 'all 0.2s',
                      boxShadow: isHovered ? `0 2px 8px ${periodColor}33` : 'none',
                      transform: isHovered ? 'scale(1.02)' : 'scale(1)',
                      cursor: hasSelectedSection ? 'pointer' : 'default'
                    }}
                  >
                    <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Space size={8}>
                        <div
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: '50%',
                            backgroundColor: periodColor,
                            flexShrink: 0
                          }}
                        />
                        <Text strong>{periodName}</Text>
                        {timeRange && (
                          <Text type="secondary" style={{ fontSize: 11 }}>
                            ({timeRange})
                          </Text>
                        )}
                      </Space>
                      <Tag color={assignedClasses.length > 0 ? 'blue' : 'default'}>
                        {assignedClasses.length} class{assignedClasses.length !== 1 ? 'es' : ''}
                      </Tag>
                    </div>
                    {assignedClasses.length === 0 ? (
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {hasSelectedSection ? 'Click to assign selected class...' : 'Drop classes here...'}
                      </Text>
                    ) : (
                      <div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {(expandedPeriods[periodName] ? assignedClasses : assignedClasses.slice(0, 6)).map(cls => {
                            const teacherNames = cls.teachers?.map(t => t.name).join(', ') || 'No teacher';
                            const studentCount = cls.student_count || 0;

                            return (
                              <div
                                key={cls._id}
                                title={`${cls.name}\n${teacherNames} • ${studentCount} student${studentCount !== 1 ? 's' : ''}`}
                                style={{
                                  padding: '4px 8px',
                                  background: 'white',
                                  border: '1px solid #e8e8e8',
                                  borderRadius: '4px',
                                  fontSize: 11,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  maxWidth: '100%'
                                }}
                              >
                                <span style={{
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  maxWidth: 180
                                }}>
                                  {cls.name}
                                </span>
                                <span
                                  onClick={(e) => { e.stopPropagation(); handleAssignmentChange(cls._id, null); }}
                                  style={{
                                    cursor: 'pointer',
                                    color: '#8c8c8c',
                                    fontSize: 10,
                                    lineHeight: 1,
                                    padding: '0 2px',
                                    ':hover': { color: '#ff4d4f' }
                                  }}
                                >
                                  ✕
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        {assignedClasses.length > 6 && (
                          <Button
                            type="link"
                            size="small"
                            onClick={() => togglePeriodExpanded(periodName)}
                            style={{ padding: '4px 0', height: 'auto', fontSize: 11, marginTop: 6 }}
                          >
                            {expandedPeriods[periodName]
                              ? 'Show less'
                              : `Show ${assignedClasses.length - 6} more`}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </Space>
          </Card>
        </Col>
      </Row>
    </div>
  );
}

export default ClassPeriodAssignment;
