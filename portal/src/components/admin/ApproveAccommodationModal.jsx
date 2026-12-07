/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ApproveAccommodationModal.jsx
 * @description Streamlined modal for admins to approve accommodation requests
 * @module portal/components/admin/ApproveAccommodationModal
 */

import React, { useEffect } from 'react';
import { Modal, Form, Input, DatePicker, Descriptions, Tag, Space, message } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    FileProtectOutlined,
    ToolOutlined,
    FileTextOutlined,
    UserOutlined,
    CheckCircleOutlined,
    StopOutlined
} from '@ant-design/icons';
import api from '../../services/api';
import dayjs from 'dayjs';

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
 * Streamlined modal for approving accommodation requests
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.open - Whether modal is visible
 * @param {Function} props.onCancel - Close handler
 * @param {Object} props.request - The accommodation request to approve
 * @returns {React.ReactElement} Approve accommodation modal
 */
const ApproveAccommodationModal = ({ open, onCancel, request }) => {
    const [form] = Form.useForm();
    const queryClient = useQueryClient();

    useEffect(() => {
        if (open && request) {
            form.resetFields();
            form.setFieldsValue({
                expiry_date: dayjs().add(1, 'year')
            });
        }
    }, [open, request, form]);

    const approveMutation = useMutation({
        mutationFn: (data) => api.put(`/accommodations/${request._id}/approve`, data),
        onSuccess: () => {
            message.success('Accommodation approved');
            queryClient.invalidateQueries({ queryKey: ['admin-accommodations'] });
            queryClient.invalidateQueries({ queryKey: ['pending-accommodations-count'] });
            onCancel();
        },
        onError: (error) => {
            message.error(error.response?.data?.message || 'Failed to approve request');
        }
    });

    const handleSubmit = () => {
        form.validateFields().then(values => {
            approveMutation.mutate({
                expiry_date: values.expiry_date.toISOString(),
                review_notes: values.notes || ''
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
                    <CheckCircleOutlined style={{ color: '#52c41a' }} />
                    <span>Approve Accommodation</span>
                </Space>
            }
            open={open}
            onCancel={onCancel}
            onOk={handleSubmit}
            confirmLoading={approveMutation.isPending}
            width={500}
            destroyOnClose
            okText="Approve"
            okButtonProps={{
                style: {
                    background: 'linear-gradient(135deg, #52c41a 0%, #73d13d 100%)',
                    border: 'none'
                }
            }}
        >
            {/* Request Summary */}
            <div
                style={{
                    backgroundColor: '#f6ffed',
                    border: '1px solid #b7eb8f',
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
                            {request.student_id?.student_details?.grade_level && (
                                <Tag>Grade {request.student_id.student_details.grade_level}</Tag>
                            )}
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
                    <Descriptions.Item label="Reason">
                        {request.request_reason}
                    </Descriptions.Item>
                    {(request.allowed_rules?.appKeys?.length > 0 || request.allowed_rules?.categoryKeys?.length > 0) && (
                        <Descriptions.Item label="Allowing">
                            <Space direction="vertical" size={0}>
                                {request.allowed_rules?.appKeys?.length > 0 && (
                                    <span>Apps: {request.allowed_rules.appKeys.join(', ')}</span>
                                )}
                                {request.allowed_rules?.categoryKeys?.length > 0 && (
                                    <span>Categories: {request.allowed_rules.categoryKeys.join(', ')}</span>
                                )}
                            </Space>
                        </Descriptions.Item>
                    )}
                </Descriptions>
            </div>

            <Form form={form} layout="vertical">
                <Form.Item
                    name="expiry_date"
                    label="Expiry Date"
                    rules={[{ required: true, message: 'Please select when this accommodation expires' }]}
                >
                    <DatePicker
                        size="large"
                        style={{ width: '100%' }}
                        disabledDate={(current) => current && current < dayjs().startOf('day')}
                    />
                </Form.Item>

                <Form.Item
                    name="notes"
                    label="Notes (optional)"
                >
                    <TextArea
                        rows={2}
                        placeholder="Any additional notes..."
                        maxLength={300}
                    />
                </Form.Item>
            </Form>
        </Modal>
    );
};

export default ApproveAccommodationModal;
