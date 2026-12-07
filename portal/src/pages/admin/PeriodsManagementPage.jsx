/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PeriodsManagementPage.jsx
 * @description Schedule management page with tabs for bell schedules, calendar,
 *              class assignments, and period policies
 * @module portal/pages/admin/PeriodsManagementPage
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import {
    Typography,
    Tabs,
    Button,
    Modal,
    Spin,
    Alert,
    Tag
} from 'antd';
import {
    CalendarOutlined,
    ClockCircleOutlined,
    AppstoreOutlined,
    LockOutlined,
    CloudSyncOutlined,
    CheckCircleOutlined
} from '@ant-design/icons';
import api from '../../services/api';
import { useOutletContext, useLocation, useNavigate } from 'react-router-dom';
import BellScheduleBuilder from '../../components/setup/BellScheduleBuilder';
import CalendarAssignment from '../../components/setup/CalendarAssignment';
import ClassPeriodAssignment from '../../components/setup/ClassPeriodAssignment';
import PeriodPolicyAssignment from '../../components/setup/PeriodPolicyAssignment';

const { Title, Paragraph } = Typography;

/**
 * Schedule management page for configuring school schedules
 *
 * Provides tabbed interface for:
 * - Bell Schedules: Create and edit period templates with start/end times
 * - Calendar: Assign bell schedules to specific dates
 * - Class Assignments: Map EdLink classes to periods
 * - Period Policies: Assign app restriction policies to periods
 *
 * Supports hash-based deep linking (e.g., /schedule#calendar).
 * Tracks unsaved changes with beforeunload warning.
 *
 * @component
 * @returns {React.ReactElement} Schedule management page
 *
 * @example
 * // Route: /schedule
 * <PeriodsManagementPage />
 */
const PeriodsManagementPage = () => {
    useDocumentTitle('Schedule');
    const [showSuccessModal, setShowSuccessModal] = useState(false);
    const [wizardData, setWizardData] = useState({
        periodLibrary: [],
        bellSchedules: [],
        calendarAssignments: {},
        classAssignments: {}
    });
    const [saveStatus, setSaveStatus] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
    const [activeTab, setActiveTab] = useState('bell-schedules');
    const isDataLoadedRef = useRef(false);
    const saveTimeoutRef = useRef(null);
    const queryClient = useQueryClient();
    const messageApi = useOutletContext();
    const location = useLocation();
    const navigate = useNavigate();

    // Handle hash navigation for direct tab links
    useEffect(() => {
        const hash = location.hash.replace('#', '');
        if (hash && ['bell-schedules', 'calendar', 'class-assignments', 'period-policies'].includes(hash)) {
            setActiveTab(hash);
        }
    }, [location.hash]);

    // Check if setup was just completed
    useEffect(() => {
        const justCompleted = localStorage.getItem('setupJustCompleted');
        if (justCompleted === 'true') {
            setShowSuccessModal(true);
            localStorage.removeItem('setupJustCompleted');
        }
    }, []);

    // Load existing schedule data from the API
    const { data: loadedData, isLoading, isError, error } = useQuery({
        queryKey: ['scheduleData'],
        queryFn: async () => {
            const response = await api.get('/admin/setup/data');
            const extracted = response.data.data;
            return extracted;
        }
    });

    // Update wizardData when loadedData changes
    useEffect(() => {
        if (loadedData) {
            setWizardData(loadedData);
            // Use setTimeout to ensure this happens after components fully initialize
            setTimeout(() => {
                isDataLoadedRef.current = true;
            }, 1000);
        }
    }, [loadedData]);

    // Autosave function
    const performSave = useCallback(async (dataToSave) => {
        setSaveStatus('saving');
        try {
            await api.put('/admin/setup/update', dataToSave);
            queryClient.invalidateQueries({ queryKey: ['periods'] });
            queryClient.invalidateQueries({ queryKey: ['rosterByPeriod'] });
            setSaveStatus('saved');
            // Reset to idle after showing "saved" briefly
            setTimeout(() => setSaveStatus('idle'), 2000);
        } catch (err) {
            console.error('Error autosaving schedule:', err);
            setSaveStatus('error');
            messageApi.error('Failed to save changes. Please try again.');
        }
    }, [queryClient, messageApi]);

    // Debounced update function that triggers autosave
    const updateWizardData = useCallback((updates) => {
        setWizardData(prev => {
            const newData = { ...prev, ...updates };

            // Only autosave if data has been loaded (prevents saving on initial render)
            if (isDataLoadedRef.current) {
                // Clear any existing timeout
                if (saveTimeoutRef.current) {
                    clearTimeout(saveTimeoutRef.current);
                }
                // Debounce: wait 1 second after last change before saving
                saveTimeoutRef.current = setTimeout(() => {
                    performSave(newData);
                }, 1000);
            }

            return newData;
        });
    }, [performSave]);

    // Flush pending save on unmount (don't lose unsaved changes)
    useEffect(() => {
        return () => {
            if (saveTimeoutRef.current) {
                clearTimeout(saveTimeoutRef.current);
                // Fire the save immediately instead of discarding it
                // Use the latest wizardData from state
                setWizardData(current => {
                    if (isDataLoadedRef.current) {
                        performSave(current);
                    }
                    return current;
                });
            }
        };
    }, [performSave]);

    if (isLoading) {
        return (
            <div style={{ textAlign: 'center', padding: '50px' }}>
                <Spin size="large" />
                <Paragraph style={{ marginTop: 16 }}>Loading schedule...</Paragraph>
            </div>
        );
    }

    if (isError) {
        return (
            <Alert
                message="Error Loading Schedule"
                description={error?.response?.data?.message || "Failed to load schedule. Please try again."}
                type="error"
                showIcon
            />
        );
    }

    const tabItems = [
        {
            key: 'bell-schedules',
            label: (
                <span>
                    <ClockCircleOutlined /> Bell Schedules
                </span>
            ),
            children: (
                <BellScheduleBuilder
                    value={wizardData.bellSchedules}
                    onChange={(schedules) => updateWizardData({ bellSchedules: schedules })}
                    periodLibrary={wizardData.periodLibrary}
                    onPeriodLibraryChange={(library) => updateWizardData({ periodLibrary: library })}
                    hideHelp={true}
                />
            )
        },
        {
            key: 'calendar',
            label: (
                <span>
                    <CalendarOutlined /> Calendar
                </span>
            ),
            children: (
                <CalendarAssignment
                    bellSchedules={wizardData.bellSchedules}
                    value={wizardData.calendarAssignments}
                    onChange={(assignments) => updateWizardData({ calendarAssignments: assignments })}
                    hideHelp={true}
                />
            )
        },
        {
            key: 'class-assignments',
            label: (
                <span>
                    <AppstoreOutlined /> Class Assignments
                </span>
            ),
            children: (
                <ClassPeriodAssignment
                    bellSchedules={wizardData.bellSchedules}
                    value={wizardData.classAssignments}
                    onChange={(assignments) => updateWizardData({ classAssignments: assignments })}
                    hideHelp={true}
                />
            )
        },
        {
            key: 'period-policies',
            label: (
                <span>
                    <LockOutlined /> Period Policies
                </span>
            ),
            children: (
                <PeriodPolicyAssignment
                    hideHelp={true}
                />
            )
        }
    ];

    return (
        <div>
            <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                    <Title level={2} style={{ margin: 0 }}>Schedule Management</Title>
                    <Paragraph style={{ marginTop: 8, marginBottom: 0 }}>
                        Manage your bell schedules, calendar, and class period assignments.
                    </Paragraph>
                </div>
                {saveStatus === 'saving' && (
                    <Tag icon={<CloudSyncOutlined spin />} color="processing">
                        Saving...
                    </Tag>
                )}
                {saveStatus === 'saved' && (
                    <Tag icon={<CheckCircleOutlined />} color="success">
                        Saved
                    </Tag>
                )}
                {saveStatus === 'error' && (
                    <Tag color="error">
                        Save failed
                    </Tag>
                )}
            </div>

            <Tabs
                activeKey={activeTab}
                onChange={(key) => {
                    setActiveTab(key);
                    navigate(`/schedule#${key}`, { replace: true });
                }}
                items={tabItems}
                size="large"
                tabBarStyle={{ overflowX: 'auto', whiteSpace: 'nowrap' }}
            />

            {/* Setup Completion Success Modal */}
            <Modal
                open={showSuccessModal}
                onOk={() => setShowSuccessModal(false)}
                onCancel={() => setShowSuccessModal(false)}
                footer={[
                    <Button key="ok" type="primary" onClick={() => setShowSuccessModal(false)}>
                        Let's go!
                    </Button>
                ]}
                width={600}
            >
                <div style={{ textAlign: 'center', padding: '20px 0' }}>
                    <div style={{ fontSize: 48, marginBottom: 16 }}>🎉</div>
                    <Title level={2}>Schedule Setup Complete!</Title>
                    <Paragraph style={{ fontSize: 16, marginTop: 16, marginBottom: 24 }}>
                        Your bell schedules, calendar, and class assignments are all set. One last step:
                    </Paragraph>

                    <div style={{ textAlign: 'left', maxWidth: 500, margin: '0 auto' }}>
                        <div style={{ marginBottom: 16, padding: 16, background: '#fff7e6', borderRadius: 8, border: '1px solid #ffd591' }}>
                            <Paragraph strong style={{ fontSize: 15 }}>🔒 Assign Policies to Periods</Paragraph>
                            <Paragraph style={{ marginTop: 8, marginBottom: 0 }}>
                                Choose which app restriction policy applies to each period. This controls what students can access on their devices during class time. You can use the recommended policies or create your own from the Policies page.
                            </Paragraph>
                        </div>

                        <div style={{ padding: 16, background: '#e6f7ff', borderRadius: 8, border: '1px solid #91d5ff' }}>
                            <Paragraph strong style={{ fontSize: 15 }}>💡 How it works</Paragraph>
                            <Paragraph style={{ marginTop: 8, marginBottom: 0 }}>
                                Once policies are assigned, students will automatically receive the correct restrictions based on their class schedules. Pawse handles the rest!
                            </Paragraph>
                        </div>
                    </div>
                </div>
            </Modal>
        </div>
    );
};

export default PeriodsManagementPage;
