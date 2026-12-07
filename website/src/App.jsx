/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file App.jsx
 * @description Main landing page with hero, stats, problem statements,
 *              solution overview, and CTA sections
 * @module website/App
 */

import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import usePageMeta from './hooks/usePageMeta';
import Hero from './components/Hero';
import Stats from './components/Stats';
import TwoProblems from './components/TwoProblems';
import HowItWorks from './components/HowItWorks';
import FinalCTA from './components/FinalCTA';
import { config } from './config';

function App() {
  usePageMeta({
    title: 'Pawse | Smart Phone Management for K-12 Classrooms',
    description: 'Pawse helps schools manage student smartphone use during class. Block distracting apps, preserve emergency access, and give teachers real-time control.'
  });

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0f0f0f] to-[#1a1a1a]">
      <div className="scroll-container">
          <nav aria-label="Main navigation">
            {/* Fixed Header - Schedule Demo (Left) */}
            <motion.div
              className="fixed top-4 left-4 md:top-8 md:left-8 z-40 flex gap-4"
              initial={{ y: -100 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.6, delay: 0.5 }}
            >
              <Link
                to="/demo"
                className="rounded-full font-semibold text-base text-white bg-gradient-to-r from-blue-500 to-purple-600 hover:from-blue-600 hover:to-purple-700 transition-all duration-300 shadow-lg hover:shadow-xl whitespace-nowrap"
                style={{ padding: '14px 32px' }}
              >
                Schedule Demo
              </Link>
              <div className="hidden md:block relative group">
                <button
                  className="rounded-full font-semibold text-base text-white hover:bg-white/5 transition-all duration-300 whitespace-nowrap"
                  style={{ padding: '14px 32px' }}
                >
                  Resources
                </button>
                {/* Dropdown */}
                <div className="absolute top-full mt-3 left-0 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 rounded-xl overflow-hidden min-w-[280px] bg-[#1a1a1a]/95 backdrop-blur-sm border border-white/10">
                  <div style={{ padding: '8px 0' }}>
                    <a
                      href="/resources/why-pouches-fail.pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block w-full text-left text-sm text-gray-300 hover:text-white hover:bg-white/5 transition-all duration-200"
                      style={{ padding: '10px 20px' }}
                    >
                      Why Phone Pouches Fail
                    </a>
                    <a
                      href="/resources/privacy-and-boundaries.pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block w-full text-left text-sm text-gray-300 hover:text-white hover:bg-white/5 transition-all duration-200"
                      style={{ padding: '10px 20px' }}
                    >
                      Privacy & Boundaries
                    </a>
                    <a
                      href="/resources/phones-and-mental-health.pdf"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block w-full text-left text-sm text-gray-300 hover:text-white hover:bg-white/5 transition-all duration-200"
                      style={{ padding: '10px 20px' }}
                    >
                      Phones & Mental Health
                    </a>
                  </div>
                </div>
              </div>
            </motion.div>

            {/* Fixed Header - Educator Login (Right) */}
            <motion.div
              className="fixed top-4 right-4 md:top-8 md:right-8 z-40"
              initial={{ y: -100 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.6, delay: 0.5 }}
            >
              <Link
                to="/login"
                className="block rounded-full font-semibold text-base text-white hover:bg-white/5 transition-all duration-300 whitespace-nowrap"
                style={{ padding: '14px 32px' }}
              >
                Educator Login
              </Link>
            </motion.div>
          </nav>

          <main>
            {/* Hero Section */}
            <Hero />

            {/* Stats Section */}
            <Stats />

            {/* Two Problems Section */}
            <TwoProblems />

            {/* How It Works Section */}
            <HowItWorks />

            {/* Final CTA Section */}
            <FinalCTA />
          </main>

            {/* Footer */}
            <footer className="py-12 px-8 border-t border-white/10">
              <div className="flex flex-col items-center justify-center gap-4 text-sm text-gray-500 text-center">
                <div>
                  © 2026 Pawse. All rights reserved.
                </div>
                <div className="flex gap-6">
                  <a href="/privacy" className="hover:text-gray-300 transition">
                    Privacy Policy
                  </a>
                  <a href="/terms" className="hover:text-gray-300 transition">
                    Terms & Conditions
                  </a>
                  <a href="/subprocessors" className="hover:text-gray-300 transition">
                    Subprocessors
                  </a>
                  <a href={`mailto:${config.contactEmail}`} className="hover:text-gray-300 transition">
                    Contact
                  </a>
                </div>
              </div>
            </footer>
      </div>
    </div>
  );
}

export default App;
