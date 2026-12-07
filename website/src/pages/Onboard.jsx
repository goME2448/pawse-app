/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Onboard.jsx
 * @description Student onboarding page - QR code landing page for app download
 * @module website/pages/Onboard
 */

import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import usePageMeta from '../hooks/usePageMeta';

/**
 * Student onboarding landing page
 *
 * Decodes base64 QR data containing student info and displays
 * personalized welcome message with app download button.
 *
 * @component
 * @returns {React.ReactElement} Onboard page
 */
function Onboard() {
    const [searchParams] = useSearchParams();
    const [studentData, setStudentData] = useState(null);
    const [error, setError] = useState(null);

    usePageMeta({ title: 'Student Onboarding | Pawse', noindex: true });

    useEffect(() => {
        const dataParam = searchParams.get('data');

        if (!dataParam) {
            setError('No onboarding data found');
            return;
        }

        try {
            // Decode base64 and parse JSON
            const decoded = JSON.parse(atob(dataParam));

            // Validate payload structure
            if (!decoded.version || decoded.type !== 'student_onboard') {
                setError('Invalid QR code format');
                return;
            }

            // Validate individual fields to prevent display of crafted/malicious content
            const { first_name, last_name, grade_level } = decoded.student ?? {};
            if (
                typeof first_name !== 'string' || first_name.length > 100 ||
                typeof last_name !== 'string' || last_name.length > 100 ||
                typeof decoded.school_name !== 'string' || decoded.school_name.length > 200
            ) {
                setError('Invalid QR code data');
                return;
            }

            setStudentData(decoded);
        } catch (e) {
            console.error('Error decoding QR data:', e);
            setError('Invalid QR code data');
        }
    }, [searchParams]);

    return (
        <div className="min-h-screen bg-gradient-to-br from-[#0f0f1f] via-[#1a1a2a] to-[#1a1a1a] text-white">
            <div className="min-h-screen flex items-center justify-center px-6 py-16">
                <div className="max-w-md w-full">
                    {error ? (
                        <div className="text-center">
                            <div className="text-red-500 text-6xl mb-8">⚠️</div>
                            <h1 className="text-2xl font-bold mb-4">Invalid QR Code</h1>
                            <p className="text-gray-400">{error}</p>
                        </div>
                    ) : studentData ? (
                        <div className="flex flex-col items-center">
                            {/* Goldie Image */}
                            <div className="flex justify-center" style={{ marginBottom: '0px' }}>
                                <img
                                    src="/Goldie.png"
                                    alt="Pawse"
                                    className="w-48 h-48"
                                />
                            </div>

                            {/* Welcome Card */}
                            <div className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl shadow-xl" style={{ marginBottom: '40px', paddingLeft: '32px', paddingRight: '32px', paddingTop: '32px', paddingBottom: '32px', marginLeft: '20px', marginRight: '20px' }}>
                                <p className="text-gray-400 text-base mb-4 text-center">Welcome,</p>
                                <p className="text-3xl font-bold text-center mb-4">
                                    {studentData.student.first_name} {studentData.student.last_name}
                                </p>
                                <p className="text-gray-300 text-base text-center">
                                    Grade {studentData.student.grade_level} • {studentData.school_name}
                                </p>
                            </div>

                            {/* Download Button */}
                            <button
                                disabled
                                className="rounded-full font-semibold text-lg text-white bg-gradient-to-r from-blue-500 to-purple-600 opacity-60 cursor-not-allowed shadow-lg"
                                style={{ padding: '18px 56px', marginBottom: '32px' }}
                            >
                                Download App
                            </button>

                            {/* Note */}
                            <p className="text-xs text-gray-500 text-center px-8" style={{ marginBottom: '40px' }}>
                                Download the app to continue. Don't share or lose this QR code—it's one-time use only.
                            </p>
                        </div>
                    ) : (
                        <div className="text-center">
                            <div className="animate-spin text-4xl mb-4">⏳</div>
                            <p className="text-gray-400">Loading...</p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default Onboard;
