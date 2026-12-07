/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SentAnnouncementsList.jsx
 * @description Collapsible list of sent announcements with recall/delete ability
 * @module portal/components/shared/SentAnnouncementsList
 */

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { List, Button, Typography, Tag, Empty, Popconfirm, Modal, Collapse, Spin } from 'antd';
import { DeleteOutlined, SoundOutlined } from '@ant-design/icons';
import { formatDistanceToNow, isPast, formatDistanceToNowStrict } from 'date-fns';
import api from '../../services/api';

const { Text } = Typography;

/**
 * Returns a human-readable label for an announcement's target audience.
 */
const getTargetLabel = (item) => {
    if (item.target_type === 'school') return 'School-wide';
    if (item.target_type === 'grade') return `Grade ${(item.target_grades || []).join(', ')}`;
    if (item.target_type === 'class' && item.target_class_ids?.length) {
        return item.target_class_ids.map(c => c.name || 'Class').join(', ');
    }
    return item.target_type;
};

/**
 * Displays sent announcements with delete/recall capability.
 *
 * @component
 * @param {Object} props
 * @param {Function} props.messageApi - Ant Design message API for success/error toasts
 * @param {string} [props.viewerRole] - "admin" or "teacher" — admin sees sender names on teacher announcements
 */
const SentAnnouncementsList = ({ messageApi, viewerRole }) => {
    const queryClient = useQueryClient();
    const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);

    const { data, isLoading } = useQuery({
        queryKey: ['sentAnnouncements'],
        queryFn: () => api.get('/announcements/sent').then(r => r.data.announcements),
        refetchInterval: 60000,
    });

    const deleteMutation = useMutation({
        mutationFn: (id) => api.delete(`/announcements/${id}`),
        onSuccess: () => {
            messageApi.success('Announcement recalled.');
            queryClient.invalidateQueries({ queryKey: ['sentAnnouncements'] });
        },
        onError: () => {
            messageApi.error('Failed to recall announcement.');
        },
    });

    const announcements = data || [];

    if (!isLoading && announcements.length === 0) return null;

    return (
        <>
        <Collapse
            size="small"
            style={{ marginTop: 16 }}
            items={[{
                key: 'sent-announcements',
                label: (
                    <span>
                        <SoundOutlined style={{ marginRight: 8 }} />
                        Sent Announcements ({announcements.length})
                    </span>
                ),
                children: isLoading ? (
                    <Spin size="small" />
                ) : announcements.length === 0 ? (
                    <Empty description="No announcements sent" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                ) : (
                    <List
                        size="small"
                    dataSource={announcements}
                    renderItem={(item) => (
                        <List.Item
                            style={{
                                cursor: 'pointer',
                                borderRadius: 8,
                                padding: '8px 12px',
                                transition: 'background 0.2s',
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(0, 0, 0, 0.04)'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                            onClick={() => setSelectedAnnouncement(item)}
                            actions={[
                                <Popconfirm
                                    key="delete"
                                    title="Recall this announcement?"
                                    description="Students will no longer see it."
                                    onConfirm={() => deleteMutation.mutate(item._id)}
                                    okText="Recall"
                                    okButtonProps={{ danger: true }}
                                >
                                    <Button
                                        type="text"
                                        danger
                                        size="small"
                                        icon={<DeleteOutlined />}
                                        loading={deleteMutation.isPending && deleteMutation.variables === item._id}
                                        onClick={(e) => e.stopPropagation()}
                                    />
                                </Popconfirm>
                            ]}
                        >
                            <List.Item.Meta
                                title={
                                    <span>
                                        {item.body.length > 80 ? item.body.slice(0, 80) + '...' : item.body}
                                    </span>
                                }
                                description={
                                    <span style={{ fontSize: 12 }}>
                                        <Tag color={item.target_type === 'school' ? 'blue' : item.target_type === 'grade' ? 'green' : 'purple'} style={{ fontSize: 11 }}>
                                            {getTargetLabel(item)}
                                        </Tag>
                                        {item.sender_name && viewerRole === 'admin' && (
                                            <Text type="secondary">
                                                {item.sender_name} &middot;{' '}
                                            </Text>
                                        )}
                                        <Text type="secondary">
                                            {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
                                        </Text>
                                        {item.expires_at && (
                                            <Text type="secondary">
                                                {' '}&middot;{' '}
                                                {isPast(new Date(item.expires_at))
                                                    ? <Text type="danger" style={{ fontSize: 12 }}>expired</Text>
                                                    : <>expires in {formatDistanceToNowStrict(new Date(item.expires_at))}</>
                                                }
                                            </Text>
                                        )}
                                    </span>
                                }
                            />
                        </List.Item>
                    )}
                />
            ),
            }]}
        />


        <Modal
                title="Announcement"
                open={!!selectedAnnouncement}
                onCancel={() => setSelectedAnnouncement(null)}
                footer={null}
            >
                {selectedAnnouncement && (
                    <div>
                        <p style={{ whiteSpace: 'pre-wrap', marginBottom: 16 }}>{selectedAnnouncement.body}</p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                Sent to: <Tag color={selectedAnnouncement.target_type === 'school' ? 'blue' : selectedAnnouncement.target_type === 'grade' ? 'green' : 'purple'}>
                                    {getTargetLabel(selectedAnnouncement)}
                                </Tag>
                            </Text>
                            {selectedAnnouncement.sender_name && (
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                    Sent by: {selectedAnnouncement.sender_name}
                                </Text>
                            )}
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                Sent {formatDistanceToNow(new Date(selectedAnnouncement.createdAt), { addSuffix: true })}
                            </Text>
                            {selectedAnnouncement.expires_at && (
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                    {isPast(new Date(selectedAnnouncement.expires_at))
                                        ? <Text type="danger" style={{ fontSize: 12 }}>Expired</Text>
                                        : <>Expires in {formatDistanceToNowStrict(new Date(selectedAnnouncement.expires_at))}</>
                                    }
                                </Text>
                            )}
                        </div>
                    </div>
                )}
        </Modal>
        </>
    );
};

export default SentAnnouncementsList;
