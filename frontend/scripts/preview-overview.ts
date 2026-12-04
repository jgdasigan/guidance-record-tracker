import { writeFileSync } from 'node:fs'
import { renderOverviewReport, type OverviewReport } from '../src/pdf/overview.tsx'

const base: OverviewReport = {
  schoolName: 'Sample National High School',
  officeName: 'Guidance and Counseling Office',
  preparedBy: 'Ana Reyes',
  issuedAt: new Date('2026-11-28T15:00:00'),
  year: '2026-2027',
  grade: 'All grades',
  sex: 'All',
  section: 'All sections',
  status: 'All statuses',
  caseViolations: 'All case violations',
  studentCount: 1,
  withCase: 1,
  withSanction: 0,
  statuses: [
    { key: 'under_assessment', label: 'Under Assessment', count: 0, percent: 0 },
    { key: 'for_counseling', label: 'For Counseling', count: 1, percent: 100 },
    { key: 'cleared', label: 'Cleared', count: 0, percent: 0 },
    { key: 'for_recommendation', label: 'For Recommendation', count: 0, percent: 0 },
  ],
  grades: [{ key: '7', label: 'Grade 7', count: 1, percent: 100 }],
  sections: [],
  violations: [{ key: 'other', label: 'Other violation', count: 2, percent: 100 }],
}

const full: OverviewReport = {
  ...base,
  studentCount: 20,
  withCase: 12,
  withSanction: 7,
  statuses: [
    { key: 'under_assessment', label: 'Under Assessment', count: 4, percent: 20 },
    { key: 'for_counseling', label: 'For Counseling', count: 8, percent: 40 },
    { key: 'cleared', label: 'Cleared', count: 6, percent: 30 },
    { key: 'for_recommendation', label: 'For Recommendation', count: 2, percent: 10 },
  ],
  grades: [
    { key: '7', label: 'Grade 7', count: 6, percent: 30 },
    { key: '8', label: 'Grade 8', count: 5, percent: 25 },
    { key: '9', label: 'Grade 9', count: 4, percent: 20 },
    { key: '10', label: 'Grade 10', count: 3, percent: 15 },
    { key: '11', label: 'Grade 11', count: 2, percent: 10 },
  ],
  violations: [
    { key: 'bullying', label: 'Bullying', count: 6, percent: 40 },
    { key: 'deadly_weapons', label: 'Bringing deadly weapons', count: 2, percent: 13.3 },
    { key: 'cheating', label: 'Cheating', count: 4, percent: 26.7 },
    { key: 'frequent_absences', label: 'Frequent absences', count: 3, percent: 20 },
  ],
}

for (const [name, data] of [['sparse', base], ['full', full]] as const) {
  const blob = await renderOverviewReport(data)
  writeFileSync(new URL(`./preview-${name}.pdf`, import.meta.url), Buffer.from(await blob.arrayBuffer()))
}
