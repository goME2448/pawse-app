/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TeacherActivityPage.jsx
 * @description Admin page for managing teacher permissions and viewing exception usage stats
 * @module portal/pages/admin/TeacherActivityPage
 */

import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Typography, Card, Row, Col, Switch, Statistic, Spin, Alert, Space, Checkbox, Divider } from 'antd';
import {
    SafetyOutlined,
    BarChartOutlined,
    CheckCircleOutlined,
    SyncOutlined,
    ExclamationCircleOutlined,
    UnlockOutlined,
    FilterOutlined,
} from '@ant-design/icons';
import api from '../../services/api';
import { useOutletContext } from 'react-router-dom';
import { POLICY_CATEGORIES_WITH_EXAMPLES, POLICY_APP_KEYS_OTHER } from '../../config/policyItems';

const { Title, Text } = Typography;

/**
 * Teacher Activity page for admin portal
 *
 * Displays:
 * - Teacher permission settings (switches and number inputs with autosave)
 * - School-wide exception usage statistics
 *
 * @component
 * @returns {React.ReactElement} Teacher activity page
 */
const TeacherActivityPage = () => {
    useDocumentTitle('Teacher Activity');
    const queryClient = useQueryClient();
    const messageApi = useOutletContext();

    const [saveStatus, setSaveStatus] = useState('idle');
    const saveTimeoutRef = useRef(null);
    const isDataLoadedRef = useRef(false);

    // Local state for settings
    const [allowCustomPolicies, setAllowCustomPolicies] = useState(true);
    const [allowFullAccessExceptions, setAllowFullAccessExceptions] = useState(true);
    const [exceptionAllowedApps, setExceptionAllowedApps] = useState([]);
    const [exceptionAllowedCategories, setExceptionAllowedCategories] = useState([]);
    const [exceptionAllowMusicApps, setExceptionAllowMusicApps] = useState(false);

    // Fetch school settings
    const { data: settings, isLoading: isLoadingSettings } = useQuery({
        queryKey: ['schoolSettings'],
        queryFn: () => api.get('/admin/school-settings').then(res => res.data),
    });

    // Fetch exception stats
    const { data: stats, isLoading: isLoadingStats } = useQuery({
        queryKey: ['exceptionStats'],
        queryFn: () => api.get('/reporting/exception-stats').then(res => res.data),
        refetchInterval: 60000,
    });

    // Initialize local state from fetched settings
    useEffect(() => {
        if (settings && settings.hasSchool !== false) {
            setAllowCustomPolicies(settings.teacher_allow_custom_policies ?? true);
            setAllowFullAccessExceptions(settings.teacher_allow_full_access_exceptions ?? true);
            setExceptionAllowedApps(settings.teacher_exception_allowed_apps ?? []);
            setExceptionAllowedCategories(settings.teacher_exception_allowed_categories ?? []);
            setExceptionAllowMusicApps(settings.teacher_exception_allow_music_apps ?? false);

            setTimeout(() => {
                isDataLoadedRef.current = true;
            }, 500);
        }
    }, [settings]);

    // Autosave function
    const performSave = useCallback(async (payload) => {
        setSaveStatus('saving');
        try {
            await api.put('/admin/school-settings', payload);
            queryClient.invalidateQueries({ queryKey: ['schoolSettings'] });
            setSaveStatus('saved');
            setTimeout(() => setSaveStatus('idle'), 2000);
        } catch (err) {
            console.error('Error autosaving teacher settings:', err);
            setSaveStatus('error');
            messageApi.error('Failed to save changes. Please try again.');
        }
    }, [queryClient, messageApi]);

    // Debounced save trigger
    const triggerAutosave = useCallback((overrides = {}) => {
        if (!isDataLoadedRef.current) return;

        if (saveTimeoutRef.current) {
            clearTimeout(saveTimeoutRef.current);
        }
        saveTimeoutRef.current = setTimeout(() => {
            performSave(overrides);
        }, 1000);
    }, [performSave]);

    // Flush pending save on unmount
    useEffect(() => {
        return () => {
            if (saveTimeoutRef.current) {
                clearTimeout(saveTimeoutRef.current);
            }
        };
    }, []);

    // Setting change handlers
    const handleAllowCustomPolicies = (checked) => {
        setAllowCustomPolicies(checked);
        triggerAutosave({ teacher_allow_custom_policies: checked });
    };

    const handleAllowFullAccessExceptions = (checked) => {
        setAllowFullAccessExceptions(checked);
        triggerAutosave({ teacher_allow_full_access_exceptions: checked });
    };

    const handleAllowedAppsChange = (app, checked) => {
        const updated = checked
            ? [...exceptionAllowedApps, app]
            : exceptionAllowedApps.filter(a => a !== app);
        setExceptionAllowedApps(updated);
        triggerAutosave({ teacher_exception_allowed_apps: updated });
    };

    const handleAllowedCategoriesChange = (category, checked) => {
        const updated = checked
            ? [...exceptionAllowedCategories, category]
            : exceptionAllowedCategories.filter(c => c !== category);
        setExceptionAllowedCategories(updated);
        triggerAutosave({ teacher_exception_allowed_categories: updated });
    };

    const handleAllowMusicApps = (checked) => {
        setExceptionAllowMusicApps(checked);
        triggerAutosave({ teacher_exception_allow_music_apps: checked });
    };

    if (isLoadingSettings) {
        return (
            <div style={{ textAlign: 'center', padding: '80px 0' }}>
                <Spin size="large" />
            </div>
        );
    }

    if (settings?.hasSchool === false) {
        return (
            <Alert
                message="No School Configured"
                description="Please contact your district administrator to set up your school."
                type="info"
                showIcon
            />
        );
    }

    return (
        <div>
            <Row justify="space-between" align="middle" style={{ marginBottom: 24 }}>
                <Col>
                    <Title level={2} style={{ margin: 0 }}>Teacher Activity</Title>
                    <Text type="secondary">Manage teacher permissions and monitor exception usage</Text>
                </Col>
                <Col>
                    {saveStatus === 'saving' && (
                        <Space><SyncOutlined spin /><Text type="secondary">Saving...</Text></Space>
                    )}
                    {saveStatus === 'saved' && (
                        <Space><CheckCircleOutlined style={{ color: '#52c41a' }} /><Text type="secondary">Saved</Text></Space>
                    )}
                    {saveStatus === 'error' && (
                        <Space><ExclamationCircleOutlined style={{ color: '#ff4d4f' }} /><Text type="danger">Save failed</Text></Space>
                    )}
                </Col>
            </Row>

            {/* Teacher Permissions Card */}
            <Card
                title={<Space><SafetyOutlined style={{ color: '#1890ff' }} />Teacher Permissions</Space>}
                style={{ marginBottom: 24, borderTop: '3px solid #1890ff' }}
            >
                <Text type="secondary" style={{ display: 'block', marginBottom: 20 }}>
                    Control what teachers can do within the portal. Changes apply school-wide and take effect immediately.
                </Text>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {/* Allow Custom Policies */}
                    <div style={{
                        padding: 16,
                        background: '#fff',
                        border: '1px solid #d9d9d9',
                        borderRadius: 8,
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                            <Text strong>Allow Custom Policies</Text>
                            <Switch
                                checked={allowCustomPolicies}
                                onChange={handleAllowCustomPolicies}
                            />
                        </div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            When enabled, teachers can create their own policies and assign them to classes.
                            When disabled, teachers can only use <a href="/schedule#period-policies" target="_blank" rel="noopener noreferrer">admin-defined recommended policies</a>.
                        </Text>
                    </div>

                    {/* Allow Full Access Exceptions + Allowlist */}
                    <div style={{
                        padding: 16,
                        background: '#fff',
                        border: '1px solid #d9d9d9',
                        borderRadius: 8,
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                            <Text strong>Allow Full Access Exceptions</Text>
                            <Switch
                                checked={allowFullAccessExceptions}
                                onChange={handleAllowFullAccessExceptions}
                            />
                        </div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            When enabled, teachers can grant "Allow All Apps" exceptions that remove all restrictions.
                            When disabled, teachers can only grant exceptions for the items you select below.
                        </Text>

                        {!allowFullAccessExceptions && (
                            <>
                                <Divider style={{ margin: '16px 0 12px' }} />
                                <Text strong style={{ display: 'block', marginBottom: 12 }}>
                                    Teachers can grant exceptions for:
                                </Text>

                                <Text type="secondary" style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>
                                    Device Apps
                                </Text>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                                    {POLICY_APP_KEYS_OTHER.map(app => (
                                        <Checkbox
                                            key={app}
                                            checked={exceptionAllowedApps.includes(app)}
                                            onChange={(e) => handleAllowedAppsChange(app, e.target.checked)}
                                        >
                                            {app}
                                        </Checkbox>
                                    ))}
                                </div>

                                <div style={{ marginBottom: 16 }}>
                                    <Checkbox
                                        checked={exceptionAllowMusicApps}
                                        onChange={(e) => handleAllowMusicApps(e.target.checked)}
                                    >
                                        Music Apps
                                    </Checkbox>
                                    <Text type="secondary" style={{ fontSize: 12, display: 'block', marginLeft: 24 }}>
                                        Spotify, Apple Music, YouTube Music, and other streaming apps
                                    </Text>
                                </div>

                                <Text type="secondary" style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>
                                    App Categories
                                </Text>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                    {POLICY_CATEGORIES_WITH_EXAMPLES.map(cat => (
                                        <Checkbox
                                            key={cat.key}
                                            checked={exceptionAllowedCategories.includes(cat.key)}
                                            onChange={(e) => handleAllowedCategoriesChange(cat.key, e.target.checked)}
                                        >
                                            {cat.label}
                                        </Checkbox>
                                    ))}
                                </div>

                                {exceptionAllowedApps.length === 0 && exceptionAllowedCategories.length === 0 && !exceptionAllowMusicApps && (
                                    <Alert
                                        message="No exception items selected — teachers will not be able to grant any exceptions."
                                        type="warning"
                                        showIcon
                                        style={{ marginTop: 12 }}
                                    />
                                )}
                            </>
                        )}
                    </div>

                </div>
            </Card>

            {/* Exception Usage Stats Card */}
            <Card
                title={<Space><BarChartOutlined style={{ color: '#722ed1' }} />Exception Usage</Space>}
                style={{ borderTop: '3px solid #722ed1' }}
            >
                {isLoadingStats ? (
                    <div style={{ textAlign: 'center', padding: 40 }}><Spin /></div>
                ) : (
                    <Row gutter={[16, 16]}>
                        <Col xs={12} sm={6}>
                            <div style={{ background: '#fff', border: '1px solid #d9d9d9', borderRadius: 8, padding: '16px 20px' }}>
                                <Statistic
                                    title="Today"
                                    value={stats?.exceptionsToday ?? 0}
                                    prefix={<UnlockOutlined style={{ color: '#1890ff' }} />}
                                />
                            </div>
                        </Col>
                        <Col xs={12} sm={6}>
                            <div style={{ background: '#fff', border: '1px solid #d9d9d9', borderRadius: 8, padding: '16px 20px' }}>
                                <Statistic
                                    title="This Week"
                                    value={stats?.exceptionsThisWeek ?? 0}
                                    prefix={<BarChartOutlined style={{ color: '#722ed1' }} />}
                                />
                            </div>
                        </Col>
                        <Col xs={12} sm={6}>
                            <div style={{ background: '#fff', border: '1px solid #d9d9d9', borderRadius: 8, padding: '16px 20px' }}>
                                <Statistic
                                    title="Allow All (Week)"
                                    value={stats?.allowAllCount ?? 0}
                                    valueStyle={{ color: stats?.allowAllCount > 0 ? '#faad14' : undefined }}
                                    prefix={<UnlockOutlined style={{ color: '#faad14' }} />}
                                />
                            </div>
                        </Col>
                        <Col xs={12} sm={6}>
                            <div style={{ background: '#fff', border: '1px solid #d9d9d9', borderRadius: 8, padding: '16px 20px' }}>
                                <Statistic
                                    title="Allow Specific (Week)"
                                    value={stats?.allowSpecificCount ?? 0}
                                    prefix={<FilterOutlined style={{ color: '#52c41a' }} />}
                                />
                            </div>
                        </Col>
                    </Row>
                )}
            </Card>
        </div>
    );
};

export default TeacherActivityPage;
