/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Subprocessors.jsx
 * @description Lists all third-party subprocessors that process data on behalf of Pawse
 * @module website/pages/Subprocessors
 */

import { motion } from 'framer-motion';

import usePageMeta from '../hooks/usePageMeta';
import { config } from '../config';

const SUBPROCESSORS = [
  {
    name: 'Amazon Web Services (AWS)',
    service: 'Email Delivery (SES)',
    dataProcessed: 'Email addresses, notification content',
    location: 'United States',
    website: 'https://aws.amazon.com',
  },
  {
    name: 'Apple Inc.',
    service: 'Push Notification Service (APNs)',
    dataProcessed: 'Device tokens, notification payloads',
    location: 'United States',
    website: 'https://apple.com',
  },
  {
    name: 'EdLink',
    service: 'Student Information System Integration',
    dataProcessed: 'Student & teacher names, email addresses, class enrollments, school metadata',
    location: 'United States',
    website: 'https://ed.link',
  },
  {
    name: 'Google LLC',
    service: 'Firebase Cloud Messaging, Maps Platform, Play Services (Location)',
    dataProcessed: 'Android device tokens, notification payloads, location coordinates, map data',
    location: 'United States',
    website: 'https://cloud.google.com',
  },
  {
    name: 'MongoDB, Inc.',
    service: 'Cloud Database (Atlas)',
    dataProcessed: 'All application data (encrypted at rest)',
    location: 'United States',
    website: 'https://mongodb.com',
  },
  {
    name: 'Render',
    service: 'Backend API Hosting & Infrastructure',
    dataProcessed: 'All application data in transit',
    location: 'United States',
    website: 'https://render.com',
  },
  {
    name: 'Vercel',
    service: 'Website & Portal Hosting',
    dataProcessed: 'Web traffic, session data in transit',
    location: 'United States',
    website: 'https://vercel.com',
  },
];

const LAST_UPDATED = 'April 2, 2026';

/**
 * Subprocessors page listing all third-party services that process data on behalf of Pawse
 *
 * @component
 * @returns {React.ReactElement} Subprocessors page
 */
export default function Subprocessors() {
  usePageMeta({
    title: 'Subprocessors | Pawse',
    description: 'List of third-party subprocessors that Pawse uses to provide its K-12 smartphone management service.',
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0f0f1f] via-[#1a1a2a] to-[#1a1a1a]">
      {/* Main content */}
      <div className="flex flex-col items-center min-h-screen px-6 sm:px-8 pb-16" style={{ paddingTop: '64px' }}>
        <motion.div
          className="w-full max-w-4xl"
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8 }}
        >
          <h1 className="text-4xl md:text-5xl font-bold text-white text-center" style={{ marginBottom: '16px' }}>
            Subprocessors
          </h1>

          <p className="text-center text-gray-400" style={{ marginBottom: '48px', fontSize: '1.1rem', lineHeight: '1.7' }}>
            Pawse uses the following third-party subprocessors to provide our K-12 smartphone
            management service. All subprocessors are contractually bound to protect student
            data in accordance with FERPA, COPPA, and applicable state student privacy laws.
          </p>

          {/* Subprocessor table — desktop */}
          <div className="hidden md:block rounded-2xl overflow-hidden border border-white/10 bg-white/5 backdrop-blur-sm" style={{ marginBottom: '40px' }}>
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-white/10">
                  <th className="text-sm font-semibold text-gray-300" style={{ padding: '16px 24px' }}>Subprocessor</th>
                  <th className="text-sm font-semibold text-gray-300" style={{ padding: '16px 24px' }}>Service</th>
                  <th className="text-sm font-semibold text-gray-300" style={{ padding: '16px 24px' }}>Data Processed</th>
                  <th className="text-sm font-semibold text-gray-300" style={{ padding: '16px 24px' }}>Location</th>
                </tr>
              </thead>
              <tbody>
                {SUBPROCESSORS.map((sp, i) => (
                  <tr key={sp.name} className={i < SUBPROCESSORS.length - 1 ? 'border-b border-white/5' : ''}>
                    <td style={{ padding: '16px 24px' }}>
                      <a
                        href={sp.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-white font-medium hover:text-purple-400 transition-colors"
                      >
                        {sp.name}
                      </a>
                    </td>
                    <td className="text-gray-400" style={{ padding: '16px 24px', fontSize: '0.95rem' }}>{sp.service}</td>
                    <td className="text-gray-400" style={{ padding: '16px 24px', fontSize: '0.95rem' }}>{sp.dataProcessed}</td>
                    <td className="text-gray-400" style={{ padding: '16px 24px', fontSize: '0.95rem' }}>{sp.location}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Subprocessor cards — mobile */}
          <div className="md:hidden flex flex-col gap-4" style={{ marginBottom: '40px' }}>
            {SUBPROCESSORS.map((sp) => (
              <div key={sp.name} className="rounded-xl border border-white/10 bg-white/5 backdrop-blur-sm" style={{ padding: '20px' }}>
                <a
                  href={sp.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-white font-semibold hover:text-purple-400 transition-colors text-lg"
                >
                  {sp.name}
                </a>
                <div className="text-gray-400 text-sm" style={{ marginTop: '8px' }}>
                  <p><span className="text-gray-500">Service:</span> {sp.service}</p>
                  <p style={{ marginTop: '4px' }}><span className="text-gray-500">Data:</span> {sp.dataProcessed}</p>
                  <p style={{ marginTop: '4px' }}><span className="text-gray-500">Location:</span> {sp.location}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Update notice */}
          <div className="rounded-xl border border-white/10 bg-white/5 backdrop-blur-sm" style={{ padding: '24px' }}>
            <p className="text-gray-400" style={{ fontSize: '0.95rem', lineHeight: '1.7' }}>
              This list was last updated on <span className="text-white font-medium">{LAST_UPDATED}</span>.
              Pawse will update this page prior to engaging any new subprocessor and will provide
              notice to affected customers in accordance with our Data Processing Agreement.
            </p>
            <p className="text-gray-500" style={{ fontSize: '0.875rem', marginTop: '12px' }}>
              Questions about our subprocessors?{' '}
              <a
                href={`mailto:${config.contactEmail}`}
                className="text-gray-400 hover:text-white transition-colors"
              >
                {config.contactEmail}
              </a>
            </p>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
