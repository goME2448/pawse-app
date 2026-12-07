/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AccommodationDetailModal.jsx
 * @description Modal showing full accommodation request details for admins
 * @module portal/components/admin/AccommodationDetailModal
 */

import React from 'react';
import { Modal, Descriptions, Tag, Space, Alert, Button, Typography, Divider, Popconfirm } from 'antd';
import {
    FileProtectOutlined,
    ToolOutlined,
    FileTextOutlined,
    UserOutlined,
    ClockCircleOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    ExclamationCircleOutlined,
    StopOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';

const { Title, Text } = Typography;

/**
 * Status banner config
 */
const STATUS_CONFIG = {
    pending: { color: '#faad14', bgColor: '#fffbe6', borderColor: '#ffe58f', icon: <ClockCircleOutlined />, text: 'PENDING REVIEW' },
    approved: { color: '#52c41a', bgColor: '#f6ffed', borderColor: '#b7eb8f', icon: <CheckCircleOutlined />, text: 'APPROVED' },
    denied: { color: '#ff4d4f', bgColor: '#fff2f0', borderColor: '#ffccc7', icon: <CloseCircleOutlined />, text: 'DENIED' },
    expired: { color: '#8c8c8c', bgColor: '#fafafa', borderColor: '#d9d9d9', icon: <ExclamationCircleOutlined />, text: 'EXPIRED' },
    revoked: { color: '#8c8c8c', bgColor: '#fafafa', borderColor: '#d9d9d9', icon: <CloseCircleOutlined />, text: 'REVOKED' }
};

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
 * Documentation type labels
 */
const DOCUMENTATION_LABELS = {
    iep_document: 'IEP Document',
    '504_plan': '504 Plan',
    medical_note: 'Medical Note',
    parent_request: 'Parent Request',
    other: 'Other Documentation'
};

/**
 * Modal showing full accommodation details
 *
 * Features:
 * - Status banner
 * - Student and request info
 * - Review details (if reviewed)
 * - Action buttons based on status
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.open - Whether modal is visible
 * @param {Function} props.onCancel - Close handler
 * @param {Object} props.request - The accommodation request
 * @param {Function} props.onApprove - Approve handler (for pending)
 * @param {Function} props.onDeny - Deny handler (for pending)
 * @param {Function} props.onRevoke - Revoke handler (for approved)
 * @returns {React.ReactElement} Accommodation detail modal
 */
const AccommodationDetailModal = ({ open, onCancel, request, onApprove, onDeny, onRevoke }) => {
    if (!request) return null;

    const statusConfig = STATUS_CONFIG[request.status] || STATUS_CONFIG.pending;
    const typeConfig = TYPE_CONFIG[request.accommodation_type] || TYPE_CONFIG.other;
    const studentName = `${request.student_id?.first_name || ''} ${request.student_id?.last_name || ''}`;
    const teacherName = `${request.requested_by?.first_name || ''} ${request.requested_by?.last_name || ''}`;
    const reviewerName = request.reviewed_by
        ? `${request.reviewed_by.first_name || ''} ${request.reviewed_by.last_name || ''}`
        : null;

    // Build footer buttons based on status
    const getFooterButtons = () => {
        const buttons = [
            <Button key="close" onClick={onCancel}>
                Close
            </Button>
        ];

        if (request.status === 'pending') {
            buttons.unshift(
                <Button
                    key="deny"
                    danger
                    onClick={onDeny}
                >
                    Deny
                </Button>
            );
            buttons.unshift(
                <Button
                    key="approve"
                    type="primary"
                    onClick={onApprove}
                    style={{
                        background: 'linear-gradient(135deg, #52c41a 0%, #73d13d 100%)',
                        border: 'none'
                    }}
                >
                    Approve
                </Button>
            );
        } else if (request.status === 'approved') {
            buttons.unshift(
                <Popconfirm
                    key="revoke"
                    title="Revoke this accommodation?"
                    description="This will remove the student's approved accommodation."
                    onConfirm={onRevoke}
                    okText="Revoke"
                    okButtonProps={{ danger: true }}
                >
                    <Button danger>Revoke</Button>
                </Popconfirm>
            );
        }

        return buttons;
    };

    return (
        <Modal
            title={
                <Space>
                    <FileProtectOutlined style={{ color: '#722ed1' }} />
                    <span>Accommodation Details</span>
                </Space>
            }
            open={open}
            onCancel={onCancel}
            footer={getFooterButtons()}
            width={600}
            destroyOnClose
        >
            {/* Status Banner */}
            <div
                style={{
                    backgroundColor: statusConfig.bgColor,
                    border: `2px solid ${statusConfig.borderColor}`,
                    borderRadius: 8,
                    padding: '12px 16px',
                    marginBottom: 20,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12
                }}
            >
                <span style={{ color: statusConfig.color, fontSize: 24 }}>
                    {statusConfig.icon}
                </span>
                <Text strong style={{ color: statusConfig.color, fontSize: 16 }}>
                    {statusConfig.text}
                </Text>
            </div>

            {/* Student Info */}
            <div
                style={{
                    backgroundColor: '#f9f0ff',
                    border: '1px solid #d3adf7',
                    borderRadius: 8,
                    padding: '12px 16px',
                    marginBottom: 20,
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
                    {request.student_id?.student_details?.grade_level && (
                        <div>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                Grade {request.student_id.student_details.grade_level}
                            </Text>
                        </div>
                    )}
                </div>
            </div>

            {/* Request Details */}
            <Title level={5} style={{ marginBottom: 12 }}>Request Details</Title>
            <Descriptions column={1} bordered size="small" style={{ marginBottom: 20 }}>
                <Descriptions.Item label="Accommodation Type">
                    <Tag color={typeConfig.color} icon={typeConfig.icon}>
                        {typeConfig.label}
                    </Tag>
                </Descriptions.Item>
                <Descriptions.Item label="Requested By">
                    {teacherName}
                </Descriptions.Item>
                <Descriptions.Item label="Request Date">
                    {dayjs(request.requested_at).format('MMMM D, YYYY [at] h:mm A')}
                </Descriptions.Item>
                <Descriptions.Item label="Justification">
                    {request.request_reason}
                </Descriptions.Item>
                <Descriptions.Item label="Apps Requested">
                    {request.allowed_rules?.appKeys?.length > 0
                        ? request.allowed_rules.appKeys.join(', ')
                        : 'None specified'}
                </Descriptions.Item>
                <Descriptions.Item label="Categories Requested">
                    {request.allowed_rules?.categoryKeys?.length > 0
                        ? request.allowed_rules.categoryKeys.join(', ')
                        : 'None specified'}
                </Descriptions.Item>
            </Descriptions>

            {/* Review Details (if reviewed) */}
            {request.reviewed_at && (
                <>
                    <Divider />
                    <Title level={5} style={{ marginBottom: 12 }}>Review Information</Title>
                    <Descriptions column={1} bordered size="small">
                        <Descriptions.Item label="Reviewed By">
                            {reviewerName}
                        </Descriptions.Item>
                        <Descriptions.Item label="Reviewed On">
                            {dayjs(request.reviewed_at).format('MMMM D, YYYY [at] h:mm A')}
                        </Descriptions.Item>

                        {request.status === 'approved' && (
                            <>
                                <Descriptions.Item label="Documentation Type">
                                    {DOCUMENTATION_LABELS[request.documentation_type] || request.documentation_type}
                                </Descriptions.Item>
                                {request.documentation_notes && (
                                    <Descriptions.Item label="Documentation Notes">
                                        {request.documentation_notes}
                                    </Descriptions.Item>
                                )}
                                <Descriptions.Item label="Effective Date">
                                    {dayjs(request.effective_date).format('MMMM D, YYYY')}
                                </Descriptions.Item>
                                <Descriptions.Item label="Expiry Date">
                                    {dayjs(request.expiry_date).format('MMMM D, YYYY')}
                                </Descriptions.Item>
                            </>
                        )}

                        {request.status === 'denied' && request.denial_reason && (
                            <Descriptions.Item label="Denial Reason">
                                <Text type="danger">{request.denial_reason}</Text>
                            </Descriptions.Item>
                        )}

                        {request.status === 'revoked' && request.revoke_reason && (
                            <Descriptions.Item label="Revoke Reason">
                                <Text type="secondary">{request.revoke_reason}</Text>
                            </Descriptions.Item>
                        )}
                    </Descriptions>
                </>
            )}

            {/* Expiring Soon Warning */}
            {request.status === 'approved' && request.expiry_date && (
                (() => {
                    const daysUntilExpiry = dayjs(request.expiry_date).diff(dayjs(), 'day');
                    if (daysUntilExpiry <= 30 && daysUntilExpiry > 0) {
                        return (
                            <Alert
                                message={`This accommodation expires in ${daysUntilExpiry} day${daysUntilExpiry !== 1 ? 's' : ''}`}
                                type="warning"
                                showIcon
                                style={{ marginTop: 20 }}
                            />
                        );
                    }
                    return null;
                })()
            )}
        </Modal>
    );
};

export default AccommodationDetailModal;
