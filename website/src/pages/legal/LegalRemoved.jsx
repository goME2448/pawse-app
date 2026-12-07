/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file LegalRemoved.jsx
 * @description Stand-in for the legal documents (privacy policy, terms, COPPA
 *              notices, data protection addendum), which are not part of the
 *              public copy of this code.
 * @module website/pages/legal/LegalRemoved
 */

import LegalPage from '../LegalPage';

/**
 * Placeholder shown at every legal-document route.
 *
 * @component
 * @param {Object} props
 * @param {string} props.title - Title of the document that lived at this route
 * @returns {React.ReactElement} Placeholder page
 */
export default function LegalRemoved({ title }) {
  return (
    <LegalPage
      title={title}
      metaDescription={`${title} for Pawse.`}
    >
      <p className="text-center">
        Pawse has been discontinued. Its legal documents were drafted for the
        service by outside counsel and are not included in this public copy of
        the code.
      </p>
    </LegalPage>
  );
}
