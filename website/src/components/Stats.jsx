/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Stats.jsx
 * @description Statistics section with animated counter cards and citations
 * @module website/components/Stats
 */

import { useState, useEffect, useRef } from 'react';
import { motion, useInView } from 'framer-motion';
import styles from './Stats.module.css';

/**
 * Animated statistic card with counter effect
 *
 * @component
 * @param {Object} props
 * @param {number} props.value - Target number value
 * @param {string} props.suffix - Suffix after number (%, x, etc.)
 * @param {string} props.label - Description of the stat
 * @param {string} props.citation - Source citation
 * @param {number} props.delay - Animation delay
 * @returns {React.ReactElement} Stat card
 */
function StatCard({ value, suffix, label, citation, delay }) {
  const [count, setCount] = useState(0);
  const ref = useRef(null);
  const isInView = useInView(ref, { once: true, margin: '-100px' });

  useEffect(() => {
    if (!isInView) return;

    const duration = 2000; // 2 seconds
    const steps = 60;
    const increment = value / steps;
    const stepDuration = duration / steps;

    let current = 0;
    const timer = setInterval(() => {
      current += increment;
      if (current >= value) {
        setCount(value);
        clearInterval(timer);
      } else {
        setCount(Math.floor(current));
      }
    }, stepDuration);

    return () => clearInterval(timer);
  }, [isInView, value]);

  return (
    <motion.div
      ref={ref}
      className={`flex flex-col items-center justify-center rounded-2xl bg-white/5 backdrop-blur-sm border border-white/10 hover:border-white/20 transition-colors duration-300 ${styles.statCard}`}
      initial={{ opacity: 0, y: 30 }}
      animate={isInView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.6, delay, ease: 'easeOut' }}
    >
      {/* Stat Value */}
      <div className="text-4xl md:text-6xl font-bold" style={{ marginBottom: '16px' }}>
        <span className="bg-gradient-to-r from-blue-400 to-purple-400 bg-clip-text text-transparent">
          {count}
          {suffix}
        </span>
      </div>

      {/* Label */}
      <p className="text-gray-300 text-center text-sm md:text-lg max-w-xs" style={{ marginBottom: '8px' }}>
        {label}
      </p>

      {/* Citation */}
      <p className="text-gray-500 text-[10px] md:text-xs text-center">
        {citation}
      </p>
    </motion.div>
  );
}

export default function Stats() {
  const stats = [
    {
      value: 72,
      suffix: '%',
      label: 'of teachers say phone distraction is a major problem',
      citation: 'Pew Research Center, 2024',
    },
    {
      value: 97,
      suffix: '%',
      label: 'of teens use phones during school hours',
      citation: 'Common Sense Media, 2023',
    },
    {
      value: 237,
      suffix: '',
      label: 'notifications per day for the median student',
      citation: 'Common Sense Media, 2023',
    },
    {
      value: 2,
      suffix: 'x',
      label: 'more likely to have anxiety with excessive phone use',
      citation: 'King\'s College London, 2024',
    },
  ];

  return (
    <section id="stats" className="relative min-h-screen w-full flex items-center justify-center border-t border-white/5">

      {/* Dark overlay */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/70 to-black/80" />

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
            The Reality in{' '}
            <span className="bg-gradient-to-r from-blue-400 via-purple-400 to-blue-400 bg-clip-text text-transparent">
              Classrooms
            </span>
          </h2>
        </motion.div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-12">
          {stats.map((stat, index) => (
            <StatCard
              key={index}
              value={stat.value}
              suffix={stat.suffix}
              label={stat.label}
              citation={stat.citation}
              delay={index * 0.15}
            />
          ))}
        </div>
      </div>

      {/* Subtitle above scroll indicator */}
      <motion.div
        className={styles.scrollSubtitle}
        initial={{ opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 1, delay: 0.8 }}
      >
        <p className="text-sm md:text-lg text-gray-300 font-medium">
          So what does this look like?
        </p>
      </motion.div>

      {/* Scroll indicator - clickable */}
      <motion.button
        onClick={() => document.getElementById('two-problems')?.scrollIntoView({ behavior: 'smooth' })}
        className={styles.scrollIndicator}
        initial={{ opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 1, delay: 0.5 }}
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
