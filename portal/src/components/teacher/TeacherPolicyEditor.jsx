/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TeacherPolicyEditor.jsx
 * @description Modal form for creating/editing teacher class policies
 * @module portal/components/teacher/TeacherPolicyEditor
 */

import React, { useEffect } from 'react';
import { Modal, Form, Input, Select, Checkbox, Divider, Alert, Space } from 'antd';
import { BookOutlined } from '@ant-design/icons';
import { POLICY_APP_KEYS, POLICY_CATEGORIES_WITH_EXAMPLES, hasAllMusicApps, addMusicApps } from '../../config/policyItems';
import { useQuery } from '@tanstack/react-query';
import api from '../../services/api';

const { TextArea } = Input;
const { Option } = Select;

/**
 * Modal form for teacher policy creation and editing
 * Uses blacklist mode - block specific items, allow everything else
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.open - Whether modal is visible
 * @param {Function} props.onCancel - Close handler
 * @param {Function} props.onOk - Submit handler (receives policy data)
 * @param {Object} props.editingPolicy - Existing policy for edit mode (null for create)
 * @param {boolean} props.loading - Whether submission is in progress
 * @param {Object} props.form - Ant Design form instance
 * @returns {React.ReactElement} Teacher policy editor modal
 */
const TeacherPolicyEditor = ({ open, onCancel, onOk, editingPolicy, loading, form }) => {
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
        if (open) {
            if (editingPolicy) {
                const allowAppKeys = editingPolicy.rules?.allow?.appKeys || [];

                // Check if music apps are in allow list
                const allowMusicApps = hasAllMusicApps(allowAppKeys);

                // Editing existing policy
                form.setFieldsValue({
                    name: editingPolicy.name,
                    description: editingPolicy.description,
                    active: editingPolicy.active,
                    block_appKeys: editingPolicy.rules?.block?.appKeys || [],
                    block_categoryKeys: editingPolicy.rules?.block?.categoryKeys || [],
                    allow_musicApps: allowMusicApps,
                    assignedClasses: editingPolicy.assigned_classes || []
                });
            } else {
                // Creating new policy
                form.resetFields();
                form.setFieldsValue({
                    active: true,
                    allow_musicApps: false,
                    assignedClasses: []
                });
            }
        }
    }, [open, editingPolicy, form]);

    const handleOk = () => {
        form.validateFields().then(values => {
            // Build allow list - only music apps if checkbox is checked
            const allowAppKeys = values.allow_musicApps ? addMusicApps([]) : [];

            const policyData = {
                name: values.name,
                description: values.description,
                mode: 'block_specific',
                active: values.active !== undefined ? values.active : true,
                rules: {
                    allow: {
                        appKeys: allowAppKeys,
                        categoryKeys: []
                    },
                    block: {
                        appKeys: values.block_appKeys || [],
                        categoryKeys: values.block_categoryKeys || []
                    }
                },
                assignedClasses: values.assignedClasses || []
            };
            onOk(policyData);
        }).catch(info => {
            console.log('Validation Failed:', info);
        });
    };

    return (
        <Modal
            title={editingPolicy ? 'Edit Class Policy' : 'Create New Class Policy'}
            open={open}
            onCancel={onCancel}
            onOk={handleOk}
            confirmLoading={loading}
            width={700}
            destroyOnClose
            okText={editingPolicy ? 'Update Policy' : 'Create Policy'}
            okButtonProps={{
                style: {
                    background: 'linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)',
                    border: 'none'
                }
            }}
        >
            <Alert
                message="Class Policy"
                description="This policy will only apply during your class periods. When not assigned, the school's default policy applies."
                type="info"
                showIcon
                style={{ marginBottom: 16 }}
            />

            <Form form={form} layout="vertical" name="teacherPolicyEditorForm">
                <Form.Item
                    name="name"
                    label="Policy Name"
                    rules={[{ required: true, message: 'Please enter a policy name' }]}
                >
                    <Input placeholder="e.g., 'Math Class', 'Study Hall', 'Lab Work'" size="large" />
                </Form.Item>

                <Form.Item name="description" label="Description (Optional)">
                    <TextArea
                        rows={2}
                        placeholder="Brief description of this policy's purpose..."
                        size="large"
                    />
                </Form.Item>

                <Divider>Blocked Items</Divider>

                <Form.Item name="block_categoryKeys" label="Blocked Categories">
                    <Select mode="multiple" placeholder="Select categories to block" size="large">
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

                <Form.Item name="block_appKeys" label="Blocked Individual Apps">
                    <Select
                        mode="multiple"
                        placeholder="Select individual apps to block"
                        size="large"
                        options={POLICY_APP_KEYS.map(key => ({ label: key, value: key }))}
                    />
                </Form.Item>

                <Divider />

                <Form.Item name="allow_musicApps" valuePropName="checked">
                    <Checkbox>
                        <Space direction="vertical" size={0}>
                            <span><strong>Allow Music Apps</strong></span>
                            <span style={{ color: '#8c8c8c', fontSize: 12 }}>
                                When Entertainment is blocked, check this to still allow Spotify, Apple Music, YouTube Music, etc.
                            </span>
                        </Space>
                    </Checkbox>
                </Form.Item>

                <Divider />
                <Form.Item name="active" valuePropName="checked" initialValue={true}>
                    <Checkbox>Policy is Active</Checkbox>
                </Form.Item>

                <Divider orientation="left" plain>
                    <Space>
                        <BookOutlined />
                        <span style={{ fontSize: '14px', fontWeight: 500 }}>Assign to Classes (Optional)</span>
                    </Space>
                </Divider>
                <Form.Item
                    name="assignedClasses"
                    label="Select Classes"
                    tooltip="Choose which classes should use this policy."
                >
                    <Select
                        mode="multiple"
                        placeholder="Select classes (optional)"
                        size="large"
                        showSearch
                        filterOption={(input, option) =>
                            option.children.toLowerCase().includes(input.toLowerCase())
                        }
                    >
                        {(Array.isArray(classes) ? classes : [])
                            .sort((a, b) => {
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

                            return (
                                <Option key={classItem._id} value={classItem._id}>
                                    {courseName} {periodName && `(${periodName})`}
                                    {timeRange && <span style={{ color: '#8c8c8c', fontSize: '12px', marginLeft: 8 }}>{timeRange}</span>}
                                </Option>
                            );
                        })}
                    </Select>
                </Form.Item>
            </Form>
        </Modal>
    );
};

export default TeacherPolicyEditor;
