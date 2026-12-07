/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SchoolSettingsPage.jsx
 * @description School settings page for viewing school info and configuring
 *              geofence boundaries
 * @module portal/pages/admin/SchoolSettingsPage
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Form, Spin, Alert, Typography, Card, Row, Col, Space, Descriptions, Select, TimePicker, Button, Tag } from 'antd';
import { AimOutlined, CheckCircleOutlined, CloudSyncOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';

// Common US timezones
const TIMEZONE_OPTIONS = [
    { value: 'America/New_York', label: 'Eastern Time (ET)' },
    { value: 'America/Chicago', label: 'Central Time (CT)' },
    { value: 'America/Denver', label: 'Mountain Time (MT)' },
    { value: 'America/Phoenix', label: 'Arizona (MST - No DST)' },
    { value: 'America/Los_Angeles', label: 'Pacific Time (PT)' },
    { value: 'America/Anchorage', label: 'Alaska Time (AKT)' },
    { value: 'Pacific/Honolulu', label: 'Hawaii Time (HST)' },
];
import api from '../../services/api';
import GeofenceMap from '../../components/admin/GeofenceMap';
import L from 'leaflet';
import { useOutletContext } from 'react-router-dom';

const { Title, Paragraph } = Typography;

/**
 * School settings page for configuration
 *
 * Displays:
 * - Read-only school information synced from SIS (name, timezone, hours)
 * - Device protection settings
 * - Interactive geofence map for drawing school boundary polygons
 *
 * Geofence supports:
 * - Single polygon boundaries
 * - Multiple non-contiguous areas (FeatureCollection)
 * - User location centering
 *
 * @component
 * @returns {React.ReactElement} School settings page
 *
 * @example
 * // Route: /school-settings
 * <SchoolSettingsPage />
 */
const SchoolSettingsPage = () => {
    useDocumentTitle('School Settings');
    const [form] = Form.useForm();
    const queryClient = useQueryClient();
    const messageApi = useOutletContext();
    const [geofenceShape, setGeofenceShape] = useState(null);
    const [mapCenter, setMapCenter] = useState([40.7128, -74.0060]);
    const [mapKey, setMapKey] = useState(0);
    const [saveStatus, setSaveStatus] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
    const [showBoundaryTip, setShowBoundaryTip] = useState(
        () => !localStorage.getItem('geofenceTipDismissed')
    );
    const saveTimeoutRef = useRef(null);
    const isDataLoadedRef = useRef(false);

    const { data: settings, isLoading, isError } = useQuery({
        queryKey: ['schoolSettings'],
        queryFn: () => api.get('/admin/school-settings').then(res => res.data),
    });

    // Autosave function
    const performSave = useCallback(async (formValues, shape) => {
        setSaveStatus('saving');
        try {
            let geoBoundary = null;
            if (shape) {
                if (shape.type === 'FeatureCollection') {
                    geoBoundary = shape;
                } else {
                    geoBoundary = shape.geometry;
                }
            }

            const payload = {
                geo_boundary: geoBoundary,
                timezone: formValues.timezone,
                school_hours_start: formValues.school_hours_start ? formValues.school_hours_start.format('HH:mm') : null,
                school_hours_end: formValues.school_hours_end ? formValues.school_hours_end.format('HH:mm') : null,
            };

            await api.put('/admin/school-settings', payload);
            queryClient.invalidateQueries({ queryKey: ['schoolSettings'] });
            setSaveStatus('saved');
            setTimeout(() => setSaveStatus('idle'), 2000);
        } catch (err) {
            console.error('Error autosaving settings:', err);
            setSaveStatus('error');
            messageApi.error('Failed to save changes. Please try again.');
        }
    }, [queryClient, messageApi]);

    // Debounced save trigger
    const triggerAutosave = useCallback(() => {
        if (!isDataLoadedRef.current) return;

        if (saveTimeoutRef.current) {
            clearTimeout(saveTimeoutRef.current);
        }
        saveTimeoutRef.current = setTimeout(() => {
            const values = form.getFieldsValue();
            performSave(values, geofenceShape);
        }, 1000);
    }, [form, geofenceShape, performSave]);

    // Flush pending save on unmount
    useEffect(() => {
        return () => {
            if (saveTimeoutRef.current) {
                clearTimeout(saveTimeoutRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (settings) {
            // Set form values for editable fields
            form.setFieldsValue({
                timezone: settings.timezone,
                school_hours_start: settings.school_hours_start ? dayjs(settings.school_hours_start, 'HH:mm') : null,
                school_hours_end: settings.school_hours_end ? dayjs(settings.school_hours_end, 'HH:mm') : null,
            });

            if (settings.geo_boundary) {
                let shapeToLoad;

                // Check if it's a FeatureCollection (multiple shapes) or single geometry
                if (settings.geo_boundary.type === 'FeatureCollection') {
                    shapeToLoad = settings.geo_boundary;
                } else if (settings.geo_boundary.coordinates) {
                    // Single geometry - wrap in Feature
                    shapeToLoad = { type: 'Feature', geometry: settings.geo_boundary };
                }

                if (shapeToLoad) {
                    setGeofenceShape(shapeToLoad);
                    const geoJsonLayer = L.geoJSON(shapeToLoad);
                    const bounds = geoJsonLayer.getBounds();
                    if (bounds.isValid()) {
                        setMapCenter(bounds.getCenter());
                    }
                }
            } else {
                handleCenterOnUser();
            }

            // Mark data as loaded after a short delay (prevents autosave on initial render)
            setTimeout(() => {
                isDataLoadedRef.current = true;
            }, 1000);
        }
    }, [settings, form]);

    const handleCenterOnUser = () => {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const { latitude, longitude } = position.coords;
                setMapCenter([latitude, longitude]);
            },
            () => {
                messageApi.error("Could not get your location. Please ensure location services are enabled for your browser.");
            }
        );
    };

    const handleDismissBoundaryTip = () => {
        setShowBoundaryTip(false);
        localStorage.setItem('geofenceTipDismissed', 'true');
    };

    if (isLoading) return <Spin />;
    if (isError) return <Alert message="Error fetching school settings" type="error" />;

    // Handle admins without schools yet
    if (settings && settings.hasSchool === false) {
        return (
            <div>
                <Title level={2}>School Settings</Title>
                <Alert
                    message="School Not Configured"
                    description={
                        <Paragraph>
                            Your school hasn't been set up yet. Please contact your district administrator to connect your Student Information System.
                        </Paragraph>
                    }
                    type="warning"
                    showIcon
                    style={{ marginTop: 24 }}
                />
            </div>
        );
    }

    return (
        <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 148px)' }}>
            <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                    <Title level={2} style={{ margin: 0 }}>School Settings</Title>
                    <Paragraph style={{ marginTop: 8, marginBottom: 0 }}>View your school information and configure Pawse-specific settings like geofencing.</Paragraph>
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

            <Form
                form={form}
                layout="vertical"
                onValuesChange={() => triggerAutosave()}
                style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}
            >
                <Row gutter={24} align="stretch" style={{ flex: 1 }}>
                    <Col xs={24} md={12} style={{ display: 'flex', flexDirection: 'column' }}>
                        <Card title="School Information" style={{ flex: 1 }}>
                            <Descriptions column={1} bordered style={{ marginBottom: 16 }}>
                                <Descriptions.Item label="District">
                                    {settings?.district_id?.district_name || 'N/A'}
                                </Descriptions.Item>
                                <Descriptions.Item label="School Name">
                                    {settings?.school_name || 'N/A'}
                                </Descriptions.Item>
                            </Descriptions>

                            <Form.Item
                                name="timezone"
                                label="Timezone"
                                rules={[{ required: true, message: 'Please select a timezone' }]}
                            >
                                <Select
                                    options={TIMEZONE_OPTIONS}
                                    placeholder="Select timezone"
                                    showSearch
                                    optionFilterProp="label"
                                />
                            </Form.Item>

                            <Row gutter={16}>
                                <Col span={12}>
                                    <Form.Item
                                        name="school_hours_start"
                                        label="School Hours Start"
                                        rules={[{ required: true, message: 'Required' }]}
                                    >
                                        <TimePicker format="h:mm A" use12Hours style={{ width: '100%' }} />
                                    </Form.Item>
                                </Col>
                                <Col span={12}>
                                    <Form.Item
                                        name="school_hours_end"
                                        label="School Hours End"
                                        rules={[{ required: true, message: 'Required' }]}
                                    >
                                        <TimePicker format="h:mm A" use12Hours style={{ width: '100%' }} />
                                    </Form.Item>
                                </Col>
                            </Row>
                        </Card>
                    </Col>
                    <Col xs={24} md={12} style={{ display: 'flex', flexDirection: 'column' }}>
                        <Card
                            title={
                                <Space>
                                    <span>Geofence Boundary</span>
                                    <Button icon={<AimOutlined />} onClick={handleCenterOnUser} size="small">
                                        Center on My Location
                                    </Button>
                                </Space>
                            }
                            style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
                            styles={{ body: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } }}
                        >
                            {showBoundaryTip && (
                                <Alert
                                    message="How to Draw Your Boundary"
                                    description={
                                        <div>
                                            <p style={{ marginBottom: 8 }}>
                                                1. Click the blue <strong>"Draw Boundary"</strong> button in the top-right corner of the map
                                            </p>
                                            <p style={{ marginBottom: 8 }}>
                                                2. Click points on the map to create your school's boundary
                                            </p>
                                            <p style={{ marginBottom: 8 }}>
                                                3. Click the first point again to complete the polygon, or use the Edit/Delete tools to modify
                                            </p>
                                            <p style={{ marginBottom: 8 }}>
                                                4. You can create multiple shapes if desired to cover non-contiguous areas
                                            </p>
                                            <p style={{ marginBottom: 0, fontWeight: 500 }}>
                                                Draw your boundary about 10 meters larger than the actual school perimeter. Phone GPS can be off by several meters, and a tight boundary may cause students near the edge to flicker between on-campus and off-campus.
                                            </p>
                                        </div>
                                    }
                                    type="info"
                                    showIcon
                                    closable
                                    onClose={handleDismissBoundaryTip}
                                    style={{ marginBottom: 16 }}
                                />
                            )}
                            <div style={{ flex: 1, minHeight: 0 }}>
                                <GeofenceMap
                                    key={mapKey}
                                    initialShape={geofenceShape}
                                    onGeofenceChange={(shape) => {
                                        setGeofenceShape(shape);
                                        // Need to save with the new shape directly since state update is async
                                        if (isDataLoadedRef.current) {
                                            if (saveTimeoutRef.current) {
                                                clearTimeout(saveTimeoutRef.current);
                                            }
                                            saveTimeoutRef.current = setTimeout(() => {
                                                const values = form.getFieldsValue();
                                                performSave(values, shape);
                                            }, 1000);
                                        }
                                    }}
                                    center={mapCenter}
                                />
                            </div>
                        </Card>
                    </Col>
                </Row>
            </Form>
        </div>
    );
};

export default SchoolSettingsPage;
