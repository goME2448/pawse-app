/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Hero.jsx
 * @description Hero section with headline and scroll indicator
 * @module website/components/Hero
 */

import { motion } from 'framer-motion';
import styles from './Hero.module.css';

/**
 * Hero section component
 *
 * @component
 * @returns {React.ReactElement} Hero section
 */
export default function Hero() {
  return (
    <section id="hero" className="relative min-h-screen flex items-center justify-center overflow-hidden px-8 py-32">

      {/* Dark overlay */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/70 to-black/80" />

      {/* Radial gradient background */}
      <div className="absolute inset-0 bg-gradient-radial from-blue-500/5 via-transparent to-transparent" />

      <div className="relative z-10 w-full max-w-5xl mx-auto text-center">
        {/* Main Headline */}
        <motion.h1
          className="text-5xl sm:text-6xl md:text-7xl lg:text-8xl font-bold mb-12 leading-tight"
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
        >
          <span className="bg-gradient-to-r from-blue-400 via-purple-400 to-blue-400 bg-clip-text text-transparent">
            We're Losing a Generation
          </span>
          <br />
          <span className="text-white">to Their Screens</span>
        </motion.h1>

      </div>

      {/* Learn More text above scroll indicator */}
      <motion.div
        className={styles.scrollSubtitle}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1, delay: 0.8 }}
      >
        <p className="text-sm md:text-lg text-gray-300 font-medium">
          Learn more
        </p>
      </motion.div>

      {/* Scroll indicator - clickable */}
      <motion.button
        onClick={() => document.getElementById('stats')?.scrollIntoView({ behavior: 'smooth' })}
        className={styles.scrollIndicator}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1, delay: 1 }}
      >
        <motion.div
          animate={{ y: [0, 8, 0] }}
          transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
          className="text-gray-500 text-2xl md:text-3xl hover:text-white transition-colors"
        >
          ↓
        </motion.div>
      </motion.button>
    </section>
  );
}
