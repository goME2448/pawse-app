/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file pdfExport.js
 * @description PDF generation utilities for exporting class rosters
 * @module portal/utils/pdfExport
 *
 * @requires jspdf - PDF document generation
 * @requires html2canvas - HTML element to canvas conversion
 */

import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

/**
 * Export a printable roster component to PDF using html2canvas
 * Captures multi-page roster layouts at high resolution for print quality
 *
 * @async
 * @function exportRosterToPDF
 * @param {HTMLElement} element - Container element with .roster-page children
 * @param {string} [filename='roster.pdf'] - Output filename for download
 * @returns {Promise<{success: boolean}>} Success status object
 * @throws {Error} If PDF generation fails (DOM elements restored before throwing)
 *
 * @example
 * const container = document.querySelector('.roster-container');
 * await exportRosterToPDF(container, 'algebra_roster_2026-01-07.pdf');
 *
 * @note Temporarily modifies DOM styles during capture, restores on completion
 * @note Uses 4x scale for ultra-crisp print rendering
 * @note Output format: Letter size (215.9mm x 279.4mm), portrait orientation
 */
export async function exportRosterToPDF(element, filename = 'roster.pdf') {
  try {
    // Letter size in mm
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'letter',
    });

    // Get all pages
    const pages = element.querySelectorAll('.roster-page');

    // Temporarily hide no-print elements and show page headers for PDF capture
    const noPrintElements = element.querySelectorAll('.no-print');
    const pageHeaders = element.querySelectorAll('.page-header');
    const studentGrids = element.querySelectorAll('.student-grid');

    noPrintElements.forEach((el) => {
      el.style.display = 'none';
    });
    pageHeaders.forEach((el) => {
      el.style.display = 'block';
    });

    // Set fixed height, padding, margin, and centering for PDF pages
    pages.forEach((page) => {
      page.style.height = '1056px';
      page.style.padding = '40px 32px';
      page.style.marginBottom = '0';
    });
    studentGrids.forEach((grid) => {
      grid.style.alignContent = 'center';
    });

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];

      // Capture the page at very high resolution for maximum sharpness
      const canvas = await html2canvas(page, {
        scale: 4,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff',
        allowTaint: false,
        imageTimeout: 0,
      });

      // High-quality JPEG (98%) - sharp but reasonable file size
      const imgData = canvas.toDataURL('image/jpeg', 0.98);

      // Letter size: 215.9mm x 279.4mm
      const pdfWidth = 215.9;
      const pdfHeight = 279.4;

      // Add page if not first
      if (i > 0) {
        pdf.addPage();
      }

      // Add image to fill entire page
      pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight);
    }

    // Restore visibility of no-print elements, hide page headers, and restore auto height/padding
    noPrintElements.forEach((el) => {
      el.style.display = '';
    });
    pageHeaders.forEach((el) => {
      el.style.display = '';
    });
    pages.forEach((page) => {
      page.style.height = '';
      page.style.padding = '';
      page.style.marginBottom = '';
    });
    studentGrids.forEach((grid) => {
      grid.style.alignContent = '';
    });

    // Download the PDF
    pdf.save(filename);

    return { success: true };
  } catch (error) {
    console.error('Error generating PDF:', error);

    // Make sure to restore visibility even on error
    const noPrintElements = element.querySelectorAll('.no-print');
    const pageHeaders = element.querySelectorAll('.page-header');
    const pages = element.querySelectorAll('.roster-page');
    const studentGrids = element.querySelectorAll('.student-grid');

    noPrintElements.forEach((el) => {
      el.style.display = '';
    });
    pageHeaders.forEach((el) => {
      el.style.display = '';
    });
    pages.forEach((page) => {
      page.style.height = '';
      page.style.padding = '';
      page.style.marginBottom = '';
    });
    studentGrids.forEach((grid) => {
      grid.style.alignContent = '';
    });

    throw new Error('Failed to generate PDF: ' + error.message);
  }
}

/**
 * Generate a sanitized filename for roster PDF export
 *
 * @function generateRosterFilename
 * @param {string} className - Name of the class (will be sanitized)
 * @param {Date} [date=new Date()] - Date for the filename (defaults to today)
 * @returns {string} Formatted filename: {classname}_roster_{YYYY-MM-DD}.pdf
 *
 * @example
 * generateRosterFilename('Algebra II - Period 3');
 * // Returns: 'algebra_ii_period_3_roster_2026-01-07.pdf'
 */
export function generateRosterFilename(className, date = new Date()) {
  const dateStr = date.toISOString().split('T')[0]; // YYYY-MM-DD
  const cleanClassName = className
    .replace(/[^a-z0-9]/gi, '_')
    .replace(/_+/g, '_')
    .toLowerCase();

  return `${cleanClassName}_roster_${dateStr}.pdf`;
}
