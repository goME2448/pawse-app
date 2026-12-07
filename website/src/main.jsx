/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file main.jsx
 * @description Application entry point with React Router configuration
 * @module website/main
 */

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import './index.css'
import App from './App.jsx'
import Demo from './pages/Demo.jsx'
import Onboard from './pages/Onboard.jsx'
import Subprocessors from './pages/Subprocessors.jsx'
import LegalRemoved from './pages/legal/LegalRemoved.jsx'
import { config } from './config.js'

/** Redirects to external portal URL */
function PortalRedirect() {
  window.location.href = config.portalUrl;
  return null;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/demo" element={<Demo />} />
        <Route path="/onboard" element={<Onboard />} />
        <Route path="/subprocessors" element={<Subprocessors />} />
        <Route path="/privacy" element={<LegalRemoved title="Privacy Policy" />} />
        <Route path="/terms" element={<LegalRemoved title="Terms and Conditions" />} />
        <Route path="/online-notice" element={<LegalRemoved title="COPPA Online Notice" />} />
        <Route path="/dpa" element={<LegalRemoved title="Data Protection Addendum" />} />
        <Route path="/direct-notice" element={<LegalRemoved title="COPPA Direct Notice" />} />
        <Route path="/login" element={<PortalRedirect />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
