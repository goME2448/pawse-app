/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ContactForm.jsx
 * @description Demo request form with school info, name, email, and role fields
 * @module website/ContactForm
 */

import { useState } from 'react';
import { motion } from 'framer-motion';
import { config } from './config';

/**
 * Contact form for demo requests
 *
 * @component
 * @returns {React.ReactElement} Contact form
 */
export default function ContactForm() {
  const [formData, setFormData] = useState({
    schoolName: '',
    name: '',
    email: '',
    role: 'administrator',
  });
  const [status, setStatus] = useState(''); // 'submitting', 'success', 'error'
  const [roleDropdownOpen, setRoleDropdownOpen] = useState(false);

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Client-side rate limiting: one submission per 60 seconds
    const lastSubmit = Number(sessionStorage.getItem('contactLastSubmit') || 0);
    if (Date.now() - lastSubmit < 60000) {
      setStatus('error');
      setTimeout(() => setStatus(''), 5000);
      return;
    }

    setStatus('submitting');
    sessionStorage.setItem('contactLastSubmit', Date.now().toString());

    try {
      const response = await fetch(`${config.apiUrl}/api/contact`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Failed to submit');
      }

      setStatus('success');
      setFormData({
        schoolName: '',
        name: '',
        email: '',
        role: 'administrator',
      });

      // Reset success message after 5 seconds
      setTimeout(() => setStatus(''), 5000);
    } catch (error) {
      console.error('Form submission error:', error);
      setStatus('error');
      setTimeout(() => setStatus(''), 5000);
    }
  };

  return (
      <motion.div
        className="w-full"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
      >
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div>
            <label htmlFor="schoolName" className="block text-sm font-medium text-gray-300 mb-2">
              School/District Name *
            </label>
            <input
              type="text"
              id="schoolName"
              name="schoolName"
              required
              value={formData.schoolName}
              onChange={handleChange}
              className="w-full px-4 bg-white/5 border border-white/10 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition text-white placeholder-gray-500"
              style={{ padding: '10px 16px' }}
              placeholder="Hogwarts School of Witchcraft and Wizardry"
            />
          </div>

          <div>
            <label htmlFor="name" className="block text-sm font-medium text-gray-300 mb-2">
              Your Name *
            </label>
            <input
              type="text"
              id="name"
              name="name"
              required
              value={formData.name}
              onChange={handleChange}
              className="w-full px-4 bg-white/5 border border-white/10 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition text-white placeholder-gray-500"
              style={{ padding: '10px 16px' }}
              placeholder="Albus Dumbledore"
            />
          </div>

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-gray-300 mb-2">
              Email *
            </label>
            <input
              type="email"
              id="email"
              name="email"
              required
              value={formData.email}
              onChange={handleChange}
              className="w-full px-4 bg-white/5 border border-white/10 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition text-white placeholder-gray-500"
              style={{ padding: '10px 16px' }}
              placeholder="albus.dumbledore@hogwarts.edu"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">
              Role
            </label>
            <div className="relative">
              <button
                type="button"
                onClick={() => setRoleDropdownOpen(!roleDropdownOpen)}
                className="w-full bg-white/5 border border-white/10 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition text-white text-left flex items-center justify-between"
                style={{ padding: '10px 16px', height: '42px' }}
              >
                <span>{formData.role === 'administrator' ? 'Administrator' : formData.role === 'teacher' ? 'Teacher' : formData.role === 'it_director' ? 'IT Director' : 'Other'}</span>
                <span className="text-gray-400">▼</span>
              </button>
              {roleDropdownOpen && (
                <div className="absolute top-full mt-1 w-full bg-white/5 backdrop-blur-sm border border-white/10 rounded-lg overflow-hidden z-10">
                  {[
                    { value: 'administrator', label: 'Administrator' },
                    { value: 'teacher', label: 'Teacher' },
                    { value: 'it_director', label: 'IT Director' },
                    { value: 'other', label: 'Other' }
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        setFormData({ ...formData, role: option.value });
                        setRoleDropdownOpen(false);
                      }}
                      className="w-full text-left px-4 py-3 text-white hover:bg-white/10 transition-colors"
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-center">
            <button
              type="submit"
              disabled={status === 'submitting'}
              className="bg-gradient-to-r from-blue-500 to-purple-600 text-white rounded-lg font-semibold text-xl hover:from-blue-600 hover:to-purple-700 focus:ring-4 focus:ring-blue-500/50 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
              style={{ padding: '20px 80px' }}
            >
              {status === 'submitting' ? 'Submitting...' : 'Submit Request'}
            </button>
          </div>

          {status === 'success' && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-4 bg-green-500/10 border border-green-500/30 rounded-lg text-green-400 text-sm text-center"
            >
              Thank you! We'll reach out within 48 hours.
            </motion.div>
          )}

          {status === 'error' && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-4 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 text-sm text-center"
            >
              Something went wrong. Please try again or email us directly.
            </motion.div>
          )}
        </form>

        <p className="text-gray-500 text-sm text-center" style={{ marginTop: '16px' }}>
          We'll reach out within 48 hours to discuss your school's needs.
        </p>
      </motion.div>
  );
}
