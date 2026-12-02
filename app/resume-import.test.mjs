import test from 'node:test';
import assert from 'node:assert/strict';
import {parseResumeText, extractResumeHeader} from './public/resume-import.js';

// Shape of mammoth.extractRawText output for a Word resume: list items carry no bullet characters.
const wordText = `Jordan Avery

Springfield, MO | (555) 014-2273 | jordan.avery@example.com

Summary

Recent business analytics graduate.

Education

Midstate University, Springfield, MO

Bachelor of Science in Business Administration, Business Analytics | May 2026

GPA: 3.6, Dean's List for 5 semesters

Experience

Data Analyst Intern

Brightline Logistics, Springfield, MO | May 2025 - Aug 2025

Built a Tableau dashboard tracking on-time delivery for 14 routes

Merged 3 years of shipment data in SQL, cutting report prep from 6 hours to 1

Shift Lead

Corner Oven Bakery Cafe, Springfield, MO | Aug 2023 - May 2026

Led a team of 5 on evening shifts and trained 9 new hires

Statistics Tutor

Midstate University Learning Center, Springfield, MO | Jan 2024 - Dec 2024

Tutored 20+ students weekly in probability, regression and Excel

Projects

Campus Dining Demand Forecast | Spring 2026

Built a Python regression model forecasting daily meal counts with 12% error

Budget Tracker Web App | Fall 2025

Designed the SQL database for a 4-person student team project

Skills

Technical: SQL, Python, Tableau, Power BI, Excel

Professional: Stakeholder communication, process mapping, team leadership
`;

test('Word import keeps every job and project as its own entry', () => {
  const parsed = parseResumeText(wordText);
  assert.deepEqual(parsed.experience.map(entry => entry.role), ['Data Analyst Intern', 'Shift Lead', 'Statistics Tutor']);
  assert.deepEqual(parsed.experience[0], {
    role: 'Data Analyst Intern', organization: 'Brightline Logistics', location: 'Springfield, MO',
    dates: 'May 2025 - August 2025',
    tasks: 'Built a Tableau dashboard tracking on-time delivery for 14 routes\nMerged 3 years of shipment data in SQL, cutting report prep from 6 hours to 1'
  });
  assert.equal(parsed.experience[2].tasks, 'Tutored 20+ students weekly in probability, regression and Excel');
  assert.deepEqual(parsed.projects.map(entry => [entry.title, entry.dates]), [['Campus Dining Demand Forecast', 'Spring 2026'], ['Budget Tracker Web App', 'Fall 2025']]);
  assert.deepEqual(parsed.education[0], { school: 'Midstate University', location: 'Springfield, MO', qualification: 'Bachelor of Science in Business Administration, Business Analytics', dates: 'May 2026', notes: "GPA: 3.6, Dean's List for 5 semesters" });
  assert.equal(parsed.skills, 'Technical: SQL, Python, Tableau, Power BI, Excel\nProfessional: Stakeholder communication, process mapping, team leadership');
});

test('header keeps the opening parenthesis of a phone number', () => {
  assert.equal(extractResumeHeader('Jordan Avery\n(555) 014-2273 | j@example.com').header.phone, '(555) 014-2273');
  assert.equal(parseResumeText(wordText).header.phone, '(555) 014-2273');
});

test('PDF-style bullets and wrapped skill lines still import as before', () => {
  const parsed = parseResumeText('EXPERIENCE\nStore Cashier\nCorner Store\n• Counted the drawer\n• Helped customers\nSKILLS\n• Excel, SQL,\nand Tableau\n• Spanish');
  assert.equal(parsed.experience.length, 1);
  assert.equal(parsed.experience[0].tasks, 'Counted the drawer\nHelped customers');
  assert.equal(parsed.skills, 'Excel, SQL, and Tableau\nSpanish');
});
