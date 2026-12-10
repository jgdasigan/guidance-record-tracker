import { formatClassSection } from './format.ts'
import { VIOLATION_OPTIONS } from './labels.ts'
import type { CaseMark, GuidanceStatus, Student, StudentSex } from './types.ts'

export type CaseFilter = 'all' | 'case' | 'sanction' | 'none'
export type SexFilter = 'all' | StudentSex

export interface CaseIndex {
  byStudent: Map<string, CaseMark[]>
}

export interface Share {
  key: string
  label: string
  count: number
  percent: number
}

// Philippine school year runs June through May, so a record added in
// September 2026 belongs to 2026-2027.
export function schoolYearOf(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  const start = date.getMonth() >= 5 ? date.getFullYear() : date.getFullYear() - 1
  return `${start}-${start + 1}`
}

export function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`
}

export function caseSchoolYear(mark: Pick<CaseMark, 'occurred_on' | 'created_at'>): string {
  return schoolYearOf(mark.occurred_on ? `${mark.occurred_on}T00:00:00` : mark.created_at)
}

export function indexCases(marks: CaseMark[]): CaseIndex {
  const byStudent = new Map<string, CaseMark[]>()
  for (const mark of marks) {
    byStudent.set(mark.student_id, [...(byStudent.get(mark.student_id) ?? []), mark])
  }
  return { byStudent }
}

export function marksInYear(index: CaseIndex, studentId: string, year: string): CaseMark[] {
  const marks = index.byStudent.get(studentId) ?? []
  if (year === 'all') return marks
  return marks.filter((mark) => caseSchoolYear(mark) === year)
}

export function matchesCase(
  studentId: string,
  filter: CaseFilter,
  index: CaseIndex,
  year = 'all',
): boolean {
  if (filter === 'all') return true
  const marks = marksInYear(index, studentId, year)
  const hasCase = marks.length > 0
  const hasSanction = marks.some((mark) => mark.sanctions.length > 0)
  if (filter === 'case') return hasCase
  if (filter === 'sanction') return hasSanction
  return !hasCase && !hasSanction
}

export function filterStudents(
  students: Student[],
  index: CaseIndex,
  filters: {
    year: string
    grade: string
    sex: SexFilter
    section: string
    caseHistory: CaseFilter
  },
): Student[] {
  // A student added this year has no case yet. Keep them on the roster so the
  // grade chart does not collapse to the grades that already have cases.
  // The school year still decides which cases count for the case-history filter.
  const sectionFilter = formatClassSection(filters.section)
  return students.filter((student) => {
    if (filters.grade !== 'all' && student.grade_level !== filters.grade) return false
    if (filters.sex !== 'all' && student.sex !== filters.sex) return false
    if (sectionFilter !== 'all' && formatClassSection(student.section) !== sectionFilter) return false
    return matchesCase(student.id, filters.caseHistory, index, filters.year)
  })
}

export function shareFromCounts(counts: Array<{ key: string; label: string; count: number }>): Share[] {
  const total = counts.reduce((sum, item) => sum + item.count, 0)
  return counts.map((item) => ({
    key: item.key,
    label: item.label,
    count: item.count,
    percent: total === 0 ? 0 : (item.count / total) * 100,
  }))
}

export function gradeSort(a: string, b: string): number {
  const left = Number(a)
  const right = Number(b)
  if (Number.isFinite(left) && Number.isFinite(right) && String(left) === a && String(right) === b) {
    return left - right
  }
  return a.localeCompare(b, undefined, { numeric: true })
}

export function statusShares(
  students: Student[],
  statuses: Array<{ value: GuidanceStatus; label: string }>,
): Share[] {
  return shareFromCounts(statuses.map((status) => ({
    key: status.value,
    label: status.label,
    count: students.filter((student) => student.status === status.value).length,
  })))
}

export function gradeShares(students: Student[]): Share[] {
  const grades = [...new Set(students.map((student) => student.grade_level))].sort(gradeSort)
  return shareFromCounts(grades.map((grade) => ({
    key: grade,
    label: `Grade ${grade}`,
    count: students.filter((student) => student.grade_level === grade).length,
  })))
}

export function sectionShares(students: Student[]): Share[] {
  const counts = new Map<string, number>()
  for (const student of students) {
    const section = formatClassSection(student.section)
    counts.set(section, (counts.get(section) ?? 0) + 1)
  }
  const sections = [...counts].sort(([first], [second]) => first.localeCompare(second))
  return shareFromCounts(sections.map(([label, count]) => ({ key: label, label, count })))
}

export function violationShares(
  marks: CaseMark[],
  students: Student[],
  year: string,
): Share[] {
  const studentIds = new Set(students.map((student) => student.id))
  const counts = new Map<string, number>()
  for (const mark of marks) {
    if (!studentIds.has(mark.student_id)) continue
    if (year !== 'all' && caseSchoolYear(mark) !== year) continue
    for (const violation of mark.violations) {
      counts.set(violation, (counts.get(violation) ?? 0) + 1)
    }
  }
  return shareFromCounts(VIOLATION_OPTIONS.map((option) => ({
    key: option.value,
    label: option.label,
    count: counts.get(option.value) ?? 0,
  }))).filter((row) => row.count > 0)
}
