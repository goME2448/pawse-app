/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file StudentDetailModal.jsx
 * @description Modal displaying student details and compliance status with
 *              quick actions like granting texting exceptions
 * @module portal/components/teacher/StudentDetailModal
 */

import React, { useState, useEffect, useRef } from 'react';
import { Modal, Typography, Button, Space, Select, message, Popconfirm, Spin, Tag, Input, Badge, Collapse } from 'antd';
import {
    UserOutlined,
    MessageOutlined,
    CheckCircleOutlined,
    WarningOutlined,
    CloseCircleOutlined,
    ClockCircleOutlined,
    MobileOutlined,
    ReloadOutlined,
    ExclamationCircleOutlined,
    FileProtectOutlined,
    StopOutlined,
    QrcodeOutlined,
    DownOutlined,
    UpOutlined,
    AppleOutlined,
    AndroidOutlined,
    PrinterOutlined,
    EnvironmentOutlined,
    InfoCircleOutlined,
    UnlockOutlined
} from '@ant-design/icons';
import { QRCodeSVG } from 'qrcode.react';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import api from '../../services/api';
import { formatDistanceToNow } from 'date-fns';
import RequestAccommodationModal from './RequestAccommodationModal';

const { Text, Title } = Typography;

/** Map raw iOS hw.machine identifiers to human-readable names for portal display. */
const IOS_MODEL_MAP = {
    'iPhone18,1': 'iPhone 17 Pro', 'iPhone18,2': 'iPhone 17 Pro Max',
    'iPhone18,3': 'iPhone 17', 'iPhone18,4': 'iPhone Air',
    'iPhone17,1': 'iPhone 16 Pro', 'iPhone17,2': 'iPhone 16 Pro Max',
    'iPhone17,3': 'iPhone 16', 'iPhone17,4': 'iPhone 16 Plus', 'iPhone17,5': 'iPhone 16e',
    'iPhone16,1': 'iPhone 15 Pro', 'iPhone16,2': 'iPhone 15 Pro Max',
    'iPhone15,4': 'iPhone 15', 'iPhone15,5': 'iPhone 15 Plus',
    'iPhone15,2': 'iPhone 14 Pro', 'iPhone15,3': 'iPhone 14 Pro Max',
    'iPhone14,7': 'iPhone 14', 'iPhone14,8': 'iPhone 14 Plus',
};

/**
 * Resolves a device_model string to a friendly display name.
 * Handles raw identifiers (e.g. "iPhone18,1"), fallback strings from older
 * app versions (e.g. "Apple iPhone (iPhone18,1)"), and already-resolved names.
 */
function formatDeviceModel(model, platform) {
    if (!model) return platform === 'ios' ? 'iPhone' : 'Android';
    // Check if the raw model string is itself an identifier
    if (IOS_MODEL_MAP[model]) return IOS_MODEL_MAP[model];
    // Check for fallback format: "Apple iPhone (iPhone18,1)"
    const match = model.match(/\((\w+[\d,]+)\)/);
    if (match && IOS_MODEL_MAP[match[1]]) return IOS_MODEL_MAP[match[1]];
    return model;
}

/**
 * Modal showing student compliance details with quick actions
 *
 * Displays:
 * - Student avatar with status color
 * - Current compliance status (Compliant, Warning, Non-Compliant, Unknown)
 * - Active exception info if present
 * - Quick action to grant texting exception with duration selection
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.visible - Whether modal is visible
 * @param {Function} props.onCancel - Close handler
 * @param {Object} props.student - Student object with compliance info
 * @param {Function} props.onGrantTextingException - Handler for granting texting access
 * @param {boolean} props.loading - Whether action is in progress
 * @param {string} [props.periodEndTime] - Current period end time in HH:mm format for dynamic duration options
 * @param {Function} [props.onRefresh] - Callback to refresh parent data after actions (reset onboarding, exemption, etc.)
 * @returns {React.ReactElement|null} Student detail modal or null if no student
 */
const StudentDetailModal = ({
    visible,
    onCancel,
    student,
    onGrantTextingException,
    onCancelException,
    loading = false,
    cancellingException = false,
    periodEndTime,
    onRefresh,
    teacherPermissions = null,
    classInstanceId,
    periodId,
    onSubmitComplianceNote,
    submittingNote = false,
}) => {
    const [duration, setDuration] = useState(15);
    const [noteText, setNoteText] = useState('');
    const [flagModalVisible, setFlagModalVisible] = useState(false);
    const [onboardingData, setOnboardingData] = useState(null);
    const [loadingOnboarding, setLoadingOnboarding] = useState(false);
    const [resettingOnboarding, setResettingOnboarding] = useState(false);
    const [accommodations, setAccommodations] = useState([]);
    const [loadingAccommodations, setLoadingAccommodations] = useState(false);
    const [requestModalVisible, setRequestModalVisible] = useState(false);
    const [submittingRequest, setSubmittingRequest] = useState(false);
    const [qrModalVisible, setQrModalVisible] = useState(false);
    const [togglingExemption, setTogglingExemption] = useState(false);
    const [violationsExpanded, setViolationsExpanded] = useState(false);
    const [generatingPdf, setGeneratingPdf] = useState(false);
    const [activeNotes, setActiveNotes] = useState([]);
    const [loadingNotes, setLoadingNotes] = useState(false);
    const printableCardRef = useRef(null);

    // Get student ID - handle both _id and id formats
    const studentId = student?._id || student?.id;

    // Calculate minutes remaining until end of period
    const getMinutesRemaining = () => {
        if (!periodEndTime) return null;
        const now = new Date();
        const [endHours, endMinutes] = periodEndTime.split(':').map(Number);
        const endTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), endHours, endMinutes);
        return Math.floor((endTime - now) / (1000 * 60));
    };

    const minutesRemaining = getMinutesRemaining();

    // Fetch onboarding code and accommodations when modal opens with a student
    useEffect(() => {
        if (visible && studentId) {
            fetchOnboardingCode();
            fetchAccommodations();
            fetchActiveNotes();
            setViolationsExpanded(false);
            setNoteText('');
        } else {
            setOnboardingData(null);
            setAccommodations([]);
            setActiveNotes([]);
            setViolationsExpanded(false);
            setNoteText('');
        }
    }, [visible, studentId]);

    // Reset duration selection if 15 minutes is no longer available
    useEffect(() => {
        if (minutesRemaining !== null && minutesRemaining < 15 && duration === 15) {
            setDuration('rest_of_period');
        }
    }, [minutesRemaining, duration]);

    const fetchOnboardingCode = async () => {
        if (!studentId) return;
        setLoadingOnboarding(true);
        try {
            const response = await api.get(`/teacher/students/${studentId}/onboarding-code`);
            setOnboardingData(response.data);
        } catch (error) {
            console.error('Failed to fetch onboarding code:', error);
            // Don't show error message - student might not have a code yet
        } finally {
            setLoadingOnboarding(false);
        }
    };

    const handleResetOnboarding = async () => {
        if (!studentId) return;
        setResettingOnboarding(true);
        try {
            await api.post(`/teacher/students/${studentId}/reset-onboarding`);
            await fetchOnboardingCode();
            message.success('Onboarding reset successfully. New code generated.');
            onRefresh?.();
        } catch (error) {
            console.error('Failed to reset onboarding:', error);
            message.error('Failed to reset onboarding. Please try again.');
        } finally {
            setResettingOnboarding(false);
        }
    };

    const handlePrintSingleCode = async () => {
        if (!printableCardRef.current) return;
        setGeneratingPdf(true);
        try {
            const canvas = await html2canvas(printableCardRef.current, {
                scale: 4,
                useCORS: true,
                logging: false,
                backgroundColor: '#ffffff',
            });
            const imgData = canvas.toDataURL('image/jpeg', 0.98);
            const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
            // Center the card on the page
            const pdfWidth = 215.9;
            const pdfHeight = 279.4;
            const cardAspect = canvas.height / canvas.width;
            const cardWidth = 90; // mm
            const cardHeight = cardWidth * cardAspect;
            const x = (pdfWidth - cardWidth) / 2;
            const y = (pdfHeight - cardHeight) / 2;
            pdf.addImage(imgData, 'JPEG', x, y, cardWidth, cardHeight);
            const name = `${student?.lastName}_${student?.firstName}`.replace(/[^a-z0-9]/gi, '_').toLowerCase();
            pdf.save(`${name}_onboarding.pdf`);
        } catch (error) {
            console.error('Failed to generate PDF:', error);
            message.error('Failed to generate PDF');
        } finally {
            setGeneratingPdf(false);
        }
    };

    const fetchActiveNotes = async () => {
        if (!studentId) return;
        setLoadingNotes(true);
        try {
            const response = await api.get(`/teacher/students/${studentId}/compliance-notes`);
            setActiveNotes(response.data || []);
        } catch (error) {
            console.error('Failed to fetch compliance notes:', error);
        } finally {
            setLoadingNotes(false);
        }
    };

    const fetchAccommodations = async () => {
        if (!studentId) return;
        setLoadingAccommodations(true);
        try {
            const response = await api.get(`/accommodations/student/${studentId}`);
            setAccommodations(response.data.data || []);
        } catch (error) {
            console.error('Failed to fetch accommodations:', error);
            // Don't show error - student might not have any accommodations
        } finally {
            setLoadingAccommodations(false);
        }
    };


    const handleSubmitAccommodation = async (accommodationData) => {
        setSubmittingRequest(true);
        try {
            await api.post('/accommodations/request', accommodationData);
            message.success('Accommodation request submitted successfully');
            setRequestModalVisible(false);
            fetchAccommodations(); // Refresh accommodations list
            onRefresh?.(); // Refresh parent data
        } catch (error) {
            console.error('Failed to submit accommodation request:', error);
            message.error(error.response?.data?.message || 'Failed to submit request');
        } finally {
            setSubmittingRequest(false);
        }
    };

    const handleToggleDeviceExemption = async (exempt) => {
        if (!studentId) return;
        setTogglingExemption(true);
        try {
            await api.post(`/teacher/students/${studentId}/device-exemption`, {
                exempt,
                reason: 'No smartphone'
            });
            message.success(exempt ? 'Student marked as exempt from Pawse' : 'Student exemption removed');
            onRefresh?.(); // Refresh parent data
            onCancel(); // Close modal
        } catch (error) {
            console.error('Failed to toggle device exemption:', error);
            message.error('Failed to update device exemption. Please try again.');
        } finally {
            setTogglingExemption(false);
        }
    };

    if (!student) return null;

    const fullName = `${student.firstName} ${student.lastName}`;

    // Map compliance status to display properties
    const getStatusConfig = (status) => {
        const configs = {
            'Active': {
                color: '#52c41a',
                bgColor: '#f6ffed',
                borderColor: '#b7eb8f',
                icon: <CheckCircleOutlined />,
                label: 'Active'
            },
            'Off-Campus': {
                color: '#1890ff',
                bgColor: '#e6f7ff',
                borderColor: '#91d5ff',
                icon: <EnvironmentOutlined />,
                label: 'Off-Campus'
            },
            'Pending': {
                color: '#13c2c2',
                bgColor: '#e6fffb',
                borderColor: '#87e8de',
                icon: <ClockCircleOutlined />,
                label: 'Pending'
            },
            'Warning': {
                color: '#faad14',
                bgColor: '#fffbe6',
                borderColor: '#ffe58f',
                icon: <WarningOutlined />,
                label: 'Warning'
            },
            'Non-Compliant': {
                color: '#ff4d4f',
                bgColor: '#fff2f0',
                borderColor: '#ffccc7',
                icon: <CloseCircleOutlined />,
                label: 'Non-Compliant'
            },
            'Unresponsive': {
                color: '#fa8c16',
                bgColor: '#fff7e6',
                borderColor: '#ffd591',
                icon: <ExclamationCircleOutlined />,
                label: 'Unresponsive'
            },
            'Exempt': {
                color: '#8c8c8c',
                bgColor: '#f5f5f5',
                borderColor: '#d9d9d9',
                icon: <StopOutlined />,
                label: 'Exempt (No Device)'
            },
            'Unknown': {
                color: '#8c8c8c',
                bgColor: '#fafafa',
                borderColor: '#d9d9d9',
                icon: <ClockCircleOutlined />,
                label: 'Unknown'
            },
            // Fallback for transition period
            'Compliant': {
                color: '#52c41a',
                bgColor: '#f6ffed',
                borderColor: '#b7eb8f',
                icon: <CheckCircleOutlined />,
                label: 'Active'
            },
            'Unverified': {
                color: '#fa8c16',
                bgColor: '#fff7e6',
                borderColor: '#ffd591',
                icon: <ExclamationCircleOutlined />,
                label: 'Unresponsive'
            },
        };
        return configs[status] || configs['Unknown'];
    };

    const statusConfig = getStatusConfig(student.complianceStatus);

    const handleGrantTexting = () => {
        onGrantTextingException?.(student, duration);
    };

    const durationOptions = (() => {
        if (minutesRemaining !== null && minutesRemaining < 15) {
            return [{ label: 'Until end of period', value: 'rest_of_period' }];
        }
        return [
            { label: '15 minutes', value: 15 },
            { label: 'Until end of period', value: 'rest_of_period' },
        ];
    })();

    return (
        <Modal
            title={null}
            open={visible}
            onCancel={onCancel}
            footer={null}
            width={420}
            centered
        >
            {/* Student Header */}
            <div style={{ textAlign: 'center', marginBottom: 24 }}>
                <div
                    style={{
                        width: 64,
                        height: 64,
                        borderRadius: '50%',
                        backgroundColor: statusConfig.bgColor,
                        border: `2px solid ${statusConfig.borderColor}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        margin: '0 auto 12px',
                    }}
                >
                    <UserOutlined style={{ fontSize: 28, color: statusConfig.color }} />
                </div>
                <Title level={4} style={{ margin: 0 }}>{fullName}</Title>
                {student.gradeLevel && (
                    <Text type="secondary">Grade {student.gradeLevel}</Text>
                )}
            </div>

            {/* Compliance Status */}
            <div
                style={{
                    backgroundColor: statusConfig.bgColor,
                    border: `1px solid ${statusConfig.borderColor}`,
                    borderRadius: 8,
                    padding: '12px 16px',
                    marginBottom: 20,
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ color: statusConfig.color, fontSize: 18 }}>
                            {statusConfig.icon}
                        </span>
                        <div>
                            <Text strong style={{ color: statusConfig.color }}>
                                {statusConfig.label}
                            </Text>
                            {student.complianceReason && (
                                <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 2 }}>
                                    {student.complianceReason}
                                </div>
                            )}
                        </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {onSubmitComplianceNote && (
                        <Badge count={activeNotes.length} size="small" offset={[4, -2]}>
                            <Button
                                size="small"
                                danger
                                type="primary"
                                onClick={() => setFlagModalVisible(true)}
                                style={{ fontSize: 12 }}
                                icon={<WarningOutlined />}
                            >
                                
                            </Button>
                        </Badge>
                    )}
                    {/* Remove exemption button - only show for exempt students */}
                    {student.deviceExempt && (
                        <Popconfirm
                            title="Remove Exemption?"
                            description="This student will need to enroll a device to be compliant."
                            icon={<ExclamationCircleOutlined style={{ color: '#f59e0b' }} />}
                            onConfirm={() => handleToggleDeviceExemption(false)}
                            okText="Remove"
                            cancelText="Cancel"
                        >
                            <Button
                                type="link"
                                size="small"
                                loading={togglingExemption}
                                style={{ color: '#8c8c8c', padding: 0 }}
                            >
                                Remove
                            </Button>
                        </Popconfirm>
                    )}
                    </div>
                </div>

                {/* Inline violation details — folded into the status card */}
                {!student.deviceExempt && (student.recentViolations?.length > 0 || student.screenTimeViolationsToday > 0) && (
                    <div style={{ marginTop: 10, borderTop: `1px solid ${statusConfig.borderColor}`, paddingTop: 10 }}>
                        {/* Latest violation with timestamp (always visible) */}
                        {student.recentViolations?.length > 0 && (() => {
                            const typeMap = {
                                'tampering_detected': 'Tampering detected',
                                'screen_time_disabled': 'Screen Time revoked',
                                'screen_time_bypassed': 'Screen Time bypassed',
                                'permissions_disabled_detected': 'Permissions disabled',
                                'compliance_restored': 'Permissions restored',
                            };
                            const latest = student.recentViolations[0];
                            const latestLabel = typeMap[latest.eventType] || 'Violation';
                            const latestTime = latest.timestamp
                                ? new Date(latest.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })
                                : null;

                            return (
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                                    <span style={{ color: statusConfig.color }}>{latestLabel}</span>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        {latestTime && <span style={{ color: '#8c8c8c', fontSize: 12 }}>{latestTime}</span>}
                                        {student.screenTimeViolationsToday > 1 && (
                                            <Tag color="red" style={{ margin: 0, fontSize: 11 }}>
                                                {student.screenTimeViolationsToday} today
                                            </Tag>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}

                        {/* Expandable list for older violations (only if more than 1) */}
                        {student.recentViolations?.length > 1 && (
                            <>
                                <div
                                    onClick={() => setViolationsExpanded(!violationsExpanded)}
                                    style={{ cursor: 'pointer', marginTop: 6, display: 'flex', alignItems: 'center', gap: 4 }}
                                >
                                    <Text style={{ fontSize: 12, color: '#8c8c8c' }}>
                                        {violationsExpanded ? 'Hide' : `${student.recentViolations.length - 1} more`}
                                    </Text>
                                    {violationsExpanded
                                        ? <UpOutlined style={{ color: '#8c8c8c', fontSize: 10 }} />
                                        : <DownOutlined style={{ color: '#8c8c8c', fontSize: 10 }} />
                                    }
                                </div>
                                {violationsExpanded && (
                                    <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                                        {student.recentViolations.slice(1).map((violation, index) => {
                                            const typeMap = {
                                                'tampering_detected': 'Tampering detected',
                                                'screen_time_disabled': 'Screen Time disabled',
                                                'permissions_disabled_detected': 'Permissions disabled',
                                            };
                                            const label = typeMap[violation.eventType] || 'Violation';
                                            const time = violation.timestamp
                                                ? new Date(violation.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })
                                                : null;
                                            return (
                                                <div
                                                    key={index}
                                                    style={{
                                                        display: 'flex',
                                                        justifyContent: 'space-between',
                                                        alignItems: 'center',
                                                        fontSize: 12,
                                                        padding: '4px 8px',
                                                        backgroundColor: `${statusConfig.borderColor}44`,
                                                        borderRadius: 4,
                                                    }}
                                                >
                                                    <span style={{ color: violation.eventType === 'compliance_restored' ? '#52c41a' : '#8c8c8c' }}>{label}</span>
                                                    {time && <span style={{ color: '#8c8c8c' }}>{time}</span>}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                )}
            </div>

            {/* Device Enrollment Section - Only show if not exempt */}
            {!student.deviceExempt && (
                <div
                    style={{
                        backgroundColor: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: 8,
                        padding: '12px 16px',
                        marginBottom: 16,
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                        <MobileOutlined style={{ color: '#64748b', fontSize: 18 }} />
                        <Text strong style={{ color: '#334155' }}>Device Enrollment</Text>
                    </div>

                    {loadingOnboarding ? (
                        <div style={{ textAlign: 'center', padding: '8px 0' }}>
                            <Spin size="small" />
                        </div>
                    ) : (
                        <div>
                            {/* Enrollment Status */}
                            <div style={{ marginBottom: 12 }}>
                                <Text type="secondary" style={{ fontSize: 12 }}>Status: </Text>
                                {onboardingData?.enrollment_status === 'enrolled' ? (
                                    <Space size={8}>
                                        <Text style={{ color: '#16a34a', fontWeight: 500 }}>
                                            <CheckCircleOutlined /> Enrolled
                                        </Text>
                                        {onboardingData.device_platform && (
                                            <Tag
                                                icon={onboardingData.device_platform === 'ios' ? <AppleOutlined /> : <AndroidOutlined />}
                                                style={{ fontSize: '11px', margin: 0 }}
                                            >
                                                {formatDeviceModel(onboardingData.device_model, onboardingData.device_platform)}
                                            </Tag>
                                        )}
                                        {onboardingData.has_cellular_plan === false && (
                                            <Tag
                                                color="orange"
                                                icon={<WarningOutlined />}
                                                style={{ fontSize: '11px', margin: 0 }}
                                            >
                                                No phone plan
                                            </Tag>
                                        )}
                                    </Space>
                                ) : onboardingData?.enrollment_status === 'in_progress' ? (
                                    <Space size={8}>
                                        <Text style={{ color: '#3b82f6', fontWeight: 500 }}>
                                            <ClockCircleOutlined /> Setup in Progress
                                        </Text>
                                        {onboardingData.device_platform && (
                                            <Tag
                                                icon={onboardingData.device_platform === 'ios' ? <AppleOutlined /> : <AndroidOutlined />}
                                                style={{ fontSize: '11px', margin: 0 }}
                                            >
                                                {formatDeviceModel(onboardingData.device_model, onboardingData.device_platform)}
                                            </Tag>
                                        )}
                                    </Space>
                                ) : (
                                    <Text style={{ color: '#f59e0b', fontWeight: 500 }}>
                                        <ClockCircleOutlined /> Pending Setup
                                    </Text>
                                )}
                            </div>

                            {/* QR + actions: only show full QR section when student hasn't enrolled yet */}
                            {onboardingData?.enrollment_status === 'pending' ? (
                                <>
                                    {onboardingData?.onboarding_code && (
                                        <Button
                                            type="primary"
                                            icon={<QrcodeOutlined />}
                                            onClick={() => setQrModalVisible(true)}
                                            style={{ marginBottom: 12 }}
                                            block
                                        >
                                            View QR Code
                                        </Button>
                                    )}
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, width: '100%' }}>
                                        <div style={{ flex: '1 1 140px' }}>
                                            <Popconfirm
                                                title="Regenerate Code?"
                                                description="This will generate a new onboarding code."
                                                icon={<ExclamationCircleOutlined style={{ color: '#f59e0b' }} />}
                                                onConfirm={handleResetOnboarding}
                                                okText="Regenerate"
                                                cancelText="Cancel"
                                            >
                                                <Button
                                                    size="small"
                                                    icon={<ReloadOutlined />}
                                                    loading={resettingOnboarding}
                                                    style={{ color: '#64748b', width: '100%' }}
                                                >
                                                    Regenerate Code
                                                </Button>
                                            </Popconfirm>
                                        </div>
                                        <div style={{ flex: '1 1 140px' }}>
                                            <Popconfirm
                                                title="Mark Student as Exempt?"
                                                description="If this student doesn't own a smartphone, they can be exempt from Pawse. You can change this at any time."
                                                icon={<StopOutlined style={{ color: '#d97706' }} />}
                                                onConfirm={() => handleToggleDeviceExemption(true)}
                                                okText="Mark as Exempt"
                                                cancelText="Cancel"
                                            >
                                                <Button
                                                    size="small"
                                                    icon={<StopOutlined />}
                                                    loading={togglingExemption}
                                                    style={{
                                                        backgroundColor: '#fffbeb',
                                                        borderColor: '#fcd34d',
                                                        color: '#b45309',
                                                        width: '100%',
                                                    }}
                                                >
                                                    No smartphone?
                                                </Button>
                                            </Popconfirm>
                                        </div>
                                    </div>
                                </>
                            ) : (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 4 }}>
                                    <Popconfirm
                                        title="Re-enroll Device?"
                                        description="This will deactivate the current device and generate a new onboarding code."
                                        icon={<ExclamationCircleOutlined style={{ color: '#f59e0b' }} />}
                                        onConfirm={handleResetOnboarding}
                                        okText="Re-enroll"
                                        cancelText="Cancel"
                                        okButtonProps={{ danger: true }}
                                    >
                                        <Button
                                            type="link"
                                            size="small"
                                            icon={<ReloadOutlined />}
                                            loading={resettingOnboarding}
                                            style={{ color: '#64748b', padding: 0 }}
                                        >
                                            Re-enroll Device
                                        </Button>
                                    </Popconfirm>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Only show Accommodations and Texting if student is NOT exempt */}
            {!student.deviceExempt && (
                <>
                    {/* Active Accommodations Section */}
                    <div
                        style={{
                            backgroundColor: '#f9f0ff',
                            border: '1px solid #d3adf7',
                            borderRadius: 8,
                            padding: '12px 16px',
                            marginBottom: 16,
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: accommodations.length > 0 ? 12 : 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <FileProtectOutlined style={{ color: '#722ed1', fontSize: 18 }} />
                                <Text strong style={{ color: '#531dab' }}>Accommodations</Text>
                            </div>
                            <Button
                                type="link"
                                size="small"
                                onClick={() => setRequestModalVisible(true)}
                                style={{ color: '#722ed1', padding: 0 }}
                            >
                                + Request
                            </Button>
                        </div>

                        {loadingAccommodations ? (
                            <div style={{ textAlign: 'center', padding: '8px 0' }}>
                                <Spin size="small" />
                            </div>
                        ) : accommodations.length > 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {accommodations.map((acc) => {
                                    const typeLabel = acc.accommodation_type === 'iep_504' ? 'IEP/504' :
                                        acc.accommodation_type === 'assistive_tech' ? 'Assistive Tech' :
                                        acc.accommodation_type === 'medical' ? 'Medical' :
                                        acc.accommodation_type === 'full_exemption' ? 'Full Access' : 'Other';
                                    const isPending = acc.status === 'pending';
                                    const requestedBy = acc.requested_by
                                        ? `${acc.requested_by.first_name} ${acc.requested_by.last_name}`
                                        : 'Unknown';

                                    return (
                                        <div
                                            key={acc._id}
                                            style={{
                                                padding: '8px 10px',
                                                borderRadius: 6,
                                                backgroundColor: isPending ? '#fffbe6' : '#f6ffed',
                                                border: `1px solid ${isPending ? '#ffe58f' : '#b7eb8f'}`,
                                            }}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                    <Tag
                                                        color={isPending ? 'orange' : 'green'}
                                                        style={{ margin: 0, fontSize: 11 }}
                                                    >
                                                        {isPending ? 'Pending' : 'Active'}
                                                    </Tag>
                                                    <Text strong style={{ fontSize: 13 }}>{typeLabel}</Text>
                                                </div>
                                            </div>
                                            <div style={{ fontSize: 12, color: '#666' }}>
                                                {isPending ? (
                                                    <span>Requested by {requestedBy} - awaiting admin approval</span>
                                                ) : (
                                                    <span>
                                                        {acc.expiry_date && (
                                                            <>Expires: {new Date(acc.expiry_date).toLocaleDateString()}</>
                                                        )}
                                                    </span>
                                                )}
                                            </div>
                                            {acc.request_reason && (
                                                <div style={{
                                                    marginTop: 6,
                                                    padding: '6px 8px',
                                                    backgroundColor: 'rgba(0,0,0,0.03)',
                                                    borderRadius: 4,
                                                    fontSize: 12,
                                                    color: '#595959'
                                                }}>
                                                    <Text type="secondary" style={{ fontSize: 11 }}>Reason: </Text>
                                                    {acc.request_reason}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                No accommodations requested
                            </Text>
                        )}
                    </div>

                    {/* Active Exception / Allow Texting - only during active period */}
                    {!periodEndTime ? null : student.activeException ? (
                        <div
                            style={{
                                backgroundColor: '#e0f2fe',
                                border: '1px solid #7dd3fc',
                                borderRadius: 8,
                                padding: 16,
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                                <UnlockOutlined style={{ color: '#0369a1', fontSize: 18 }} />
                                <div>
                                    <Text strong style={{ color: '#0c4a6e' }}>Exception Active</Text>
                                    <div style={{ fontSize: 12, color: '#0369a1' }}>
                                        {student.activeException.reason || 'Temporary access granted'}
                                    </div>
                                </div>
                            </div>
                            <div style={{ fontSize: 12, color: '#64748b', marginBottom: 12 }}>
                                <ClockCircleOutlined style={{ marginRight: 4 }} />
                                Expires {new Date(student.activeException.expiryTime).toLocaleTimeString([], {
                                    hour: 'numeric', minute: '2-digit', hour12: true
                                })}
                            </div>
                            <Popconfirm
                                title="Cancel Exception?"
                                description="This will immediately restore restrictions for this student."
                                icon={<ExclamationCircleOutlined style={{ color: '#f59e0b' }} />}
                                onConfirm={() => onCancelException?.(student.activeException.id)}
                                okText="Cancel Exception"
                                cancelText="Keep"
                                okButtonProps={{ danger: true }}
                            >
                                <Button
                                    danger
                                    icon={<CloseCircleOutlined />}
                                    loading={cancellingException}
                                    block
                                >
                                    Cancel Exception
                                </Button>
                            </Popconfirm>
                        </div>
                    ) : (teacherPermissions?.teacher_allow_full_access_exceptions !== false ||
                         teacherPermissions?.teacher_exception_allowed_apps?.includes('Messages')) ? (
                        /* Allow Texting - only show when no active exception and Messages is allowed */
                        <div
                            style={{
                                backgroundColor: '#fefce8',
                                border: '1px solid #fef08a',
                                borderRadius: 8,
                                padding: 16,
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                                <MessageOutlined style={{ color: '#ca8a04', fontSize: 18 }} />
                                <div>
                                    <Text strong style={{ color: '#854d0e' }}>Allow Texting</Text>
                                    <div style={{ fontSize: 12, color: '#a16207' }}>
                                        Grant temporary access to Messages app
                                    </div>
                                </div>
                            </div>
                            <Space style={{ width: '100%' }} direction="vertical" size={8}>
                                <Select
                                    value={duration}
                                    onChange={setDuration}
                                    style={{ width: '100%' }}
                                    options={durationOptions}
                                    size="middle"
                                    suffixIcon={<ClockCircleOutlined />}
                                />
                                <Button
                                    type="primary"
                                    icon={<MessageOutlined />}
                                    onClick={handleGrantTexting}
                                    loading={loading}
                                    block
                                    style={{
                                        backgroundColor: '#eab308',
                                        borderColor: '#eab308',
                                    }}
                                >
                                    Grant Texting Access
                                </Button>
                            </Space>
                        </div>
                    ) : null}


                </>
            )}

            {/* Flag Compliance Issue Modal */}
            <Modal
                title="Flag Compliance Issue"
                open={flagModalVisible}
                onCancel={() => { setFlagModalVisible(false); setNoteText(''); }}
                onOk={async () => {
                    if (!noteText.trim()) return;
                    onSubmitComplianceNote(studentId, noteText.trim(), classInstanceId, periodId);
                    setNoteText('');
                    setFlagModalVisible(false);
                    setTimeout(() => fetchActiveNotes(), 500);
                }}
                okText="Submit"
                okButtonProps={{ danger: true, disabled: !noteText.trim(), loading: submittingNote }}
            >
                <Input.TextArea
                    placeholder="Flag any issues not shown here — your admin will be notified."
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    maxLength={500}
                    rows={5}
                    showCount
                    autoFocus
                    style={{ marginBottom: 8 }}
                />
                {activeNotes.length > 0 && (
                    <Collapse
                        size="small"
                        style={{ marginTop: 16 }}
                        items={[{
                            key: 'active-notes',
                            label: `${activeNotes.length} active ${activeNotes.length === 1 ? 'note' : 'notes'} pending admin review`,
                            children: (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                    {activeNotes.map(n => (
                                        <div
                                            key={n._id}
                                            style={{
                                                background: '#fafafa',
                                                borderRadius: 6,
                                                padding: '8px 12px',
                                            }}
                                        >
                                            <Text style={{ fontSize: 13 }}>{n.note}</Text>
                                            <div style={{ marginTop: 4 }}>
                                                <Text type="secondary" style={{ fontSize: 11 }}>
                                                    {formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })}
                                                    {n.className && ` · ${n.className}`}
                                                    {n.periodName && ` (${n.periodName})`}
                                                </Text>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ),
                        }]}
                    />
                )}
            </Modal>

            {/* Request Accommodation Modal */}
            <RequestAccommodationModal
                open={requestModalVisible}
                onCancel={() => setRequestModalVisible(false)}
                onSubmit={handleSubmitAccommodation}
                student={student}
                loading={submittingRequest}
            />

            {/* QR Code Modal */}
            <Modal
                title={null}
                open={qrModalVisible}
                onCancel={() => setQrModalVisible(false)}
                footer={null}
                width={320}
                centered
            >
                <div style={{ textAlign: 'center', padding: '16px 0' }}>
                    <Title level={5} style={{ marginBottom: 4 }}>
                        {student?.firstName} {student?.lastName}
                    </Title>
                    <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
                        Scan to set up device
                    </Text>

                    {onboardingData?.onboarding_code ? (
                        <>
                            <div style={{
                                backgroundColor: 'white',
                                padding: 16,
                                borderRadius: 8,
                                display: 'inline-block',
                                border: '1px solid #e8e8e8'
                            }}>
{onboardingData?.qr_code_url ? (
                                    <QRCodeSVG
                                        value={onboardingData.qr_code_url}
                                        size={220}
                                        level="H"
                                        includeMargin={false}
                                    />
                                ) : (
                                    <Text type="secondary">QR code unavailable</Text>
                                )}
                            </div>

                            <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                <Button
                                    icon={<PrinterOutlined />}
                                    loading={generatingPdf}
                                    onClick={handlePrintSingleCode}
                                    block
                                    type="primary"
                                >
                                    Download PDF
                                </Button>
                                <Popconfirm
                                    title="Reset Onboarding?"
                                    description="This will generate a new QR code and deactivate any enrolled device."
                                    icon={<ExclamationCircleOutlined style={{ color: '#f59e0b' }} />}
                                    onConfirm={handleResetOnboarding}
                                    okText="Reset"
                                    cancelText="Cancel"
                                    okButtonProps={{ danger: true }}
                                >
                                    <Button
                                        icon={<ReloadOutlined />}
                                        loading={resettingOnboarding}
                                        danger
                                        block
                                    >
                                        Reset Setup
                                    </Button>
                                </Popconfirm>
                            </div>
                        </>
                    ) : (
                        <div style={{ padding: 32 }}>
                            <Text type="secondary">No onboarding code available</Text>
                        </div>
                    )}
                </div>

                {/* Hidden printable card for PDF generation */}
                {onboardingData?.qr_code_url && (
                    <div style={{ position: 'absolute', left: '-9999px', top: 0 }}>
                        <div
                            ref={printableCardRef}
                            style={{
                                width: 340,
                                padding: 32,
                                backgroundColor: 'white',
                                textAlign: 'center',
                                fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
                            }}
                        >
                            <div style={{ fontSize: 11, color: '#8c8c8c', marginBottom: 16, textTransform: 'uppercase', letterSpacing: 1 }}>
                                Pawse - Device Setup
                            </div>
                            <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 4 }}>
                                {student?.lastName}, {student?.firstName}
                            </div>
                            {student?.gradeLevel && (
                                <div style={{ fontSize: 13, color: '#8c8c8c', marginBottom: 20 }}>
                                    Grade {student.gradeLevel}
                                </div>
                            )}
                            <div style={{ display: 'inline-block', padding: 12, border: '1px solid #e8e8e8', borderRadius: 8 }}>
                                <QRCodeSVG
                                    value={onboardingData.qr_code_url}
                                    size={200}
                                    level="H"
                                    includeMargin={false}
                                />
                            </div>
                            <div style={{ marginTop: 16, fontSize: 12, color: '#8c8c8c' }}>
                                Scan this code in the Pawse app to set up your device
                            </div>
                        </div>
                    </div>
                )}
            </Modal>
        </Modal>
    );
};

export default StudentDetailModal;
