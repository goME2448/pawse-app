/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Demo.jsx
 * @description Demo request page with contact form
 * @module website/pages/Demo
 */

import { useEffect } from 'react';
import { motion } from 'framer-motion';
import usePageMeta from '../hooks/usePageMeta';
import { Link } from 'react-router-dom';
import { config } from '../config';
import styles from './Demo.module.css';

/** Calendly booking page to embed, from VITE_CALENDLY_URL. With none set, only the email link shows. */
const CALENDLY_URL = import.meta.env.VITE_CALENDLY_URL || '';

/**
 * Demo request page with embedded Calendly scheduler
 *
 * @component
 * @returns {React.ReactElement} Demo page
 */
export default function Demo() {
  usePageMeta({
    title: 'Schedule a Demo | Pawse',
    description: 'See how Pawse helps your school manage student smartphones. Schedule a short one-on-one discussion with our team.'
  });

  useEffect(() => {
    if (!CALENDLY_URL) return undefined;
    const script = document.createElement('script');
    script.src = 'https://assets.calendly.com/assets/external/widget.js';
    script.async = true;
    script.crossOrigin = 'anonymous';
    document.body.appendChild(script);
    return () => {
      document.body.removeChild(script);
    };
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0f0f1f] via-[#1a1a2a] to-[#1a1a1a]">
      {/* Header with back button */}
      <motion.header
        className="fixed top-8 left-8 z-50"
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
      >
        <Link
          to="/"
          className={`rounded-full font-semibold text-sm md:text-base text-white hover:bg-white/5 transition-all duration-300 whitespace-nowrap ${styles.backButton}`}
        >
          ← Back
        </Link>
      </motion.header>

      {/* Main content */}
      <div className="flex flex-col items-center min-h-screen px-6 sm:px-8 pb-16" style={{ paddingTop: '100px' }}>
        <motion.div
          className="w-full max-w-4xl"
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8 }}
        >
          <h1 className="text-4xl md:text-7xl font-bold text-center" style={{ marginBottom: '40px' }}>
            <span className="bg-gradient-to-r from-blue-400 via-purple-400 to-blue-400 bg-clip-text text-transparent">
              Schedule a Demo
            </span>
          </h1>

          {/* Calendly inline embed */}
          {CALENDLY_URL && (
            <div
              className="calendly-inline-widget"
              data-url={`${CALENDLY_URL}?hide_event_type_details=1&background_color=1a1a2a&text_color=e5e7eb&primary_color=8b5cf6`}
              style={{ minWidth: '320px', height: '700px' }}
            />
          )}

          <p className="text-center" style={{ marginTop: '32px' }}>
            <span className="text-gray-500" style={{ fontSize: '0.875rem' }}>
              Or reach out directly:{' '}
            </span>
            <a
              href={`mailto:${config.contactEmail}`}
              className="text-gray-400 hover:text-white transition-colors"
              style={{ fontSize: '0.875rem' }}
            >
              {config.contactEmail}
            </a>
          </p>
        </motion.div>
      </div>
    </div>
  );
}
