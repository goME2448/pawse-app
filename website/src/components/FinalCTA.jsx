/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file FinalCTA.jsx
 * @description Final call-to-action section with resource downloads and demo button
 * @module website/components/FinalCTA
 */

import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import styles from './FinalCTA.module.css';

const resources = [
  { label: 'Why Phone Pouches Fail', url: '/resources/why-pouches-fail.pdf' },
  { label: 'Privacy & Boundaries', url: '/resources/privacy-and-boundaries.pdf' },
  { label: 'Phones & Mental Health', url: '/resources/phones-and-mental-health.pdf' },
];

export default function FinalCTA() {
  return (
    <section id="final-cta" className="relative min-h-screen w-full flex items-center justify-center border-t border-white/5">
      {/* Aggressive gradient background */}
      <div className="absolute inset-0 bg-gradient-to-br from-blue-950/30 via-purple-950/20 to-[#1a1a1a]" />

      <div className={`relative z-10 w-full max-w-7xl px-8 ${styles.sectionContainer}`}>
        {/* Section Header */}
        <motion.div
          className={`text-center ${styles.headerContainer}`}
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-100px' }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
        >
          <h2 className="text-4xl md:text-6xl lg:text-7xl font-bold text-white">
            Get{' '}
            <span className="bg-gradient-to-r from-blue-400 via-purple-400 to-blue-400 bg-clip-text text-transparent">
              Started
            </span>
          </h2>
        </motion.div>

        {/* Resources */}
        <div className={`flex justify-center w-full ${styles.resourcesContainer}`}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 md:gap-6 w-full" style={{ maxWidth: '900px' }}>
            {resources.map((link, i) => (
              <motion.a
                key={i}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="relative bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl text-gray-300 hover:text-white hover:bg-white/10 hover:border-white/20 transition-all duration-300 group flex items-center justify-between"
                style={{ padding: '24px 28px' }}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-100px' }}
                transition={{ duration: 0.6, delay: i * 0.1, ease: 'easeOut' }}
              >
                <span className="text-sm md:text-lg font-medium">{link.label}</span>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 flex-shrink-0 opacity-50 group-hover:opacity-100 transition-opacity" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
              </motion.a>
            ))}
          </div>
        </div>

        {/* Demo CTA */}
        <motion.div
          className="text-center"
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-100px' }}
          transition={{ duration: 0.8, ease: 'easeOut', delay: 0.3 }}
        >
          <Link
            to="/demo"
            className={`inline-block rounded-full font-semibold text-lg md:text-xl text-white bg-gradient-to-r from-blue-500 to-purple-600 hover:from-blue-600 hover:to-purple-700 transition-all duration-300 shadow-lg hover:shadow-xl whitespace-nowrap ${styles.demoButton}`}
          >
            Schedule Demo
          </Link>
        </motion.div>
      </div>
    </section>
  );
}
