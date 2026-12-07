/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SendAnnouncementModal.jsx
 * @description Modal for teachers and admins to send announcements to students
 * @module portal/components/shared/SendAnnouncementModal
 */

import React, { useState } from 'react';
import { Modal, Input, Checkbox, Radio, Space, Typography, Alert, Tag } from 'antd';

const { TextArea } = Input;
const { Text } = Typography;

/**
 * Modal for composing and sending announcements.
 *
 * Teachers see a class selector (checkboxes for their enrolled classes).
 * Admins see a target type selector (school-wide or select grades).
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.visible - Whether the modal is open
 * @param {Function} props.onCancel - Close handler
 * @param {Function} props.onSend - Send handler ({ body, target_type, target_class_ids?, target_grades?, expires_at? })
 * @param {boolean} props.sending - Loading state for the send button
 * @param {string} props.senderType - "teacher" or "admin"
 * @param {Array} props.classes - Teacher's enrolled classes [{ _id, name }] (teacher only)
 * @param {Array} props.todayClassIds - Class IDs occurring on the selected day (teacher only, for highlighting)
 * @param {Array} props.gradeOptions - Available grade levels ["09", "10", ...] (admin only)
 */
const SendAnnouncementModal = ({
    visible,
    onCancel,
    onSend,
    sending = false,
    senderType,
    classes = [],
    todayClassIds = [],
    gradeOptions = [],
}) => {
    const [body, setBody] = useState('');
    const [selectedClassIds, setSelectedClassIds] = useState([]);
    const [targetType, setTargetType] = useState('school');
    const [selectedGrades, setSelectedGrades] = useState([]);
    const [expiryPreset, setExpiryPreset] = useState('7d');

    const expiryPresets = [
        { label: '24 hours', value: '24h' },
        { label: '7 days', value: '7d' },
        { label: '1 month', value: '1m' },
        { label: 'End of semester', value: 'semester' },
        { label: 'End of year', value: 'year' },
    ];

    const resolveExpiry = (preset) => {
        const now = new Date();
        switch (preset) {
            case '24h': return new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
            case '7d': return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
            case '1m': return new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
            case 'semester': {
                const y = now.getFullYear();
                // If before July, end of spring semester (June 30); otherwise end of fall (Dec 31)
                return now.getMonth() < 6
                    ? new Date(y, 5, 30, 23, 59, 59).toISOString()
                    : new Date(y, 11, 31, 23, 59, 59).toISOString();
            }
            case 'year': return new Date(now.getFullYear(), 11, 31, 23, 59, 59).toISOString();
            default: return undefined;
        }
    };

    const resetForm = () => {
        setBody('');
        setSelectedClassIds([]);
        setTargetType('school');
        setSelectedGrades([]);
        setExpiryPreset('7d');
    };

    const handleSend = () => {
        const payload = {
            body: body.trim(),
            expires_at: resolveExpiry(expiryPreset),
        };

        if (senderType === 'teacher') {
            payload.target_type = 'class';
            payload.target_class_ids = selectedClassIds;
        } else {
            payload.target_type = targetType;
            if (targetType === 'grade') {
                payload.target_grades = selectedGrades;
            }
        }

        onSend(payload);
        resetForm();
    };

    const canSend = () => {
        if (!body.trim()) return false;
        if (senderType === 'teacher' && selectedClassIds.length === 0) return false;
        if (senderType === 'admin' && targetType === 'grade' && selectedGrades.length === 0) return false;
        return true;
    };

    return (
        <Modal
            title="Send Announcement"
            open={visible}
            onCancel={() => { resetForm(); onCancel(); }}
            onOk={handleSend}
            okText="Send"
            okButtonProps={{ disabled: !canSend(), loading: sending }}
            destroyOnClose
        >
            {/* Target selector */}
            {senderType === 'teacher' ? (
                <div style={{ marginBottom: 16 }}>
                    <Text strong style={{ display: 'block', marginBottom: 8 }}>Send to:</Text>
                    <Checkbox.Group
                        value={selectedClassIds}
                        onChange={setSelectedClassIds}
                    >
                        <Space direction="vertical">
                            {[...classes].sort((a, b) => {
                                const aToday = todayClassIds.includes(a._id) ? 0 : 1;
                                const bToday = todayClassIds.includes(b._id) ? 0 : 1;
                                return aToday - bToday;
                            }).map(cls => (
                                <Checkbox key={cls._id} value={cls._id}>
                                    {cls.name}
                                    {todayClassIds.includes(cls._id) && (
                                        <Tag color="blue" style={{ marginLeft: 8, fontSize: 11 }}>Today</Tag>
                                    )}
                                </Checkbox>
                            ))}
                        </Space>
                    </Checkbox.Group>
                    {classes.length === 0 && (
                        <Alert message="No classes found." type="info" showIcon style={{ marginTop: 8 }} />
                    )}
                </div>
            ) : (
                <div style={{ marginBottom: 16 }}>
                    <Text strong style={{ display: 'block', marginBottom: 8 }}>Target:</Text>
                    <Radio.Group value={targetType} onChange={e => setTargetType(e.target.value)}>
                        <Space direction="vertical">
                            <Radio value="school">School-wide</Radio>
                            <Radio value="grade">Select Grades</Radio>
                        </Space>
                    </Radio.Group>

                    {targetType === 'grade' && (
                        <div style={{ marginTop: 12, marginLeft: 24 }}>
                            <Checkbox.Group
                                value={selectedGrades}
                                onChange={setSelectedGrades}
                            >
                                <Space wrap>
                                    {gradeOptions.map(g => (
                                        <Checkbox key={g} value={g}>Grade {g}</Checkbox>
                                    ))}
                                </Space>
                            </Checkbox.Group>
                        </div>
                    )}
                </div>
            )}

            {/* Message body */}
            <div style={{ marginBottom: 16 }}>
                <Text strong style={{ display: 'block', marginBottom: 8 }}>Message:</Text>
                <TextArea
                    value={body}
                    onChange={e => setBody(e.target.value)}
                    placeholder="Type your announcement..."
                    maxLength={500}
                    showCount
                    rows={4}
                    autoFocus
                />
            </div>

            {/* Expiry preset */}
            <div>
                <Text strong style={{ display: 'block', marginBottom: 8 }}>Expires after:</Text>
                <Radio.Group value={expiryPreset} onChange={e => setExpiryPreset(e.target.value)}>
                    <Space wrap>
                        {expiryPresets.map(p => (
                            <Radio.Button key={p.value} value={p.value}>{p.label}</Radio.Button>
                        ))}
                    </Space>
                </Radio.Group>
            </div>
        </Modal>
    );
};

export default SendAnnouncementModal;
