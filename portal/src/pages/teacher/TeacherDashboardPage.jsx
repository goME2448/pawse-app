/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TeacherDashboardPage.jsx
 * @description Teacher's daily schedule view with real-time period cards,
 *              student compliance desk grid, and exception management
 * @module portal/pages/teacher/TeacherDashboardPage
 */

import React, { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Card, Typography, Tag, Space, Button, Alert, Spin, Progress, Empty, Divider, DatePicker, Modal, Radio, Popconfirm } from 'antd';
import { ClockCircleOutlined, TeamOutlined, SafetyOutlined, ReloadOutlined, CoffeeOutlined, CheckCircleOutlined, CalendarOutlined, LockOutlined, UnlockOutlined, FileProtectOutlined, StarFilled, CloseCircleOutlined, ExclamationCircleOutlined, PlusOutlined, MinusOutlined } from '@ant-design/icons';
import api from '../../services/api';
import { useOutletContext } from 'react-router-dom';
import CreateExceptionModal from '../../components/shared/CreateExceptionModal';
import SendAnnouncementModal from '../../components/shared/SendAnnouncementModal';
import SentAnnouncementsList from '../../components/shared/SentAnnouncementsList';
import { SoundOutlined } from '@ant-design/icons';
import StudentDeskGrid from '../../components/teacher/StudentDeskGrid';
import StudentDetailModal from '../../components/teacher/StudentDetailModal';
import NotificationBell from '../../components/teacher/NotificationBell';
import dayjs from 'dayjs';
import { formatDistanceToNow } from 'date-fns';
import { POLICY_APP_KEYS_MUSIC } from '../../config/policyItems';

const { Title, Text } = Typography;

/**
 * Teacher dashboard showing daily schedule with live updates
 *
 * Features:
 * - Timeline view of all periods for selected date
 * - Current period highlighting with progress bar
 * - Student desk grid showing compliance status
 * - Quick actions: grant exceptions, change class policy
 * - Date picker to view past/future schedules
 * - Smart refresh: instant update at period transitions, background poll every 60s
 *
 * @component
 * @returns {React.ReactElement} Teacher dashboard page
 *
 * @example
 * // Route: /teacher/dashboard
 * <TeacherDashboardPage />
 */
const TeacherDashboardPage = () => {
    useDocumentTitle('Dashboard');
    const { messageApi, teacherPermissions } = useOutletContext();
    const canGrantExceptions = teacherPermissions?.teacher_allow_full_access_exceptions !== false
        || (teacherPermissions?.teacher_exception_allowed_apps?.length > 0)
        || (teacherPermissions?.teacher_exception_allowed_categories?.length > 0)
        || teacherPermissions?.teacher_exception_allow_music_apps === true;
    const queryClient = useQueryClient();
    const [currentTime, setCurrentTime] = useState(new Date());
    const [exceptionModalVisible, setExceptionModalVisible] = useState(false);
    const [announcementModalVisible, setAnnouncementModalVisible] = useState(false);
    const [selectedPeriod, setSelectedPeriod] = useState(null);
    const [selectedDate, setSelectedDate] = useState(dayjs());
    const currentPeriodRef = useRef(null);
    const [policyModalVisible, setPolicyModalVisible] = useState(false);
    const [selectedPeriodForPolicy, setSelectedPeriodForPolicy] = useState(null);
    const [studentDetailModalVisible, setStudentDetailModalVisible] = useState(false);
    const [selectedStudent, setSelectedStudent] = useState(null);
    const [expandedPeriods, setExpandedPeriods] = useState(new Set());

    // Fetch dashboard data with auto-refresh
    const { data, isLoading, refetch, isFetching } = useQuery({
        queryKey: ['teacher-dashboard', selectedDate.format('YYYY-MM-DD')],
        queryFn: async () => {
            const response = await api.get('/teacher/dashboard-data', {
                params: {
                    date: selectedDate.format('YYYY-MM-DD')
                }
            });
            return response.data;
        },
        refetchInterval: selectedDate.isSame(dayjs(), 'day') ? 15000 : false,
    });

    // Fetch teacher's policies
    const { data: policiesData } = useQuery({
        queryKey: ['teacher-policies'],
        queryFn: async () => {
            const response = await api.get('/teacher/policies');
            return response.data;
        },
    });

    // Fetch active accommodation student IDs
    const { data: accommodationData } = useQuery({
        queryKey: ['active-accommodation-students'],
        queryFn: async () => {
            const response = await api.get('/accommodations/active-student-ids');
            return response.data;
        },
    });

    const studentsWithAccommodations = new Set(accommodationData?.studentIds || []);

    // Fetch ALL teacher classes (for announcement modal — not just today's schedule)
    const { data: allClassesData } = useQuery({
        queryKey: ['teacher-all-classes'],
        queryFn: async () => {
            const response = await api.get('/teacher/classes');
            return response.data;
        },
        staleTime: 5 * 60 * 1000,
    });

    // Update current time every second for progress bars
    useEffect(() => {
        const interval = setInterval(() => {
            setCurrentTime(new Date());
        }, 1000);
        return () => clearInterval(interval);
    }, []);

    // Auto-scroll to current period when data loads
    useEffect(() => {
        if (data && currentPeriodRef.current && selectedDate.isSame(dayjs(), 'day')) {
            // Small delay to ensure rendering is complete
            setTimeout(() => {
                currentPeriodRef.current?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'center'
                });
            }, 100);
        }
    }, [data, selectedDate]);

    // Auto-refresh at period boundaries (when periods start/end)
    useEffect(() => {
        if (!data?.schedule || !selectedDate.isSame(dayjs(), 'day')) return;

        const calculateNextTransition = () => {
            const now = new Date();
            const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

            // Find the next period transition (start or end)
            for (const period of data.schedule) {
                const [startH, startM] = period.periodDefinitionId.startTime.split(':').map(Number);
                const [endH, endM] = period.periodDefinitionId.endTime.split(':').map(Number);

                const startTime = new Date(today);
                startTime.setHours(startH, startM, 0, 0);

                const endTime = new Date(today);
                endTime.setHours(endH, endM, 0, 0);

                // If we're before this period starts, refresh when it starts
                if (now < startTime) {
                    return startTime;
                }

                // If we're in this period, refresh when it ends
                if (now >= startTime && now < endTime) {
                    return endTime;
                }
            }

            return null;
        };

        const nextTransition = calculateNextTransition();
        if (!nextTransition) return;

        const msUntilTransition = nextTransition.getTime() - Date.now();

        // Only set timer if transition is within 2 hours
        if (msUntilTransition > 0 && msUntilTransition < 2 * 60 * 60 * 1000) {
            // Add 500ms buffer to ensure server has updated
            const timer = setTimeout(() => {
                refetch();
            }, msUntilTransition + 500);

            return () => clearTimeout(timer);
        }
    }, [data?.schedule, selectedDate, refetch]);

    // Create class-wide exception mutation (allow_all, allow_specific)
    const createClassWideExceptionMutation = useMutation({
        mutationFn: (exceptionData) => api.post('/teacher/exceptions/class-wide', exceptionData),
        onSuccess: () => {
            messageApi.success('Exception created successfully');
            setExceptionModalVisible(false);
            setSelectedPeriod(null);
            refetch(); // Immediate refresh for polished UX
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to create exception');
        },
    });

    // Send announcement mutation
    const sendAnnouncementMutation = useMutation({
        mutationFn: (payload) => api.post('/announcements', payload),
        onSuccess: () => {
            messageApi.success('Announcement sent!');
            setAnnouncementModalVisible(false);
            queryClient.invalidateQueries({ queryKey: ['sentAnnouncements'] });
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to send announcement');
        },
    });

    // Update class policy mutation
    const updatePolicyMutation = useMutation({
        mutationFn: ({ classId, policyId, policyType }) => api.put(`/teacher/classes/${classId}/policy`, {
            policy_id: policyId,
            policy_type: policyType
        }),
        onSuccess: () => {
            messageApi.success('Policy updated successfully');
            setPolicyModalVisible(false);
            setSelectedPeriodForPolicy(null);
            refetch(); // Immediate refresh for polished UX
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to update policy');
        },
    });

    // Grant texting exception mutation (individual student)
    const grantTextingMutation = useMutation({
        mutationFn: (exceptionData) => api.post('/teacher/exceptions', exceptionData),
        onSuccess: () => {
            messageApi.success('Texting access granted');
            setStudentDetailModalVisible(false);
            setSelectedStudent(null);
            refetch(); // Immediate refresh for polished UX
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to grant texting access');
        },
    });

    // Submit compliance note mutation
    const submitComplianceNoteMutation = useMutation({
        mutationFn: ({ studentId, note, classInstanceId, periodId }) =>
            api.post(`/teacher/students/${studentId}/compliance-note`, { note, classInstanceId, periodId }),
        onSuccess: () => {
            messageApi.success('Compliance note submitted');
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to submit compliance note');
        },
    });

    // Cancel individual exception mutation
    const cancelExceptionMutation = useMutation({
        mutationFn: (exceptionId) => api.delete(`/teacher/exceptions/${exceptionId}`),
        onSuccess: () => {
            messageApi.success('Exception cancelled');
            setStudentDetailModalVisible(false);
            setSelectedStudent(null);
            refetch();
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to cancel exception');
        },
    });

    // Cancel class-wide exception mutation
    const cancelClassWideExceptionMutation = useMutation({
        mutationFn: (classInstanceId) => api.delete(`/teacher/exceptions/class-wide/${classInstanceId}`),
        onSuccess: () => {
            messageApi.success('Class-wide exception cancelled');
            refetch();
        },
        onError: (error) => {
            messageApi.error(error.response?.data?.message || 'Failed to cancel class-wide exception');
        },
    });

    const handleCreateException = (values) => {
        const { exceptionType, duration, allowedCategories, allowedApps } = values;

        // Validate classInstanceId exists
        if (!selectedPeriod?.classInstanceId) {
            messageApi.error('Cannot create class-wide exception: No class assigned to this period');
            return;
        }

        const classWideData = {
            class_instance_id: selectedPeriod.classInstanceId,
            exception_type: exceptionType,
            duration_minutes: duration,
        };

        // Add rules for specific app/category exceptions
        if (exceptionType === 'allow_specific') {
            classWideData.rules = {
                category_keys: allowedCategories || [],
                app_keys: allowedApps || [],
            };
        }

        createClassWideExceptionMutation.mutate(classWideData);
    };

    const handleOpenExceptionModal = (period) => {
        setSelectedPeriod(period);
        setExceptionModalVisible(true);
    };

    const handleOpenPolicyModal = (period) => {
        setSelectedPeriodForPolicy(period);
        setPolicyModalVisible(true);
    };

    const handlePolicyChange = (policyValue) => {
        if (selectedPeriodForPolicy?.classInstanceId) {
            let policyId = null;
            let policyType = null;

            if (policyValue) {
                if (policyValue.startsWith('recommended:')) {
                    policyId = policyValue.replace('recommended:', '');
                    policyType = 'recommended';
                } else {
                    policyId = policyValue;
                    policyType = 'teacher';
                }
            }

            updatePolicyMutation.mutate({
                classId: selectedPeriodForPolicy.classInstanceId,
                policyId,
                policyType
            });
        }
    };

    const handleStudentClick = (student) => {
        setSelectedStudent(student);
        setStudentDetailModalVisible(true);
    };

    const handleGrantTextingException = (student, duration) => {
        const exceptionData = {
            student_id: student._id,
            exception_type: 'allow_specific',
            duration_minutes: duration === 'rest_of_period' ? 120 : duration,
            reason: 'Texting access granted by teacher',
            rules: {
                category_keys: [],
                app_keys: ['Messages']
            }
        };
        grantTextingMutation.mutate(exceptionData);
    };

    const calculateProgress = (startTimeStr, endTimeStr) => {
        // Parse HH:mm format and create Date objects for today
        const now = currentTime;
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        const [startHours, startMinutes] = startTimeStr.split(':').map(Number);
        const [endHours, endMinutes] = endTimeStr.split(':').map(Number);

        const start = new Date(today.getTime());
        start.setHours(startHours, startMinutes, 0, 0);

        const end = new Date(today.getTime());
        end.setHours(endHours, endMinutes, 0, 0);

        if (now < start) return 0;
        if (now > end) return 100;

        const total = end - start;
        const elapsed = now - start;
        return Math.min(100, Math.max(0, (elapsed / total) * 100));
    };

    const formatTime = (timeString) => {
        // Parse HH:mm format (e.g., "08:00", "14:30")
        const [hours, minutes] = timeString.split(':').map(Number);

        // Convert to 12-hour format
        const period = hours >= 12 ? 'PM' : 'AM';
        const displayHours = hours % 12 || 12; // Convert 0 to 12 for midnight

        return `${displayHours}:${minutes.toString().padStart(2, '0')} ${period}`;
    };

    if (isLoading) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '400px' }}>
                <Spin size="large" />
            </div>
        );
    }

    const { dayType, scheduleDate, schedule = [] } = data || {};
    const isToday = selectedDate.isSame(dayjs(), 'day');

    // Check if all periods are past (school day complete)
    const allPeriodsPast = isToday && schedule.length > 0 && schedule.every(period => {
        const [endHours, endMinutes] = period.periodDefinitionId.endTime.split(':').map(Number);
        const now = currentTime;
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const endTime = new Date(today.getTime());
        endTime.setHours(endHours, endMinutes, 0, 0);
        return endTime < currentTime;
    });

    // Common header for all views
    const renderHeader = () => (
        <div style={{ marginBottom: 24 }}>
            {/* Title row with notification bell in top right */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                <div>
                    <Title level={2} style={{ margin: 0 }}>
                        {isToday ? "Today's Schedule" : "Schedule"}
                    </Title>
                    <Text type="secondary">{scheduleDate}</Text>
                </div>
                <NotificationBell />
            </div>

            {/* Action buttons row */}
            <Space wrap style={{ marginBottom: '12px' }}>
                {!isToday && (
                    <Button
                        icon={<CalendarOutlined />}
                        onClick={() => setSelectedDate(dayjs())}
                        size="large"
                    >
                        Jump to Today
                    </Button>
                )}
                <Button
                    icon={<ReloadOutlined spin={isFetching} />}
                    onClick={() => refetch()}
                    size="large"
                >
                    Refresh
                </Button>
            </Space>

            {/* Date Picker + Announce button row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <DatePicker
                    value={selectedDate}
                    onChange={(date) => setSelectedDate(date || dayjs())}
                    format="dddd, MMMM D, YYYY"
                    size="large"
                    style={{ flex: 1, maxWidth: '400px' }}
                    allowClear={false}
                />
                <Button
                    type="primary"
                    icon={<SoundOutlined />}
                    onClick={() => setAnnouncementModalVisible(true)}
                    style={{ flexShrink: 0 }}
                >
                    Announce
                </Button>
            </div>
        </div>
    );

    // After hours or no school
    if (dayType === 'Outside of School Hours' || dayType === 'No School') {
        return (
            <div>
                {renderHeader()}
                <Alert
                    message={dayType === 'No School' ? 'No School' : 'Outside of School Hours'}
                    description={dayType === 'No School'
                        ? "There is no school scheduled for this date."
                        : "The current time is outside of scheduled school hours."
                    }
                    type="info"
                    showIcon
                />
            </div>
        );
    }

    // Render a single period in the timeline
    const renderPeriod = (period) => {
        const isCurrent = period.isCurrent;

        // Parse end time to check if period is past
        const [endHours, endMinutes] = period.periodDefinitionId.endTime.split(':').map(Number);
        const now = currentTime;
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const endTime = new Date(today.getTime());
        endTime.setHours(endHours, endMinutes, 0, 0);
        const isPast = endTime < currentTime;

        const hasStudents = period.studentIds && period.studentIds.length > 0;
        const periodType = period.periodDefinitionId.periodType;
        const isInstructionalPeriod = periodType === 'class' || periodType === 'study_hall';

        // Determine styling based on status
        let borderColor = '#d9d9d9';
        let backgroundColor = 'white';
        let tagColor = 'default';
        let tagText = '';

        if (isCurrent) {
            borderColor = '#52c41a';
            backgroundColor = '#f6ffed';
            tagColor = 'success';
            tagText = 'NOW';
        } else if (isPast) {
            borderColor = '#d9d9d9';
            backgroundColor = '#fafafa';
            tagColor = 'default';
            tagText = 'DONE';
        }

        return (
            <Card
                key={period._id}
                ref={isCurrent ? currentPeriodRef : null}
                style={{
                    marginBottom: 12,
                    borderLeft: `4px solid ${borderColor}`,
                    backgroundColor,
                    opacity: isPast && !expandedPeriods.has(period._id) ? 0.6 : 1,
                    transition: 'opacity 0.3s ease',
                }}
                bodyStyle={{ padding: '16px' }}
            >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {/* Header: Time, Period Name, Status, and Exception Button */}
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: '12px',
                            cursor: (!isCurrent && isInstructionalPeriod && hasStudents) ? 'pointer' : 'default',
                        }}
                        onClick={() => {
                            if (!isCurrent && isInstructionalPeriod && hasStudents) {
                                setExpandedPeriods(prev => {
                                    const next = new Set(prev);
                                    if (next.has(period._id)) next.delete(period._id);
                                    else next.add(period._id);
                                    return next;
                                });
                            }
                        }}
                    >
                        <div style={{ flex: 1 }}>
                            {/* Period Name and Status */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
                                <Text strong style={{ fontSize: '16px' }}>
                                    {period.periodDefinitionId.periodName || period.periodDefinitionId.name}
                                </Text>
                                {isCurrent && <Tag color={tagColor}>{tagText}</Tag>}
                                {isPast && <CheckCircleOutlined style={{ color: '#52c41a' }} />}
                            </div>

                            {/* Time */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '14px', color: '#8c8c8c' }}>
                                <ClockCircleOutlined />
                                <span>{formatTime(period.periodDefinitionId.startTime)} - {formatTime(period.periodDefinitionId.endTime)}</span>
                            </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        {/* Expand/collapse indicator for non-current periods */}
                        {!isCurrent && isInstructionalPeriod && hasStudents && (
                            <span style={{ color: '#8c8c8c', fontSize: '14px', display: 'flex', alignItems: 'center' }}>
                                {expandedPeriods.has(period._id) ? <MinusOutlined /> : <PlusOutlined />}
                            </span>
                        )}

                        {/* Exception button - only show for CURRENT period with available exception items */}
                        {isInstructionalPeriod && hasStudents && isCurrent && canGrantExceptions && (
                            <Button
                                size="small"
                                icon={<UnlockOutlined />}
                                onClick={() => handleOpenExceptionModal(period)}
                                style={{
                                    flexShrink: 0,
                                    backgroundColor: '#fef3c7',
                                    borderColor: '#fcd34d',
                                    color: '#b45309',
                                    fontWeight: 500,
                                }}
                            >
                                Grant Exception
                            </Button>
                        )}
                        </div>
                    </div>

                    {/* Class Info or Period Type */}
                    {isInstructionalPeriod ? (
                        <div>
                            <Text style={{ fontSize: '14px', color: '#595959' }}>
                                {period.periodDefinitionId.name}
                            </Text>
                            <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <TeamOutlined style={{ color: '#1890ff' }} />
                                    <Text type="secondary">{period.studentIds.length} students</Text>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                    {period.assignedPolicy ? (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            {period.assignedPolicy.mode === 'allow_specific' ? (
                                                <UnlockOutlined style={{ color: '#52c41a' }} />
                                            ) : (
                                                <LockOutlined style={{ color: '#ff4d4f' }} />
                                            )}
                                            <Text type="secondary" style={{ fontSize: '13px' }}>
                                                {period.assignedPolicy.name}
                                                {period.policySource === 'teacher' && (
                                                    <Tag color="purple" style={{ marginLeft: 4, fontSize: '10px', padding: '0 4px' }}>Your Policy</Tag>
                                                )}
                                                {period.policySource === 'period' && (
                                                    <Tag color="blue" style={{ marginLeft: 4, fontSize: '10px', padding: '0 4px' }}>School</Tag>
                                                )}
                                            </Text>
                                        </div>
                                    ) : (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <SafetyOutlined style={{ color: '#8c8c8c' }} />
                                            <Text type="secondary" style={{ fontSize: '13px' }}>
                                                No policy assigned
                                            </Text>
                                        </div>
                                    )}
                                    {period.classInstanceId && (
                                        <Button
                                            type="link"
                                            size="small"
                                            onClick={() => handleOpenPolicyModal(period)}
                                            style={{ padding: '0 4px', height: 'auto', fontSize: '12px' }}
                                        >
                                            Change
                                        </Button>
                                    )}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <CoffeeOutlined style={{ color: '#faad14' }} />
                            <Text type="secondary">
                                {periodType === 'lunch' ? 'Lunch Break' :
                                 periodType === 'passing' ? 'Passing Period' :
                                 periodType === 'assembly' ? 'Assembly' :
                                 periodType === 'break' ? 'Break' :
                                 'Free Period'}
                            </Text>
                        </div>
                    )}

                    {/* Class-wide exception alert */}
                    {period.classWideException && (
                        <div style={{
                            padding: '8px 12px',
                            background: 'linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%)',
                            border: '1px solid #3b82f6',
                            borderRadius: '6px',
                            marginTop: '4px'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                                <Space size={8} align="start">
                                    <UnlockOutlined style={{ color: '#3b82f6', marginTop: '2px' }} />
                                    <div>
                                        <Text strong style={{ color: '#1e40af', fontSize: '13px' }}>
                                            {period.classWideException.exceptionType === 'allow_all' ? '🔓 Full Access Granted' :
                                             period.classWideException.exceptionType === 'allow_specific' ? '🔓 Exception Active' :
                                             'Class-Wide Exception Active'}
                                        </Text>
                                        <div>
                                            <Text type="secondary" style={{ fontSize: '12px' }}>
                                                {period.classWideException.exceptionType === 'allow_specific' && period.classWideException.rules ? (
                                                    <>
                                                        {(() => {
                                                            const categories = period.classWideException.rules.categoryKeys || [];
                                                            const apps = period.classWideException.rules.appKeys || [];

                                                            // Check if all music apps are included
                                                            const hasAllMusicApps = POLICY_APP_KEYS_MUSIC.every(app => apps.includes(app));
                                                            const nonMusicApps = apps.filter(app => !POLICY_APP_KEYS_MUSIC.includes(app));

                                                            // Build display items: categories + "Music Apps" (if all music) + non-music apps
                                                            const items = [...categories];
                                                            if (hasAllMusicApps) items.push('Music Apps');
                                                            items.push(...nonMusicApps);

                                                            if (items.length === 0) return 'Exception active';
                                                            if (items.length <= 3) return items.join(', ') + ' allowed';
                                                            return items.slice(0, 3).join(', ') + ` +${items.length - 3} more allowed`;
                                                        })()}
                                                        {' • '}
                                                    </>
                                                ) : period.classWideException.exceptionType === 'allow_all' ? (
                                                    'All apps unrestricted • '
                                                ) : (
                                                    `${period.classWideException.reason || 'Exception active'} • `
                                                )}
                                                Expires {formatDistanceToNow(new Date(period.classWideException.expiryTime), { addSuffix: true })}
                                            </Text>
                                        </div>
                                    </div>
                                </Space>
                                <Popconfirm
                                    title="Cancel class-wide exception?"
                                    description="This will immediately restore restrictions for all students."
                                    icon={<ExclamationCircleOutlined style={{ color: '#f59e0b' }} />}
                                    onConfirm={() => cancelClassWideExceptionMutation.mutate(period.classInstanceId)}
                                    okText="Cancel Exception"
                                    cancelText="Keep"
                                    okButtonProps={{ danger: true }}
                                >
                                    <Button
                                        type="text"
                                        size="small"
                                        icon={<CloseCircleOutlined />}
                                        loading={cancelClassWideExceptionMutation.isPending}
                                        style={{ color: '#64748b', flexShrink: 0 }}
                                    />
                                </Popconfirm>
                            </div>
                        </div>
                    )}

                    {/* Progress bar for current period */}
                    {isCurrent && isInstructionalPeriod && (
                        <Progress
                            percent={calculateProgress(
                                period.periodDefinitionId.startTime,
                                period.periodDefinitionId.endTime
                            )}
                            strokeColor="#52c41a"
                            showInfo={false}
                            size="small"
                        />
                    )}
                </div>

                {/* Desk grid for current period (always shown) or expanded non-current periods */}
                {isInstructionalPeriod && hasStudents && (
                    <div style={{
                        maxHeight: (isCurrent ? period.studentIds[0]?.complianceStatus : expandedPeriods.has(period._id)) ? 1000 : 0,
                        overflow: (isCurrent ? period.studentIds[0]?.complianceStatus : expandedPeriods.has(period._id)) ? 'visible' : 'hidden',
                        transition: 'max-height 0.3s ease, opacity 0.3s ease',
                        opacity: (isCurrent ? period.studentIds[0]?.complianceStatus : expandedPeriods.has(period._id)) ? 1 : 0,
                    }}>
                        <StudentDeskGrid
                            students={period.studentIds}
                            onStudentClick={handleStudentClick}
                            studentsWithAccommodations={studentsWithAccommodations}
                        />
                    </div>
                )}
            </Card>
        );
    };

    return (
        <div>
            {renderHeader()}

            {/* School Day Complete Card */}
            {allPeriodsPast && (
                <Card
                    style={{
                        marginBottom: 24,
                        background: 'linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%)',
                        borderColor: '#86efac',
                        textAlign: 'center'
                    }}
                >
                    <div style={{ padding: '12px 0' }}>
                        <div style={{ fontSize: '24px', marginBottom: '8px' }}>🎉</div>
                        <Title level={4} style={{ margin: '0 0 8px 0', color: '#166534' }}>
                            School Day Complete!
                        </Title>
                        <Text type="secondary" style={{ display: 'block', marginBottom: '16px' }}>
                            All periods have ended for today. Great work!
                        </Text>
                        <Button
                            type="primary"
                            size="large"
                            icon={<CalendarOutlined />}
                            onClick={() => setSelectedDate(dayjs().add(1, 'day'))}
                            style={{
                                background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                                border: 'none'
                            }}
                        >
                            View Tomorrow's Schedule
                        </Button>
                    </div>
                </Card>
            )}

            {/* Full Schedule Timeline */}
            {schedule.length > 0 ? (
                <div>
                    {schedule.map(period => renderPeriod(period))}
                </div>
            ) : (
                <Empty
                    description="No schedule available for this date"
                    style={{ marginTop: 48 }}
                />
            )}

            {/* Policy Change Modal */}
            <Modal
                title="Change Class Policy"
                open={policyModalVisible}
                onCancel={() => {
                    setPolicyModalVisible(false);
                    setSelectedPeriodForPolicy(null);
                }}
                footer={null}
                width={500}
            >
                {selectedPeriodForPolicy && (
                    <div>
                        <div style={{ marginBottom: 16 }}>
                            <Text strong>{selectedPeriodForPolicy.periodDefinitionId.name}</Text>
                            <div style={{ marginTop: 4 }}>
                                <Text type="secondary" style={{ fontSize: '13px' }}>
                                    {formatTime(selectedPeriodForPolicy.periodDefinitionId.startTime)} - {formatTime(selectedPeriodForPolicy.periodDefinitionId.endTime)}
                                </Text>
                            </div>
                        </div>

                        <Divider style={{ margin: '16px 0' }} />

                        <div style={{ marginBottom: 16 }}>
                            <Text strong>Select a policy:</Text>
                        </div>

                        <Radio.Group
                            value={selectedPeriodForPolicy.policySource === 'teacher'
                                ? selectedPeriodForPolicy.assignedPolicy?._id
                                : selectedPeriodForPolicy.policySource === 'recommended'
                                    ? `recommended:${selectedPeriodForPolicy.assignedPolicy?._id}`
                                    : null}
                            onChange={(e) => handlePolicyChange(e.target.value)}
                            style={{ width: '100%' }}
                        >
                            <Space direction="vertical" style={{ width: '100%' }}>
                                {/* School/Admin Policy Option (the default) */}
                                <Radio value={null} style={{ width: '100%' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        {selectedPeriodForPolicy.adminPolicy ? (
                                            <>
                                                {selectedPeriodForPolicy.adminPolicy.mode === 'allow_specific' ? (
                                                    <UnlockOutlined style={{ color: '#52c41a' }} />
                                                ) : (
                                                    <LockOutlined style={{ color: '#ff4d4f' }} />
                                                )}
                                                <div>
                                                    <div style={{ fontWeight: 500 }}>
                                                        {selectedPeriodForPolicy.adminPolicy.name}
                                                        <Tag color="blue" style={{ marginLeft: 8, fontSize: '10px' }}>School Default</Tag>
                                                    </div>
                                                    <Text type="secondary" style={{ fontSize: '12px' }}>
                                                        Set by your administrator
                                                    </Text>
                                                </div>
                                            </>
                                        ) : (
                                            <>
                                                <SafetyOutlined style={{ color: '#8c8c8c' }} />
                                                <div>
                                                    <div style={{ fontWeight: 500 }}>No Policy (Unrestricted)</div>
                                                    <Text type="secondary" style={{ fontSize: '12px' }}>
                                                        No restrictions during this period
                                                    </Text>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </Radio>

                                {/* Recommended Templates (excluding the one already shown as School Default) */}
                                {(() => {
                                    const adminPolicyId = selectedPeriodForPolicy.adminPolicy?._id;
                                    const filteredRecommended = policiesData?.recommendedPolicies?.filter(
                                        policy => policy._id !== adminPolicyId
                                    ) || [];

                                    return filteredRecommended.length > 0 && (
                                        <>
                                            <Divider style={{ margin: '12px 0', fontSize: '12px' }}>
                                                <StarFilled style={{ color: '#faad14', marginRight: 4 }} />
                                                Recommended Templates
                                            </Divider>
                                            {filteredRecommended.map(policy => (
                                                <Radio key={`recommended:${policy._id}`} value={`recommended:${policy._id}`} style={{ width: '100%' }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        <div
                                                            style={{
                                                                width: 8,
                                                                height: 8,
                                                                borderRadius: '50%',
                                                                backgroundColor: policy.theme_color || '#1890ff',
                                                                flexShrink: 0
                                                            }}
                                                        />
                                                        <div>
                                                            <div style={{ fontWeight: 500 }}>{policy.name}</div>
                                                            {policy.description && (
                                                                <Text type="secondary" style={{ fontSize: '12px' }}>
                                                                    {policy.description}
                                                                </Text>
                                                            )}
                                                        </div>
                                                    </div>
                                                </Radio>
                                            ))}
                                        </>
                                    );
                                })()}

                                {/* Teacher's Custom Policies */}
                                {policiesData?.teacherPolicies?.length > 0 && (
                                    <Divider style={{ margin: '12px 0', fontSize: '12px' }}>Your Policies</Divider>
                                )}
                                {policiesData?.teacherPolicies?.map(policy => (
                                    <Radio key={policy._id} value={policy._id} style={{ width: '100%' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            {policy.mode === 'allow_specific' ? (
                                                <UnlockOutlined style={{ color: '#52c41a' }} />
                                            ) : (
                                                <LockOutlined style={{ color: '#ff4d4f' }} />
                                            )}
                                            <div>
                                                <div style={{ fontWeight: 500 }}>{policy.name}</div>
                                                {policy.description && (
                                                    <Text type="secondary" style={{ fontSize: '12px' }}>
                                                        {policy.description}
                                                    </Text>
                                                )}
                                            </div>
                                        </div>
                                    </Radio>
                                ))}
                            </Space>
                        </Radio.Group>
                    </div>
                )}
            </Modal>

            {/* Exception Modal */}
            <CreateExceptionModal
                visible={exceptionModalVisible}
                onCancel={() => {
                    setExceptionModalVisible(false);
                    setSelectedPeriod(null);
                }}
                onSubmit={handleCreateException}
                students={selectedPeriod?.studentIds || []}
                periodEndTime={selectedPeriod?.periodDefinitionId?.endTime}
                loading={createClassWideExceptionMutation.isPending}
                currentPolicy={selectedPeriod?.assignedPolicy || selectedPeriod?.adminPolicy}
                teacherPermissions={teacherPermissions}
            />

            {/* Student Detail Modal */}
            <StudentDetailModal
                visible={studentDetailModalVisible}
                onCancel={() => {
                    setStudentDetailModalVisible(false);
                    setSelectedStudent(null);
                }}
                student={selectedStudent}
                onGrantTextingException={handleGrantTextingException}
                onCancelException={(exceptionId) => cancelExceptionMutation.mutate(exceptionId)}
                loading={grantTextingMutation.isPending}
                cancellingException={cancelExceptionMutation.isPending}
                periodEndTime={schedule?.find(p => p.isCurrent)?.periodDefinitionId?.endTime}
                onRefresh={refetch}
                teacherPermissions={teacherPermissions}
                classInstanceId={selectedPeriod?.classInstanceId}
                periodId={selectedPeriod?.periodDefinitionId?._id}
                onSubmitComplianceNote={(studentId, note, classInstanceId, periodId) =>
                    submitComplianceNoteMutation.mutate({ studentId, note, classInstanceId, periodId })
                }
                submittingNote={submitComplianceNoteMutation.isPending}
            />

            {/* Announcement Modal */}
            <SentAnnouncementsList messageApi={messageApi} viewerRole="teacher" />

            <SendAnnouncementModal
                visible={announcementModalVisible}
                onCancel={() => setAnnouncementModalVisible(false)}
                onSend={(payload) => sendAnnouncementMutation.mutate(payload)}
                sending={sendAnnouncementMutation.isPending}
                senderType="teacher"
                classes={allClassesData?.classes?.map(c => ({ _id: c._id, name: c.name })) || []}
                todayClassIds={
                    schedule
                        ?.filter(p => p.classInstanceId)
                        .map(p => p.classInstanceId)
                        .filter((id, i, arr) => arr.indexOf(id) === i)
                        || []
                }
            />
        </div>
    );
};

export default TeacherDashboardPage;
