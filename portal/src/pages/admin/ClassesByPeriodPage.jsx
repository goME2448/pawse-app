/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ClassesByPeriodPage.jsx
 * @description Detail page showing all classes assigned to a specific period,
 *              grouped by department and course with expandable roster views
 * @module portal/pages/admin/ClassesByPeriodPage
 */

import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { useQuery } from '@tanstack/react-query';
import { Table, Typography, Spin, Alert, Breadcrumb, Tag, Card, Space, Descriptions, Empty, Collapse, Button, Select } from 'antd';
import { BookOutlined, UserOutlined, TeamOutlined, ArrowLeftOutlined, CalendarOutlined } from '@ant-design/icons';
import api from '../../services/api';

const { Title, Text, Paragraph } = Typography;

/**
 * Expandable class details component showing course info, teachers, and students
 *
 * @component
 * @param {Object} props
 * @param {Object} props.classInstance - Class instance object with course and school info
 * @param {Array} props.studentColumns - Column definitions for student table
 * @returns {React.ReactElement} Expandable class detail view
 */
const ClassDetails = ({ classInstance, studentColumns }) => {
    const { data: rosterData, isLoading } = useQuery({
        queryKey: ['classRoster', classInstance._id],
        queryFn: async () => (await api.get(`/class-instances/${classInstance._id}/roster`)).data
    });

    if (isLoading) {
        return (
            <div style={{ textAlign: 'center', padding: '20px' }}>
                <Spin />
            </div>
        );
    }

    return (
        <div>
            {/* Course Information */}
            {classInstance.course_id && (
                <Descriptions size="small" column={2} style={{ marginBottom: 16 }} bordered>
                    <Descriptions.Item label="Course Name">
                        {classInstance.course_id.name}
                    </Descriptions.Item>
                    {classInstance.course_id.subject && (
                        <Descriptions.Item label="Subject">
                            {classInstance.course_id.subject}
                        </Descriptions.Item>
                    )}
                    <Descriptions.Item label="School" span={2}>
                        <Text strong>
                            {classInstance.school_id?.school_name || 'Unknown School'}
                        </Text>
                    </Descriptions.Item>
                </Descriptions>
            )}

            {/* Teachers */}
            {rosterData?.teachers && rosterData.teachers.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                    <Text strong>
                        <UserOutlined /> Teachers:
                    </Text>
                    <div style={{ marginTop: 8 }}>
                        {rosterData.teachers.map((enrollment) => {
                            const teacher = enrollment.person_id;
                            return (
                                <Tag key={enrollment._id} color="green">
                                    {teacher ? `${teacher.first_name} ${teacher.last_name}` : 'Unknown'}
                                    {enrollment.primary && ' (Primary)'}
                                </Tag>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Students */}
            {rosterData?.students && rosterData.students.length > 0 ? (
                <>
                    <Text strong>
                        <TeamOutlined /> Students ({rosterData.student_count || rosterData.students.length}):
                    </Text>
                    <Table
                        dataSource={rosterData.students}
                        columns={studentColumns}
                        rowKey="_id"
                        size="small"
                        pagination={{ pageSize: 15, simple: true }}
                        style={{ marginTop: 8 }}
                    />
                </>
            ) : (
                <Alert
                    message="No students enrolled"
                    description="This class has no student enrollments yet."
                    type="info"
                    showIcon
                    style={{ marginTop: 8 }}
                />
            )}
        </div>
    );
};

/**
 * Classes by period detail page
 *
 * Displays all classes assigned to a specific period, organized hierarchically:
 * - Grouped by department (subject area)
 * - Then by course name
 * - Expandable sections showing teachers and student rosters
 *
 * Supports session filtering for schools with multiple academic terms.
 *
 * @component
 * @returns {React.ReactElement} Classes by period page
 *
 * @example
 * // Route: /classes/period/:periodId
 * <ClassesByPeriodPage />
 */
const ClassesByPeriodPage = () => {
    useDocumentTitle('Classes by Period');
    const { periodId } = useParams();
    const navigate = useNavigate();
    const [selectedSessionId, setSelectedSessionId] = useState(null);

    // Fetch sessions
    const { data: sessions = [] } = useQuery({
        queryKey: ['sessions'],
        queryFn: async () => (await api.get('/class-instances/sessions')).data
    });

    // Set default to active session on first load
    useEffect(() => {
        if (sessions.length > 0 && selectedSessionId === null) {
            const activeSession = sessions.find(s => s.is_active);
            if (activeSession) {
                setSelectedSessionId(activeSession._id);
            } else {
                // If no active session, default to first one
                setSelectedSessionId(sessions[0]._id);
            }
        }
    }, [sessions, selectedSessionId]);

    // Fetch period details
    const { data: period, isLoading: periodLoading } = useQuery({
        queryKey: ['period', periodId],
        queryFn: async () => (await api.get(`/admin/periods/${periodId}`)).data
    });

    // Fetch classes for this period with enrollments - filtered by session
    const { data: classes = [], isLoading: classesLoading, isError, error } = useQuery({
        queryKey: ['classesByPeriod', periodId, selectedSessionId],
        queryFn: async () => {
            const params = selectedSessionId ? { sessionId: selectedSessionId } : {};
            return (await api.get(`/class-instances/by-period/${periodId}`, { params })).data;
        },
        enabled: !!periodId && selectedSessionId !== null
    });

    // Group classes by department (subject) and then by course - MUST be before any conditional returns
    const classesByDepartment = React.useMemo(() => {
        const grouped = {};
        classes.forEach(classInstance => {
            const department = classInstance.course_id?.subject || 'Other';
            if (!grouped[department]) {
                grouped[department] = {};
            }

            // Extract course name (remove section identifier after colon)
            const fullName = classInstance.name || 'Unnamed Course';
            const courseName = fullName.split(':')[0].trim();

            if (!grouped[department][courseName]) {
                grouped[department][courseName] = {
                    courseName,
                    courseCode: classInstance.course_id?.code?.split('-')[0], // Base code without section
                    sections: []
                };
            }

            grouped[department][courseName].sections.push(classInstance);
        });

        // Sort departments alphabetically, but keep "Other" last
        const sortedDepts = Object.keys(grouped).sort((a, b) => {
            if (a === 'Other') return 1;
            if (b === 'Other') return -1;
            return a.localeCompare(b);
        });

        return sortedDepts.map(dept => ({
            department: dept,
            courses: Object.values(grouped[dept]).sort((a, b) =>
                a.courseName.localeCompare(b.courseName)
            )
        }));
    }, [classes]);

    const studentColumns = [
        {
            title: 'Name',
            key: 'name',
            render: (_, record) => {
                const person = record.person_id;
                return person ? `${person.last_name}, ${person.first_name}` : 'N/A';
            },
            sorter: (a, b) => {
                const aName = a.person_id ? a.person_id.last_name : '';
                const bName = b.person_id ? b.person_id.last_name : '';
                return aName.localeCompare(bName);
            }
        },
        {
            title: 'Grade',
            key: 'grade',
            render: (_, record) => {
                const person = record.person_id;
                const grades = person?.grade_levels || [];
                return grades.length > 0 ? grades.join(', ') : 'N/A';
            }
        },
        {
            title: 'Account Status',
            key: 'account_status',
            render: (_, record) => {
                const person = record.person_id;
                const status = person?.account_status || 'N/A';
                const color = status === 'active' ? 'green' : status === 'pending_setup' ? 'orange' : 'default';
                return <Tag color={color}>{status.toUpperCase().replace('_', ' ')}</Tag>;
            }
        }
    ];

    if (periodLoading || classesLoading) {
        return (
            <div style={{ textAlign: 'center', padding: '50px' }}>
                <Spin size="large" />
                <Paragraph style={{ marginTop: 16 }}>Loading classes...</Paragraph>
            </div>
        );
    }

    if (isError) {
        return <Alert message="Error fetching classes" description={error?.response?.data?.message || error.message} type="error" />;
    }

    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: 16 }}>
                <Button
                    icon={<ArrowLeftOutlined />}
                    onClick={() => navigate('/schedule')}
                >
                    Back to Schedule
                </Button>
                <Breadcrumb>
                    <Breadcrumb.Item><Link to="/schedule">Schedule Management</Link></Breadcrumb.Item>
                    <Breadcrumb.Item>{period?.name || 'Period'}</Breadcrumb.Item>
                </Breadcrumb>
            </div>

            {/* Session Filter */}
            {sessions.length > 1 && (
                <div style={{ marginBottom: 16 }}>
                    <Select
                        value={selectedSessionId}
                        onChange={setSelectedSessionId}
                        style={{ minWidth: 300, maxWidth: 400 }}
                        size="large"
                        placeholder="Select session"
                        optionLabelProp="label"
                    >
                        {sessions.map(session => (
                            <Select.Option
                                key={session._id}
                                value={session._id}
                                label={session.name}
                            >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                                    <Space>
                                        <CalendarOutlined />
                                        <span>{session.name}</span>
                                    </Space>
                                    {session.is_active && <Tag color="green">Active</Tag>}
                                </div>
                            </Select.Option>
                        ))}
                    </Select>
                </div>
            )}

            {period && (
                <Card style={{ marginBottom: 24 }}>
                    <Descriptions column={4}>
                        <Descriptions.Item label="Period Name">
                            <Text strong>{period.name}</Text>
                        </Descriptions.Item>
                        <Descriptions.Item label="Time">
                            {period.start_time} - {period.end_time}
                        </Descriptions.Item>
                        <Descriptions.Item label="Session">
                            {selectedSessionId && sessions.length > 0 && (
                                <Space size={4}>
                                    <CalendarOutlined style={{ color: '#1890ff' }} />
                                    <Text>
                                        {sessions.find(s => s._id === selectedSessionId)?.name || 'Unknown'}
                                    </Text>
                                </Space>
                            )}
                        </Descriptions.Item>
                        <Descriptions.Item label="Sections">
                            {classes.length}
                        </Descriptions.Item>
                    </Descriptions>
                    {period.description && (
                        <Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0 }}>
                            {period.description}
                        </Paragraph>
                    )}
                </Card>
            )}

            {classes.length === 0 ? (
                <Empty
                    description="No classes assigned to this period"
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                />
            ) : (
                <Space direction="vertical" style={{ width: '100%' }} size="large">
                    {classesByDepartment.map(({ department, courses }) => {
                        const totalSections = courses.reduce((sum, course) => sum + course.sections.length, 0);
                        return (
                            <div key={department}>
                                <Title level={3} style={{ marginBottom: 16 }}>
                                    {department}
                                    <Text type="secondary" style={{ fontSize: '14px', fontWeight: 'normal', marginLeft: 8 }}>
                                        ({courses.length} {courses.length === 1 ? 'course' : 'courses'}, {totalSections} {totalSections === 1 ? 'section' : 'sections'})
                                    </Text>
                                </Title>
                                <Collapse
                                    style={{ background: '#fff' }}
                                    items={courses.map((course) => ({
                                        key: course.courseName,
                                        label: (
                                            <Space>
                                                <BookOutlined />
                                                <Text strong>{course.courseName}</Text>
                                                {course.courseCode && (
                                                    <Text type="secondary">({course.courseCode})</Text>
                                                )}
                                                <Tag color="blue">{course.sections.length} {course.sections.length === 1 ? 'section' : 'sections'}</Tag>
                                            </Space>
                                        ),
                                        children: (
                                            <Collapse
                                                ghost
                                                items={course.sections.map((section) => {
                                                    // Extract section identifier (part after colon)
                                                    const sectionName = section.name?.split(':')[1]?.trim() || 'Section';
                                                    return {
                                                        key: section._id,
                                                        label: (
                                                            <Space>
                                                                <Text>Section {sectionName}</Text>
                                                                {section.course_id && (
                                                                    <Text type="secondary">
                                                                        ({section.course_id.code})
                                                                    </Text>
                                                                )}
                                                            </Space>
                                                        ),
                                                        children: <ClassDetails classInstance={section} studentColumns={studentColumns} />
                                                    };
                                                })}
                                            />
                                        )
                                    }))}
                                />
                            </div>
                        );
                    })}
                </Space>
            )}
        </div>
    );
};
 
export default ClassesByPeriodPage;