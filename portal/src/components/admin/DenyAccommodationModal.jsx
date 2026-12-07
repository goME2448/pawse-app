/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DenyAccommodationModal.jsx
 * @description Modal for admins to deny accommodation requests with reason
 * @module portal/components/admin/DenyAccommodationModal
 */

import React, { useEffect } from 'react';
import { Modal, Form, Input, Alert, Descriptions, Tag, Space, message } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    CloseCircleOutlined,
    FileProtectOutlined,
    ToolOutlined,
    FileTextOutlined,
    UserOutlined,
    StopOutlined
} from '@ant-design/icons';
import api from '../../services/api';

const { TextArea } = Input;

/**
 * Accommodation type display config
 */
const TYPE_CONFIG = {
    iep_504: { label: 'IEP/504', color: 'purple', icon: <FileProtectOutlined /> },
    assistive_tech: { label: 'Assistive Tech', color: 'cyan', icon: <ToolOutlined /> },
    full_exemption: { label: 'Full Access', color: 'red', icon: <StopOutlined /> },
    other: { label: 'Other', color: 'default', icon: <FileTextOutlined /> }
};

/**
 * Modal for denying accommodation requests
 *
 * Features:
 * - Request summary display
 * - Required denial reason
 * - Notification warning
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.open - Whether modal is visible
 * @param {Function} props.onCancel - Close handler
 * @param {Object} props.request - The accommodation request to deny
 * @returns {React.ReactElement} Deny accommodation modal
 */
const DenyAccommodationModal = ({ open, onCancel, request }) => {
    const [form] = Form.useForm();
    const queryClient = useQueryClient();

    useEffect(() => {
        if (open) {
            form.resetFields();
        }
    }, [open, form]);

    const denyMutation = useMutation({
        mutationFn: (data) => api.put(`/accommodations/${request._id}/deny`, data),
        onSuccess: () => {
            message.success('Accommodation request denied');
            queryClient.invalidateQueries({ queryKey: ['admin-accommodations'] });
            onCancel();
        },
        onError: (error) => {
            message.error(error.response?.data?.message || 'Failed to deny request');
        }
    });

    const handleSubmit = () => {
        form.validateFields().then(values => {
            denyMutation.mutate({
                denial_reason: values.denial_reason
            });
        }).catch(info => {
            console.log('Validation failed:', info);
        });
    };

    if (!request) return null;

    const typeConfig = TYPE_CONFIG[request.accommodation_type] || TYPE_CONFIG.other;
    const studentName = `${request.student_id?.first_name || ''} ${request.student_id?.last_name || ''}`;
    const teacherName = `${request.requested_by?.first_name || ''} ${request.requested_by?.last_name || ''}`;

    return (
        <Modal
            title={
                <Space>
                    <CloseCircleOutlined style={{ color: '#ff4d4f' }} />
                    <span>Deny Accommodation Request</span>
                </Space>
            }
            open={open}
            onCancel={onCancel}
            onOk={handleSubmit}
            confirmLoading={denyMutation.isPending}
            width={500}
            destroyOnClose
            okText="Deny Request"
            okButtonProps={{ danger: true }}
        >
            {/* Request Summary */}
            <div
                style={{
                    backgroundColor: '#fff2f0',
                    border: '1px solid #ffccc7',
                    borderRadius: 8,
                    padding: 16,
                    marginBottom: 20
                }}
            >
                <Descriptions column={1} size="small">
                    <Descriptions.Item label="Student">
                        <Space>
                            <UserOutlined />
                            <strong>{studentName}</strong>
                        </Space>
                    </Descriptions.Item>
                    <Descriptions.Item label="Type">
                        <Tag color={typeConfig.color} icon={typeConfig.icon}>
                            {typeConfig.label}
                        </Tag>
                    </Descriptions.Item>
                    <Descriptions.Item label="Requested by">
                        {teacherName}
                    </Descriptions.Item>
                </Descriptions>
            </div>

            {/* Warning */}
            <Alert
                message="The requesting teacher will be notified of this denial"
                type="warning"
                showIcon
                style={{ marginBottom: 20 }}
            />

            <Form form={form} layout="vertical">
                <Form.Item
                    name="denial_reason"
                    label="Denial Reason"
                    rules={[
                        { required: true, message: 'Please explain why this request is being denied' },
                        { min: 10, message: 'Please provide more detail (at least 10 characters)' }
                    ]}
                >
                    <TextArea
                        rows={4}
                        placeholder="Explain why this accommodation request is being denied..."
                        showCount
                        maxLength={500}
                    />
                </Form.Item>
            </Form>
        </Modal>
    );
};

export default DenyAccommodationModal;
