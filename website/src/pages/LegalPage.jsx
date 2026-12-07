/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file LegalPage.jsx
 * @description Reusable layout wrapper for legal document pages rendered as HTML
 * @module website/pages/LegalPage
 */

import { motion } from 'framer-motion';
import usePageMeta from '../hooks/usePageMeta';
import { config } from '../config';

/**
 * Layout wrapper for legal document pages
 *
 * @component
 * @param {Object} props
 * @param {string} props.title - Page title
 * @param {string} props.metaDescription - SEO meta description
 * @param {string} [props.subtitle] - Optional subtitle displayed below title
 * @param {string} [props.effectiveDate] - Document effective date
 * @param {React.ReactNode} props.children - Document content as JSX
 * @returns {React.ReactElement} Legal document page
 */
export default function LegalPage({ title, subtitle, metaDescription, effectiveDate, children }) {
  usePageMeta({
    title: `${title} | Pawse`,
    description: metaDescription,
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0f0f1f] via-[#1a1a2a] to-[#1a1a1a]">
      {/* Main content */}
      <div className="flex flex-col items-center min-h-screen px-4 sm:px-8 pb-16" style={{ paddingTop: '64px' }}>
        <motion.div
          className="w-full max-w-3xl"
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8 }}
        >
          <h1 className="text-3xl md:text-5xl font-bold text-white text-center" style={{ marginBottom: (subtitle || effectiveDate) ? '8px' : '32px' }}>
            {title}
          </h1>

          {subtitle && (
            <p className="text-center text-gray-400" style={{ marginBottom: effectiveDate ? '8px' : '32px', fontSize: '1rem' }}>
              {subtitle}
            </p>
          )}

          {effectiveDate && (
            <p className="text-center text-gray-500" style={{ marginBottom: '32px', fontSize: '0.9rem' }}>
              Effective Date: {effectiveDate}
            </p>
          )}

          {/* Document content */}
          <div className="legal-content text-gray-300" style={{ fontSize: '0.95rem', lineHeight: '1.8' }}>
            {children}
          </div>

          {/* Contact */}
          <div className="border-t border-white/10" style={{ marginTop: '48px', paddingTop: '24px' }}>
            <p className="text-center text-gray-500" style={{ fontSize: '0.85rem' }}>
              Questions? Contact{' '}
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
