/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file RequestAccommodationModal.jsx
 * @description Modal for teachers to request student accommodations (IEP/504, medical, assistive tech)
 * @module portal/components/teacher/RequestAccommodationModal
 */

import React, { useEffect } from 'react';
import { Modal, Form, Input, Select, Radio, Space, Alert, DatePicker, Divider, Typography } from 'antd';
import {
    FileProtectOutlined,
    ToolOutlined,
    FileTextOutlined,
    UserOutlined,
    StopOutlined
} from '@ant-design/icons';
import { POLICY_APP_KEYS, POLICY_CATEGORIES_WITH_EXAMPLES } from '../../config/policyItems';
import dayjs from 'dayjs';

const { TextArea } = Input;
const { Option } = Select;
const { Text } = Typography;
const { RangePicker } = DatePicker;

/**
 * Accommodation type options with descriptions
 * Note: Medical apps (insulin pumps, hearing aids, etc.) are always allowed by default
 */
const ACCOMMODATION_TYPES = [
    {
        value: 'iep_504',
        label: 'IEP/504 Plan',
        description: 'Student has documented IEP or 504 plan requiring app access',
        icon: <FileProtectOutlined style={{ color: '#722ed1' }} />
    },
    {
        value: 'assistive_tech',
        label: 'Assistive Technology',
        description: 'Accessibility tools needed (screen reader, speech-to-text, etc.)',
        icon: <ToolOutlined style={{ color: '#13c2c2' }} />
    },
    {
        value: 'full_exemption',
        label: 'Full Access',
        description: 'Complete exemption from all Pawse restrictions',
        icon: <StopOutlined style={{ color: '#ff4d4f' }} />
    },
    {
        value: 'other',
        label: 'Other',
        description: 'Other documented need requiring specific app access',
        icon: <FileTextOutlined style={{ color: '#8c8c8c' }} />
    }
];

/**
 * Duration preset options
 */
const DURATION_OPTIONS = [
    { value: 'school_year', label: 'School Year', description: 'Until end of current school year' },
    { value: 'semester', label: 'Semester', description: 'Until end of current semester' },
    { value: 'custom', label: 'Custom Dates', description: 'Specify exact date range' }
];

/**
 * Modal for teachers to request accommodations for students
 *
 * Features:
 * - Accommodation type selection (IEP/504, Medical, Assistive Tech, Other)
 * - App and category selection (additive only - what to allow)
 * - Justification text area
 * - Duration selection with custom date option
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.open - Whether modal is visible
 * @param {Function} props.onCancel - Close handler
 * @param {Function} props.onSubmit - Submit handler (receives accommodation data)
 * @param {Object} props.student - Student object { _id, firstName, lastName, gradeLevel }
 * @param {boolean} props.loading - Whether submission is in progress
 * @returns {React.ReactElement} Accommodation request modal
 */
const RequestAccommodationModal = ({ open, onCancel, onSubmit, student, loading }) => {
    const [form] = Form.useForm();
    const durationType = Form.useWatch('duration_type', form);
    const accommodationType = Form.useWatch('accommodation_type', form);
    const isFullExemption = accommodationType === 'full_exemption';

    useEffect(() => {
        if (open) {
            form.resetFields();
            form.setFieldsValue({
                duration_type: 'school_year'
            });
        }
    }, [open, form]);

    const handleSubmit = () => {
        form.validateFields().then(values => {
            const accommodationData = {
                student_id: student._id || student.id,
                accommodation_type: values.accommodation_type,
                allowed_rules: {
                    category_keys: values.categoryKeys || [],
                    app_keys: values.appKeys || []
                },
                request_reason: values.request_reason
            };

            // Handle duration
            if (values.duration_type === 'custom' && values.custom_dates) {
                accommodationData.requested_effective_date = values.custom_dates[0].toISOString();
                accommodationData.requested_expiry_date = values.custom_dates[1].toISOString();
            } else {
                // Let backend calculate based on school year or semester
                accommodationData.duration_preset = values.duration_type;
            }

            onSubmit(accommodationData);
        }).catch(info => {
            console.log('Validation failed:', info);
        });
    };

    if (!student) return null;

    const studentName = `${student.firstName || student.first_name} ${student.lastName || student.last_name}`;

    return (
        <Modal
            title={
                <Space>
                    <FileProtectOutlined style={{ color: '#722ed1' }} />
                    <span>Request Accommodation</span>
                </Space>
            }
            open={open}
            onCancel={onCancel}
            onOk={handleSubmit}
            confirmLoading={loading}
            width={650}
            destroyOnClose
            okText="Submit Request"
            okButtonProps={{
                style: {
                    background: 'linear-gradient(135deg, #722ed1 0%, #9254de 100%)',
                    border: 'none'
                }
            }}
        >
            {/* Student Info Header */}
            <div
                style={{
                    backgroundColor: '#f9f0ff',
                    border: '1px solid #d3adf7',
                    borderRadius: 8,
                    padding: '12px 16px',
                    marginBottom: 16,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12
                }}
            >
                <div
                    style={{
                        width: 40,
                        height: 40,
                        borderRadius: '50%',
                        backgroundColor: '#722ed1',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                    }}
                >
                    <UserOutlined style={{ color: 'white', fontSize: 18 }} />
                </div>
                <div>
                    <Text strong style={{ fontSize: 15 }}>{studentName}</Text>
                    {student.gradeLevel && (
                        <div>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                Grade {student.gradeLevel}
                            </Text>
                        </div>
                    )}
                </div>
            </div>

            {/* Info Alert */}
            <Alert
                message="Accommodation Request"
                description={
                    <>
                        This request will be sent to school administrators for review.
                        <br />
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            Note: Medical apps (insulin pumps, hearing aids, etc.) are always allowed and don't require an accommodation request.
                        </Text>
                    </>
                }
                type="info"
                showIcon
                style={{ marginBottom: 20 }}
            />

            <Form form={form} layout="vertical">
                {/* Accommodation Type */}
                <Form.Item
                    name="accommodation_type"
                    label="Accommodation Type"
                    rules={[{ required: true, message: 'Please select an accommodation type' }]}
                >
                    <Radio.Group style={{ width: '100%' }}>
                        <Space direction="vertical" style={{ width: '100%' }}>
                            {ACCOMMODATION_TYPES.map(type => (
                                <Radio key={type.value} value={type.value} style={{ width: '100%' }}>
                                    <Space>
                                        {type.icon}
                                        <div>
                                            <div style={{ fontWeight: 500 }}>{type.label}</div>
                                            <div style={{ fontSize: 12, color: '#8c8c8c' }}>
                                                {type.description}
                                            </div>
                                        </div>
                                    </Space>
                                </Radio>
                            ))}
                        </Space>
                    </Radio.Group>
                </Form.Item>

                {/* Apps & Categories - hidden for full exemption */}
                {!isFullExemption && (
                    <>
                        <Divider>Apps & Categories to Allow</Divider>

                        {/* App Selection */}
                        <Form.Item
                            name="appKeys"
                            label="Individual Applications"
                            tooltip="Specific apps the student needs access to"
                        >
                            <Select
                                mode="tags"
                                tokenSeparators={[',']}
                                placeholder="Select or type app names"
                                size="large"
                                options={[
                                    { label: 'Music (Spotify, Apple Music, etc.)', value: 'Music' },
                                    ...POLICY_APP_KEYS.map(key => ({ label: key, value: key }))
                                ]}
                            />
                        </Form.Item>

                        {/* Category Selection */}
                        <Form.Item
                            name="categoryKeys"
                            label="Application Categories"
                            tooltip="Categories of apps the student needs access to"
                        >
                            <Select
                                mode="tags"
                                tokenSeparators={[',']}
                                placeholder="Select or type category names"
                                size="large"
                            >
                                {POLICY_CATEGORIES_WITH_EXAMPLES.map(cat => {
                                    const match = cat.label.match(/^(.+?)\s*(\(.+\))$/);
                                    if (match) {
                                        const [, category, examples] = match;
                                        return (
                                            <Option key={cat.key} value={cat.key}>
                                                <strong>{category}</strong> {examples}
                                            </Option>
                                        );
                                    }
                                    return (
                                        <Option key={cat.key} value={cat.key}>
                                            <strong>{cat.label}</strong>
                                        </Option>
                                    );
                                })}
                            </Select>
                        </Form.Item>
                    </>
                )}

                {/* Full exemption notice */}
                {isFullExemption && (
                    <Alert
                        message="Full Access"
                        description="This student will be completely exempt from all Pawse restrictions. This should only be used in rare circumstances where no other accommodation type is appropriate."
                        type="warning"
                        showIcon
                        style={{ marginBottom: 16 }}
                    />
                )}

                <Divider>Justification</Divider>

                {/* Reason */}
                <Form.Item
                    name="request_reason"
                    label="Why is this accommodation needed?"
                    rules={[
                        { required: true, message: 'Please explain why this accommodation is needed' },
                        { min: 10, message: 'Please provide more detail (at least 10 characters)' }
                    ]}
                >
                    <TextArea
                        rows={3}
                        placeholder="Explain the reason for this accommodation request..."
                        showCount
                        maxLength={500}
                        size="large"
                    />
                </Form.Item>

                <Divider>Duration</Divider>

                {/* Duration Type */}
                <Form.Item
                    name="duration_type"
                    label="How long is this accommodation needed?"
                    rules={[{ required: true, message: 'Please select a duration' }]}
                >
                    <Radio.Group style={{ width: '100%' }}>
                        <Space direction="vertical" style={{ width: '100%' }}>
                            {DURATION_OPTIONS.map(opt => (
                                <Radio key={opt.value} value={opt.value}>
                                    <span style={{ fontWeight: 500 }}>{opt.label}</span>
                                    <span style={{ fontSize: 12, color: '#8c8c8c', marginLeft: 8 }}>
                                        — {opt.description}
                                    </span>
                                </Radio>
                            ))}
                        </Space>
                    </Radio.Group>
                </Form.Item>

                {/* Custom Date Range */}
                {durationType === 'custom' && (
                    <Form.Item
                        name="custom_dates"
                        label="Date Range"
                        rules={[{ required: true, message: 'Please select start and end dates' }]}
                    >
                        <RangePicker
                            size="large"
                            style={{ width: '100%' }}
                            disabledDate={(current) => current && current < dayjs().startOf('day')}
                        />
                    </Form.Item>
                )}
            </Form>
        </Modal>
    );
};

export default RequestAccommodationModal;
