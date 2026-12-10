import { utils, writeFile } from 'xlsx'
import { optionLabel, VIOLATION_OPTIONS } from './labels.ts'
import { caseSchoolYear, gradeSort } from './overview.ts'
import type { CaseMark, Student } from './types.ts'

interface YearEndRow {
  'Student name': string
  Case: string
  Status: 'Cleared' | 'For Recommendation'
}

export function downloadYearEndStudentList(
  students: Student[],
  marks: CaseMark[],
  year: string,
): void {
  if (year === 'all') throw new Error('Choose an academic year before downloading the student list.')

  const marksByStudent = new Map<string, CaseMark[]>()
  for (const mark of marks) {
    if (caseSchoolYear(mark) !== year) continue
    marksByStudent.set(mark.student_id, [...(marksByStudent.get(mark.student_id) ?? []), mark])
  }

  const handledStudents = students
    .filter((student) => marksByStudent.has(student.id))
    .sort((left, right) => (
      gradeSort(left.grade_level, right.grade_level)
      || left.full_name.localeCompare(right.full_name)
    ))

  if (handledStudents.length === 0) {
    throw new Error(`No guidance cases were recorded for academic year ${year}.`)
  }

  const workbook = utils.book_new()
  const grades = [...new Set(handledStudents.map((student) => student.grade_level))].sort(gradeSort)

  for (const grade of grades) {
    const rows: YearEndRow[] = handledStudents
      .filter((student) => student.grade_level === grade)
      .map((student) => ({
        'Student name': student.full_name,
        Case: violationSummary(marksByStudent.get(student.id) ?? []),
        Status: student.status === 'cleared' ? 'Cleared' : 'For Recommendation',
      }))
    const worksheet = utils.json_to_sheet(rows)
    worksheet['!cols'] = [{ wch: 32 }, { wch: 60 }, { wch: 22 }]
    utils.book_append_sheet(workbook, worksheet, safeSheetName(`Grade ${grade}`))
  }

  writeFile(workbook, `guidance-student-list-${year}.xlsx`)
}

function violationSummary(marks: CaseMark[]): string {
  const violations = [...new Set(marks.flatMap((mark) => mark.violations))]
  return violations.map((violation) => optionLabel(VIOLATION_OPTIONS, violation)).join(', ')
}

function safeSheetName(value: string): string {
  return value.replace(/[\\/?*[\]:]/g, '-').slice(0, 31)
}
