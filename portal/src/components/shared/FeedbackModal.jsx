/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file FeedbackModal.jsx
 * @description Modal for submitting user feedback, bug reports, and suggestions
 * @module portal/components/shared/FeedbackModal
 */

import React, { useState, useEffect } from 'react';
import { Modal, Form, Input, Radio, Button, Space, Typography, message, Checkbox } from 'antd';
import {
    BugOutlined,
    BulbOutlined,
    QuestionCircleOutlined,
    UserOutlined,
    SendOutlined,
    ExclamationCircleOutlined
} from '@ant-design/icons';
import api from '../../services/api';

const { TextArea } = Input;
const { Text } = Typography;

/**
 * Feedback type configurations with labels, icons, placeholders, and hints
 */
const feedbackTypes = [
    {
        value: 'bug',
        label: "Something isn't working",
        icon: <BugOutlined style={{ color: '#ff4d4f' }} />,
        placeholder: "Please describe what happened...\n\nWhat were you trying to do?\nWhat happened instead?\nDoes this happen every time?",
        hint: "The more detail you provide, the faster we can fix it."
    },
    {
        value: 'question',
        label: "I have a question",
        icon: <QuestionCircleOutlined style={{ color: '#1890ff' }} />,
        placeholder: "What would you like to know?\n\nWe'll get back to you as soon as possible.",
        hint: "We typically respond within one business day."
    },
    {
        value: 'suggestion',
        label: "I have a suggestion",
        icon: <BulbOutlined style={{ color: '#faad14' }} />,
        placeholder: "What would you like to see improved or added?\n\nDescribe your idea and how it would help you.",
        hint: "We love hearing ideas from educators!"
    },
    {
        value: 'data',
        label: "Student or class data issue",
        icon: <UserOutlined style={{ color: '#722ed1' }} />,
        placeholder: "Please describe the data issue...\n\nWhich student(s) or class is affected?\nWhat seems wrong?\nWhat should it show instead?",
        hint: "Include student names or class info if relevant."
    }
];

/**
 * Feedback submission modal
 *
 * Allows users to submit bug reports, suggestions, questions, or data issues.
 * Auto-captures browser info and current page for context.
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.visible - Whether the modal is visible
 * @param {Function} props.onClose - Handler to close the modal
 * @returns {React.ReactElement} Feedback modal
 */
const FeedbackModal = ({ visible, onClose }) => {
    const [form] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);
    const [selectedType, setSelectedType] = useState('bug');

    // Reset form when modal opens
    useEffect(() => {
        if (visible) {
            form.resetFields();
            setSelectedType('bug');
        }
    }, [visible, form]);

    const currentTypeConfig = feedbackTypes.find(t => t.value === selectedType) || feedbackTypes[0];

    const getBrowserInfo = () => {
        const ua = navigator.userAgent;
        let browser = 'Unknown';
        let os = 'Unknown';

        if (ua.includes('Firefox')) browser = 'Firefox';
        else if (ua.includes('Chrome') && !ua.includes('Edg')) browser = 'Chrome';
        else if (ua.includes('Safari') && !ua.includes('Chrome')) browser = 'Safari';
        else if (ua.includes('Edg')) browser = 'Edge';

        if (ua.includes('Windows')) os = 'Windows';
        else if (ua.includes('Mac')) os = 'macOS';
        else if (ua.includes('Linux')) os = 'Linux';
        else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';
        else if (ua.includes('Android')) os = 'Android';

        return `${browser} on ${os}`;
    };

    const handleSubmit = async (values) => {
        setSubmitting(true);
        try {
            // Build the full message with context
            let fullMessage = values.message;

            // Add student/class context if provided
            if (values.affectedContext && values.affectedContext.trim()) {
                fullMessage += `\n\n---\nAffected student/class: ${values.affectedContext.trim()}`;
            }

            // Add urgency note if checked
            if (values.isUrgent) {
                fullMessage += `\n\n[URGENT: This is blocking my work]`;
            }

            await api.post('/feedback', {
                type: values.type,
                message: fullMessage,
                currentPage: window.location.pathname,
                browserInfo: getBrowserInfo(),
                isUrgent: values.isUrgent || false
            });

            message.success("Thanks for your feedback! We'll look into it soon.");
            form.resetFields();
            onClose();
        } catch (error) {
            console.error('Failed to submit feedback:', error);
            message.error(error.response?.data?.message || 'Failed to submit feedback. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleCancel = () => {
        form.resetFields();
        onClose();
    };

    const handleTypeChange = (e) => {
        setSelectedType(e.target.value);
    };

    return (
        <Modal
            title="How can we help?"
            open={visible}
            onCancel={handleCancel}
            footer={null}
            width={520}
            destroyOnClose
        >
            <Form
                form={form}
                layout="vertical"
                onFinish={handleSubmit}
                initialValues={{ type: 'bug' }}
            >
                <Form.Item
                    name="type"
                    style={{ marginBottom: 16 }}
                >
                    <Radio.Group onChange={handleTypeChange} style={{ width: '100%' }}>
                        <Space direction="vertical" style={{ width: '100%' }}>
                            {feedbackTypes.map(type => (
                                <Radio
                                    key={type.value}
                                    value={type.value}
                                    style={{
                                        width: '100%',
                                        padding: '8px 12px',
                                        borderRadius: '8px',
                                        border: selectedType === type.value
                                            ? '2px solid #1890ff'
                                            : '1px solid #d9d9d9',
                                        background: selectedType === type.value
                                            ? '#e6f7ff'
                                            : 'transparent',
                                        transition: 'all 0.2s'
                                    }}
                                >
                                    <Space>
                                        {type.icon}
                                        <span style={{ fontWeight: selectedType === type.value ? 500 : 400 }}>
                                            {type.label}
                                        </span>
                                    </Space>
                                </Radio>
                            ))}
                        </Space>
                    </Radio.Group>
                </Form.Item>

                <Form.Item
                    name="message"
                    rules={[
                        { required: true, message: 'Please describe your feedback' },
                        { max: 5000, message: 'Message is too long (max 5000 characters)' }
                    ]}
                    style={{ marginBottom: 12 }}
                >
                    <TextArea
                        rows={5}
                        placeholder={currentTypeConfig.placeholder}
                        showCount
                        maxLength={5000}
                        style={{ resize: 'none' }}
                    />
                </Form.Item>

                <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 16 }}>
                    {currentTypeConfig.hint}
                </Text>

                {/* Optional context field for student/class issues */}
                {(selectedType === 'bug' || selectedType === 'data') && (
                    <Form.Item
                        name="affectedContext"
                        label={<Text type="secondary" style={{ fontSize: 13 }}>Affected student or class (optional)</Text>}
                        style={{ marginBottom: 12 }}
                    >
                        <Input
                            placeholder="e.g., John Smith, Period 3 English"
                            prefix={<UserOutlined style={{ color: '#bfbfbf' }} />}
                        />
                    </Form.Item>
                )}

                {/* Urgency checkbox for bugs */}
                {selectedType === 'bug' && (
                    <Form.Item
                        name="isUrgent"
                        valuePropName="checked"
                        style={{ marginBottom: 16 }}
                    >
                        <Checkbox>
                            <Space>
                                <ExclamationCircleOutlined style={{ color: '#ff4d4f' }} />
                                <span>This is blocking my work</span>
                            </Space>
                        </Checkbox>
                    </Form.Item>
                )}

                <div style={{
                    background: '#f5f5f5',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    marginBottom: 16,
                    fontSize: 12,
                    color: '#8c8c8c'
                }}>
                    Your name and email will be included so we can follow up if needed.
                </div>

                <Form.Item style={{ marginBottom: 0 }}>
                    <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
                        <Button onClick={handleCancel}>
                            Cancel
                        </Button>
                        <Button
                            type="primary"
                            htmlType="submit"
                            loading={submitting}
                            icon={<SendOutlined />}
                        >
                            Send
                        </Button>
                    </Space>
                </Form.Item>
            </Form>
        </Modal>
    );
};

export default FeedbackModal;
