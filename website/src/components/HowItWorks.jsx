/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file HowItWorks.jsx
 * @description Solution overview section with step cards
 * @module website/components/HowItWorks
 */

import { motion } from 'framer-motion';
import styles from './HowItWorks.module.css';

/**
 * Step card component for solution features
 *
 * @component
 * @param {Object} props
 * @param {string} props.title - Step title
 * @param {string} props.description - Step description
 * @param {number} props.index - Card index for animation delay
 * @returns {React.ReactElement} Step card
 */
function StepCard({ title, description, index }) {
  return (
    <motion.div
      className={`relative bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl w-full ${styles.stepCard}`}
      initial={{ opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-150px' }}
      transition={{ duration: 0.8, delay: index * 0.15, ease: 'easeOut' }}
    >
      <h3 className={`text-xl md:text-3xl font-bold bg-gradient-to-r from-blue-400 via-purple-400 to-blue-400 bg-clip-text text-transparent ${styles.cardTitle}`}>
        {title}
      </h3>
      <p className="text-gray-300 text-sm md:text-lg leading-relaxed">
        {description}
      </p>
    </motion.div>
  );
}

export default function HowItWorks() {
  const steps = [
    {
      title: 'Phones Stay With Students',
      description: 'No confiscation, no pouches. Distracting apps lock during class. Everything else works normally.',
    },
    {
      title: 'Real Emergencies Get Through',
      description: 'Phone calls from parents always ring. 911 always works. Safety is never compromised.',
    },
    {
      title: 'Support, Not Punishment',
      description: 'Students aren\'t the problem — the apps are. Pawse gives them structure so they don\'t have to fight it alone.',
    },
  ];

  return (
    <section id="how-it-works" className="relative min-h-screen w-full flex items-center justify-center border-t border-white/5">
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
          <h2 className="text-5xl md:text-6xl lg:text-7xl font-bold text-white">
            How Pawse{' '}
            <span className="bg-gradient-to-r from-blue-400 via-purple-400 to-blue-400 bg-clip-text text-transparent">
              Works
            </span>
          </h2>
        </motion.div>

        {/* Steps - 3 columns */}
        <div className="flex justify-center w-full">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-8 w-full max-w-6xl">
            {steps.map((step, index) => (
              <StepCard
                key={index}
                title={step.title}
                description={step.description}
                index={index}
              />
            ))}
          </div>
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
          Ready to get started?
        </p>
      </motion.div>

      {/* Scroll indicator - clickable */}
      <motion.button
        onClick={() => document.getElementById('final-cta')?.scrollIntoView({ behavior: 'smooth' })}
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
