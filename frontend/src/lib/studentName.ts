import type { Student, StudentNameParts } from './types.ts'

const MIDDLE_INITIAL = /^\p{L}\.?$/u

export function formatStudentName({ last_name, first_name, middle_name }: StudentNameParts): string {
  return [last_name, first_name, middle_name].filter(Boolean).join(', ')
}

export function parseRosterName(value: string): StudentNameParts | null {
  const [last, given, middle, ...extra] = value.split(',').map((part) => part.trim().replace(/\s+/g, ' '))
  if (!last || !given || extra.length) return null
  if (middle !== undefined) return { last_name: last, first_name: given, middle_name: middle || null }

  // Some workbooks omit the second comma. Only an initial gives us a clear boundary.
  const words = given.split(' ')
  const initial = words.at(-1)
  if (words.length > 1 && initial && MIDDLE_INITIAL.test(initial)) {
    return { last_name: last, first_name: words.slice(0, -1).join(' '), middle_name: initial }
  }
  return { last_name: last, first_name: given, middle_name: null }
}

export function rosterDisplayName(value: string): string {
  const parts = parseRosterName(value)
  return parts ? formatStudentName(parts) : value
}

export function studentNameParts(student: Pick<Student, 'full_name' | keyof StudentNameParts>): StudentNameParts {
  if (student.last_name && student.first_name) {
    return { last_name: student.last_name, first_name: student.first_name, middle_name: student.middle_name ?? null }
  }
  const imported = parseRosterName(student.full_name)
  if (imported) return imported

  // Older manual entries have no delimiters. Keep the existing best-effort split for editing them.
  const words = student.full_name.trim().split(/\s+/).filter(Boolean)
  const last = words.pop() ?? ''
  const middle = words.at(-1)
  const initial = middle && MIDDLE_INITIAL.test(middle) ? words.pop() : null
  return { last_name: last, first_name: words.join(' '), middle_name: initial ?? null }
}
