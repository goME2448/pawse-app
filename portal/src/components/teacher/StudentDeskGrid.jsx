/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file StudentDeskGrid.jsx
 * @description Visual grid display of student compliance status styled as classroom desks
 * @module portal/components/teacher/StudentDeskGrid
 */

import React from 'react';

/**
 * CSS styles for responsive desk grid
 * @type {string}
 */
const gridStyles = `
    .student-desk-grid {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 8px;
        max-width: 600px;
    }

    @media (max-width: 768px) {
        .student-desk-grid {
            grid-template-columns: repeat(5, 1fr);
            gap: 6px;
        }
    }

    @media (max-width: 480px) {
        .student-desk-grid {
            grid-template-columns: repeat(4, 1fr);
            gap: 5px;
        }
    }
`;

/**
 * Classroom desk grid showing student compliance status
 *
 * Displays students in a responsive grid (6 cols desktop, 5 cols tablet, 4 cols mobile)
 * with color-coded desks based on compliance status:
 * - Green (#52c41a): Active (on-campus, restrictions applied)
 * - Blue (#1890ff): Off-Campus (outside school geofence)
 * - Cyan (#13c2c2): Pending (awaiting device response)
 * - Yellow (#faad14): Warning (minor issue)
 * - Red (#ff4d4f): Non-Compliant (confirmed violation)
 * - Orange (#fa8c16): Unresponsive (device not responding)
 * - Gray (#d9d9d9): Unknown (no data yet)
 * - Light Gray (#e8e8e8) with strikethrough: Exempt (no smartphone)
 *
 * Student names are displayed in stacked format:
 *   First Name (top, truncated if > 6 chars)
 *   Last Initial (bottom)
 * Example:
 *   John
 *    D.
 *
 * @component
 * @param {Object} props
 * @param {Array} props.students - Array of student objects with compliance info
 * @param {Function} props.onStudentClick - Click handler for individual student
 * @param {Set} props.studentsWithAccommodations - Set of student IDs with active accommodations
 * @returns {React.ReactElement|null} Student desk grid or null if no students
 */
const StudentDeskGrid = ({ students, onStudentClick, studentsWithAccommodations }) => {
    if (!students || students.length === 0) {
        return null;
    }

    // Helper to get display parts (first name, last initial)
    const getDisplayParts = (firstName, lastName) => {
        const first = firstName || '';
        const lastInitial = lastName?.charAt(0)?.toUpperCase() || '';
        return { firstName: first, lastInitial };
    };

    // Map compliance status to color
    const getStatusColor = (status) => {
        const colorMap = {
            'Active': '#52c41a',          // Green (was Compliant)
            'Off-Campus': '#1890ff',      // Blue
            'Pending': '#13c2c2',         // Cyan
            'Warning': '#faad14',         // Yellow
            'Non-Compliant': '#ff4d4f',   // Red
            'Unresponsive': '#fa8c16',    // Orange (was Unverified)
            'Exempt': '#e8e8e8',          // Light gray (no smartphone)
            'Unknown': '#d9d9d9',         // Gray
            // Fallback for transition period
            'Compliant': '#52c41a',
            'Unverified': '#fa8c16',
        };
        return colorMap[status] || colorMap['Unknown'];
    };

    // Check if student is device exempt
    const isExempt = (student) => {
        return student.deviceExempt || student.complianceStatus === 'Exempt';
    };

    // Render individual desk square with stacked name layout
    const renderDesk = (student) => {
        const { firstName, lastInitial } = getDisplayParts(student.firstName, student.lastName);
        const bgColor = getStatusColor(student.complianceStatus);
        const hasAccommodation = studentsWithAccommodations?.has(student._id);
        const exempt = isExempt(student);
        const hasRecentViolation = student.recentViolations?.length > 0 && !exempt;

        // Build tooltip text
        let tooltipText = `${student.firstName} ${student.lastName}`;
        if (exempt) {
            tooltipText += ` (Exempt: ${student.deviceExemptReason || 'No smartphone'})`;
        } else if (student.deviceStatus === 'none') {
            tooltipText += ' (No device registered)';
        } else if (student.deviceStatus === 'pending') {
            tooltipText += ' (Device setup in progress)';
        } else if (student.complianceStatus === 'Unresponsive' || student.complianceStatus === 'Unverified') {
            tooltipText += ' (Unable to verify — device unresponsive)';
        } else if (student.complianceStatus === 'Off-Campus') {
            tooltipText += ' (Off-campus — outside school grounds)';
        } else if (student.complianceStatus === 'Pending') {
            tooltipText += ' (Check-in sent — awaiting response)';
        } else if (hasAccommodation) {
            tooltipText += ' (Has accommodation)';
        }

        return (
            <div
                key={student._id}
                className="student-desk"
                style={{
                    width: '100%',
                    aspectRatio: '1',
                    backgroundColor: bgColor,
                    borderRadius: '4px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: exempt ? '#8c8c8c' : 'white',
                    cursor: 'pointer',
                    transition: 'transform 0.2s, box-shadow 0.2s',
                    boxShadow: hasAccommodation
                        ? '0 0 0 2px #722ed1, 0 1px 3px rgba(0,0,0,0.12)'
                        : '0 1px 3px rgba(0,0,0,0.12)',
                    textAlign: 'center',
                    padding: '4px 2px',
                    gap: '1px',
                    opacity: exempt ? 0.7 : 1,
                    position: 'relative',
                }}
                onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'scale(1.05)';
                    e.currentTarget.style.boxShadow = hasAccommodation
                        ? '0 0 0 2px #722ed1, 0 4px 8px rgba(0,0,0,0.2)'
                        : '0 4px 8px rgba(0,0,0,0.2)';
                }}
                onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'scale(1)';
                    e.currentTarget.style.boxShadow = hasAccommodation
                        ? '0 0 0 2px #722ed1, 0 1px 3px rgba(0,0,0,0.12)'
                        : '0 1px 3px rgba(0,0,0,0.12)';
                }}
                onClick={() => onStudentClick?.(student)}
                title={tooltipText}
            >
                {/* Device registration indicator */}
                {!exempt && (
                    <div
                        style={{
                            position: 'absolute',
                            top: '2px',
                            left: '2px',
                            width: '10px',
                            height: '10px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '8px',
                            fontWeight: 'bold',
                            color: student.deviceStatus === 'active' ? '#52c41a'
                                : student.deviceStatus === 'pending' ? '#faad14'
                                : '#ff4d4f',
                            opacity: 0.85,
                            lineHeight: 1,
                        }}
                        title={student.deviceStatus === 'active' ? 'Device registered'
                            : student.deviceStatus === 'pending' ? 'Device setup in progress'
                            : 'No device registered'}
                    >
                        {student.deviceStatus === 'active' ? '✓'
                            : student.deviceStatus === 'pending' ? '⟳'
                            : '✕'}
                    </div>
                )}
                {/* Violation indicator badge */}
                {hasRecentViolation && (
                    <div
                        style={{
                            position: 'absolute',
                            top: '2px',
                            right: '2px',
                            width: '12px',
                            height: '12px',
                            backgroundColor: '#faad14',
                            borderRadius: '50%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '8px',
                            fontWeight: 'bold',
                            color: '#fff',
                            border: '1px solid rgba(255,255,255,0.5)',
                        }}
                    >
                        !
                    </div>
                )}
                <span style={{
                    fontSize: '10px',
                    fontWeight: '600',
                    lineHeight: '1.1',
                    textDecoration: exempt ? 'line-through' : 'none'
                }}>
                    {firstName}
                </span>
                <span style={{
                    fontSize: '11px',
                    fontWeight: '700',
                    lineHeight: '1.1',
                    opacity: 0.9,
                    textDecoration: exempt ? 'line-through' : 'none'
                }}>
                    {lastInitial}.
                </span>
            </div>
        );
    };

    return (
        <>
            <style>{gridStyles}</style>
            <div
                style={{
                    marginTop: '16px',
                    paddingTop: '16px',
                    borderTop: '1px solid #f0f0f0',
                }}
            >
                <div style={{ marginBottom: '12px', fontSize: '12px', color: '#8c8c8c', fontWeight: '500' }}>
                    CLASS SEATING CHART
                </div>
                <div className="student-desk-grid">
                    {students.map(renderDesk)}
                </div>
            </div>
        </>
    );
};

export default StudentDeskGrid;
