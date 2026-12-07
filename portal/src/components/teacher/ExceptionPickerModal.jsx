/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ExceptionPickerModal.jsx
 * @description Modal for creating exceptions with reason templates and duration options
 * @module portal/components/teacher/ExceptionPickerModal
 */

import React, { useState } from 'react';
import { Modal, Radio, Space, Input, Button, Typography, Alert } from 'antd';
import { SafetyOutlined } from '@ant-design/icons';

const { Text } = Typography;
const { TextArea } = Input;

/**
 * Pre-defined exception reason templates
 * @type {Array<{id: string, label: string, description: string, reason: string}>}
 */
const EXCEPTION_TEMPLATES = [
    {
        id: 'research',
        label: 'Research Project',
        description: 'Student needs access for educational research',
        reason: 'Research project - approved by teacher'
    },
    {
        id: 'presentation',
        label: 'Presentation',
        description: 'Student is giving a presentation',
        reason: 'Giving class presentation'
    },
    {
        id: 'testing',
        label: 'Testing/Assessment',
        description: 'Student needs access for online testing',
        reason: 'Online testing/assessment'
    },
    {
        id: 'technical',
        label: 'Technical Issue',
        description: 'Device or app experiencing technical issues',
        reason: 'Technical difficulties with device'
    },
    {
        id: 'emergency',
        label: 'Emergency',
        description: 'Emergency situation requiring device access',
        reason: 'Emergency - teacher approved'
    },
    {
        id: 'custom',
        label: 'Custom Reason',
        description: 'Enter your own reason',
        reason: ''
    }
];

/**
 * Duration options for exceptions
 * @type {Array<{value: number|string, label: string}>}
 */
const DURATION_OPTIONS = [
    { value: 15, label: '15 Minutes' },
    { value: 30, label: '30 Minutes' },
    { value: 'period', label: 'Until End of Period' }
];

/**
 * Modal for creating student exceptions with template-based reasons
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.visible - Whether modal is visible
 * @param {Function} props.onCancel - Close handler
 * @param {Function} props.onConfirm - Submit handler (receives reason, duration, periodEndTime)
 * @param {boolean} props.loading - Whether submission is in progress
 * @param {boolean} props.isClassWide - Whether exception applies to entire class
 * @param {string} props.studentName - Name of student (for individual exceptions)
 * @param {string} props.periodEndTime - End time of current period
 * @returns {React.ReactElement} Exception picker modal
 */
const ExceptionPickerModal = ({
    visible,
    onCancel,
    onConfirm,
    loading = false,
    isClassWide = false,
    studentName = null,
    periodEndTime = null
}) => {
    const [selectedTemplate, setSelectedTemplate] = useState('research');
    const [customReason, setCustomReason] = useState('');
    const [duration, setDuration] = useState(15);

    const handleConfirm = () => {
        const template = EXCEPTION_TEMPLATES.find(t => t.id === selectedTemplate);
        const reason = selectedTemplate === 'custom' ? customReason : template.reason;

        if (!reason.trim()) {
            return;
        }

        onConfirm({
            reason,
            duration,
            periodEndTime
        });
    };

    const handleCancel = () => {
        setSelectedTemplate('research');
        setCustomReason('');
        setDuration(15);
        onCancel();
    };

    const isValid = selectedTemplate === 'custom' ? customReason.trim().length > 0 : true;

    return (
        <Modal
            title={
                <Space>
                    <SafetyOutlined style={{ color: '#faad14' }} />
                    {isClassWide ? 'Create Class-Wide Exception' : `Create Exception for ${studentName}`}
                </Space>
            }
            open={visible}
            onCancel={handleCancel}
            onOk={handleConfirm}
            confirmLoading={loading}
            okText="Create Exception"
            okButtonProps={{ disabled: !isValid, size: 'large' }}
            cancelButtonProps={{ size: 'large' }}
            width={500}
        >
            <Space direction="vertical" size="large" style={{ width: '100%' }}>
                <Alert
                    message={isClassWide ? 'This exception will apply to all students in the class' : 'This exception will temporarily grant device access'}
                    type="info"
                    showIcon
                />

                <div>
                    <Text strong style={{ marginBottom: 8, display: 'block' }}>Reason Template</Text>
                    <Radio.Group
                        value={selectedTemplate}
                        onChange={(e) => setSelectedTemplate(e.target.value)}
                        style={{ width: '100%' }}
                    >
                        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                            {EXCEPTION_TEMPLATES.map(template => (
                                <Radio
                                    key={template.id}
                                    value={template.id}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'flex-start',
                                        padding: '12px',
                                        border: '1px solid #d9d9d9',
                                        borderRadius: '8px',
                                        background: selectedTemplate === template.id ? '#e6f7ff' : 'transparent'
                                    }}
                                >
                                    <div style={{ marginLeft: 8 }}>
                                        <div style={{ fontWeight: 500 }}>{template.label}</div>
                                        <Text type="secondary" style={{ fontSize: '12px' }}>
                                            {template.description}
                                        </Text>
                                    </div>
                                </Radio>
                            ))}
                        </Space>
                    </Radio.Group>
                </div>

                {selectedTemplate === 'custom' && (
                    <div>
                        <Text strong style={{ marginBottom: 8, display: 'block' }}>Custom Reason</Text>
                        <TextArea
                            value={customReason}
                            onChange={(e) => setCustomReason(e.target.value)}
                            placeholder="Enter reason for exception..."
                            rows={3}
                            maxLength={200}
                            showCount
                        />
                    </div>
                )}

                <div>
                    <Text strong style={{ marginBottom: 8, display: 'block' }}>Duration</Text>
                    <Radio.Group
                        value={duration}
                        onChange={(e) => setDuration(e.target.value)}
                        style={{ width: '100%' }}
                    >
                        <Space direction="vertical" size="small" style={{ width: '100%' }}>
                            {DURATION_OPTIONS.map(option => (
                                <Radio
                                    key={option.value}
                                    value={option.value}
                                    style={{
                                        display: 'block',
                                        padding: '8px',
                                        border: '1px solid #d9d9d9',
                                        borderRadius: '8px',
                                        background: duration === option.value ? '#e6f7ff' : 'transparent'
                                    }}
                                >
                                    {option.label}
                                </Radio>
                            ))}
                        </Space>
                    </Radio.Group>
                </div>
            </Space>
        </Modal>
    );
};

export default ExceptionPickerModal;
