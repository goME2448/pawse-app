/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AssignPolicyModal.jsx
 * @description Modal for assigning a teacher policy to multiple classes,
 *              with multi-select dropdown sorted by period time
 * @module portal/components/teacher/AssignPolicyModal
 */

import React, { useEffect } from 'react';
import { Modal, Select, Alert, Space, Tag } from 'antd';
import { BookOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import api from '../../services/api';

const { Option } = Select;

/**
 * Modal for bulk-assigning a policy to teacher's classes
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.open - Whether modal is visible
 * @param {Function} props.onCancel - Close handler
 * @param {Function} props.onOk - Submit handler (receives selected class IDs)
 * @param {Object} props.policy - Policy being assigned
 * @param {boolean} props.loading - Whether submission is in progress
 * @param {string[]} props.selectedClasses - Currently selected class IDs
 * @param {Function} props.setSelectedClasses - State setter for selections
 * @returns {React.ReactElement} Assign policy modal
 */
const AssignPolicyModal = ({ open, onCancel, onOk, policy, loading, selectedClasses, setSelectedClasses }) => {
    // Fetch teacher's classes
    const { data: classes = [] } = useQuery({
        queryKey: ['teacher-classes'],
        queryFn: async () => {
            const response = await api.get('/teacher/classes');
            return response.data.classes || [];
        },
        enabled: open
    });

    useEffect(() => {
        if (open && policy) {
            // Pre-select classes that already have this policy assigned
            setSelectedClasses(policy.assigned_classes || []);
        }
    }, [open, policy, setSelectedClasses]);

    const handleOk = () => {
        onOk(selectedClasses);
    };

    const handleCancel = () => {
        setSelectedClasses([]);
        onCancel();
    };

    return (
        <Modal
            title={
                <Space>
                    <BookOutlined style={{ color: '#3b82f6' }} />
                    <span>Assign Classes to "{policy?.name}"</span>
                </Space>
            }
            open={open}
            onCancel={handleCancel}
            onOk={handleOk}
            confirmLoading={loading}
            width={600}
            okText="Update Assignments"
            okButtonProps={{
                style: {
                    background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                    border: 'none'
                }
            }}
        >
            <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                <Alert
                    message="Manage Class Assignments"
                    description={
                        <div>
                            Select which classes should use this policy. Classes without a teacher policy will use the school's default policy.
                            <div style={{ marginTop: 8 }}>
                                <strong>Policy Mode:</strong>{' '}
                                <Tag color={policy?.mode === 'allow_specific' ? 'success' : 'error'}>
                                    {policy?.mode === 'allow_specific' ? 'Whitelist' : 'Blacklist'}
                                </Tag>
                            </div>
                        </div>
                    }
                    type="info"
                    showIcon
                    style={{ marginBottom: 16 }}
                />

                <div>
                    <label style={{ display: 'block', marginBottom: 8, fontWeight: 500 }}>
                        Select Classes
                    </label>
                    <Select
                        mode="multiple"
                        placeholder="Select classes to assign this policy"
                        value={selectedClasses}
                        onChange={setSelectedClasses}
                        size="large"
                        style={{ width: '100%' }}
                        showSearch
                        filterOption={(input, option) =>
                            option.children.props?.children?.[0]?.toLowerCase().includes(input.toLowerCase()) ||
                            option.children.props?.children?.[1]?.props?.children?.toLowerCase().includes(input.toLowerCase())
                        }
                        maxTagCount="responsive"
                    >
                        {(Array.isArray(classes) ? classes : [])
                            .sort((a, b) => {
                                // Sort by period start time, then by course name
                                const periodA = a.periods?.[0];
                                const periodB = b.periods?.[0];

                                if (periodA?.start_time && periodB?.start_time) {
                                    const timeCompare = periodA.start_time.localeCompare(periodB.start_time);
                                    if (timeCompare !== 0) return timeCompare;
                                }

                                const nameA = a.course_id?.name || a.name || '';
                                const nameB = b.course_id?.name || b.name || '';
                                return nameA.localeCompare(nameB);
                            })
                            .map(classItem => {
                            const courseName = classItem.course_id?.name || classItem.name || 'Unnamed Course';
                            const period = classItem.periods?.[0];
                            const periodName = period?.name || '';
                            const timeRange = period ? `${period.start_time} - ${period.end_time}` : '';
                            const isAssigned = selectedClasses.includes(classItem._id);

                            return (
                                <Option key={classItem._id} value={classItem._id}>
                                    <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                                        <span>
                                            {courseName} {periodName && `(${periodName})`}
                                            {timeRange && <span style={{ color: '#8c8c8c', fontSize: '12px', marginLeft: 8 }}>{timeRange}</span>}
                                        </span>
                                        {isAssigned && <CheckCircleOutlined style={{ color: '#52c41a' }} />}
                                    </Space>
                                </Option>
                            );
                        })}
                    </Select>
                </div>

                {selectedClasses.length > 0 && (
                    <Alert
                        message={`This policy will be assigned to ${selectedClasses.length} class(es)`}
                        type="success"
                        showIcon
                    />
                )}

                {selectedClasses.length === 0 && (
                    <Alert
                        message="No classes selected"
                        description="This policy will not be assigned to any classes. The school's default policy will apply."
                        type="warning"
                        showIcon
                    />
                )}
            </Space>
        </Modal>
    );
};

export default AssignPolicyModal;
