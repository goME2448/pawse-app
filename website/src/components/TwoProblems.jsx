/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TwoProblems.jsx
 * @description Problem statement section showing teacher and student pain points
 * @module website/components/TwoProblems
 */

import { motion } from 'framer-motion';
import styles from './TwoProblems.module.css';

/**
 * Problem card component
 *
 * @component
 * @param {Object} props
 * @param {string} props.title - Card title prefix
 * @param {string} props.titleHighlight - Gradient-highlighted title suffix
 * @param {string[]} props.points - List of pain points
 * @param {number} props.index - Card index for animation delay
 * @returns {React.ReactElement} Problem card
 */
function ProblemCard({ title, titleHighlight, points, index }) {
  return (
    <motion.div
      className={`relative bg-white/5 backdrop-blur-sm border border-white/10 rounded-2xl w-full ${styles.problemCard}`}
      initial={{ opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-150px' }}
      transition={{ duration: 0.8, delay: index * 0.2, ease: 'easeOut' }}
    >
      {/* Title */}
      <h3 className={`text-2xl md:text-5xl font-bold ${styles.cardTitle}`}>
        <span className="text-white">{title} </span>
        <span className="bg-gradient-to-r from-blue-400 via-purple-400 to-blue-400 bg-clip-text text-transparent">
          {titleHighlight}
        </span>
      </h3>

      {/* Pain Points */}
      <ul>
        {points.map((point, i) => (
          <li key={i} className={`flex items-start gap-3 text-xs md:text-base ${i < points.length - 1 ? styles.listItem : ''}`}>
            <span className="text-purple-400 mt-1 flex-shrink-0">•</span>
            <span className="text-gray-300 leading-relaxed">{point}</span>
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

export default function TwoProblems() {
  const problems = [
    {
      title: 'Teachers Are',
      titleHighlight: 'Exhausted',
      points: [
        'You take a phone, it\'s back out 20 minutes later. You call home, nothing changes. You write it up, and you\'re the one doing paperwork.',
        'The average teacher loses 3+ hours a week to phone battles — time that was supposed to be spent teaching.',
        'Pouches get cut open. Written policies get ignored. And somehow it\'s still your problem to solve.',
        'You didn\'t get into education to be the phone police.',
      ],
    },
    {
      title: 'Students Are',
      titleHighlight: 'Struggling',
      points: [
        '273 notifications a day, every single one designed to pull attention away from the classroom.',
        'Social media in the hallways, group chats during class, comparisons that don\'t stop at the school door.',
        'Most students know their phone is a problem. But willpower alone isn\'t a fair fight against apps engineered to be addictive.',
        'The real stuff — friendships, focus, being present — keeps losing to the screen.',
      ],
    },
  ];

  return (
    <section id="two-problems" className="relative min-h-screen w-full flex items-center justify-center border-t border-white/5">
      {/* Dark overlay */}
      <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/70 to-black/80" />

      <div className={`relative z-10 w-full max-w-7xl px-8 ${styles.sectionContainer}`}>
        {/* Problem Cards */}
        <div className="flex justify-center w-full">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-20 w-full" style={{ maxWidth: '1400px' }}>
            {problems.map((problem, index) => (
              <ProblemCard
                key={index}
                title={problem.title}
                titleHighlight={problem.titleHighlight}
                points={problem.points}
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
          Is there a solution?
        </p>
      </motion.div>

      {/* Scroll indicator - clickable */}
      <motion.button
        onClick={() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })}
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
