import { formatDateOnly, formatTimestamp } from './format.ts'
import { DOCUMENT_TYPES, PLAN_STATUSES, SANCTION_PROGRESS_OPTIONS, SESSION_TYPES, STATUS_OPTIONS, VIOLATION_OPTIONS, optionLabel, statusLabel } from './labels.ts'
import type { AlertRow, Student, StudentDetail } from './types.ts'

interface GiaLink {
  label: string
  to: string
}

export interface GiaAnswer {
  title?: string
  text?: string
  items?: string[]
  links?: GiaLink[]
  studentId?: string
}

interface GiaContext {
  students: Student[]
  openAlerts: AlertRow[]
  activeStudentId?: string
  previousStudentId?: string
  loadDetail: (studentId: string) => Promise<StudentDetail>
}

const recentLimit = 5
const rosterLink = { label: 'Open student roster', to: '/students' }
const alertsLink = { label: 'Open Alerts', to: '/alerts' }
const currentStudentReferences = new Set(['student', 'the student', 'this student', 'current student', 'the current student', 'this record', 'current record', 'them', 'him', 'her'])
const lookupPrefix = /^(?:please )?(?:(?:find|look up|search for|open)\s+(?:the\s+)?(?:student\s+|record (?:for|of)\s+)?|(?:student|record)\s+)(.*)$/
const help: GiaAnswer = {
  text: 'I can summarize the roster or a student record, check open alerts, and list recent cases, action plans, sessions, or documents. Try “Summarize this student” on a record or “Find student” followed by a name.',
  links: [rosterLink, alertsLink],
}

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function studentPath(student: Student) {
  return `/students/${encodeURIComponent(student.id)}`
}

function studentLink(student: Student, label = 'Open student record'): GiaLink {
  return { label, to: studentPath(student) }
}

function findStudents(query: string, subject: string | undefined, students: Student[]): Student[] {
  const phrase = ` ${query} `
  const named = students.filter((student) => {
    const name = normalize(student.full_name)
    return name && (phrase.includes(` ${name} `) || phrase.includes(` ${name}s `))
  })
  if (named.length || !subject || currentStudentReferences.has(subject)) return named
  return students.filter((student) => normalize(student.full_name).includes(subject))
}

function summarizeRoster(students: Student[]): GiaAnswer {
  return {
    title: 'Student roster summary',
    text: `${students.length} ${students.length === 1 ? 'student' : 'students'} in the roster.`,
    items: STATUS_OPTIONS.map(({ value, label }) => `${label}: ${students.filter((student) => student.status === value).length}`),
    links: [rosterLink, { label: 'Open Dashboard', to: '/dashboard' }],
  }
}

function summarizeAlerts(alerts: AlertRow[], student?: Student): GiaAnswer {
  const matching = student ? alerts.filter((alert) => alert.student_id === student.id) : alerts
  return {
    title: student ? `${student.full_name} · Open alerts` : 'School-wide open alerts',
    text: matching.length ? `${matching.length} open ${matching.length === 1 ? 'alert' : 'alerts'}.` : 'No open alerts found.',
    items: matching.slice(0, recentLimit).map((alert) => `${student ? '' : `${alert.student_name}: `}${alert.message}`),
    links: student ? [studentLink(student), alertsLink] : [alertsLink],
    studentId: student?.id,
  }
}

function recordList(title: string, items: string[], empty: string) {
  return { title, text: items.length ? `Showing ${Math.min(items.length, recentLimit)} of ${items.length}.` : empty, items: items.slice(0, recentLimit) }
}

export async function answerGiaQuestion(question: string, context: GiaContext): Promise<GiaAnswer> {
  const query = normalize(question)
  const lookingUp = /^(?:please )?(?:find|look up|search for|open student|open record)\b/.test(query)
  const subject = (lookingUp ? query.match(lookupPrefix)?.[1] : undefined)
    ?? query.match(/\b(?:for|about|of|named|called) (.+)$/)?.[1]
  const mentionsPrevious = /\b(?:their|his|her|them|him)\b/.test(query)
  const hasContextSubject = subject
    ? currentStudentReferences.has(subject)
    : mentionsPrevious || /\b(?:this student|current student|this record|current record)\b/.test(query)
  const wantsAlerts = /\balerts?\b/.test(query)
  if (wantsAlerts && /\bschool wide\b/.test(query)) return summarizeAlerts(context.openAlerts)
  if (/\b(?:student roster|the roster|how many students|student count|all students)\b/.test(query) && !lookingUp && !wantsAlerts) {
    return summarizeRoster(context.students)
  }

  const candidates = findStudents(query, subject, context.students)
  if (wantsAlerts && !subject && !candidates.length && !hasContextSubject) return summarizeAlerts(context.openAlerts)
  if (candidates.length > 1) {
    return {
      text: 'More than one student matches. Open the intended record, then ask about this student.',
      links: candidates.slice(0, recentLimit).map((student) => studentLink(student, `${student.full_name} · ${student.grade_level} / ${student.section}`)),
    }
  }
  const namedStudent = candidates[0]
  if (!namedStudent && subject && !hasContextSubject) {
    return { text: 'I couldn’t match that student in the roster. Try their full name or open their record first.', links: [rosterLink] }
  }
  if (lookingUp && !namedStudent && !hasContextSubject) {
    return { text: 'Enter the student’s name, for example “Find student [full name]”.', links: [rosterLink] }
  }
  const contextId = mentionsPrevious
    ? context.previousStudentId ?? context.activeStudentId
    : context.activeStudentId ?? context.previousStudentId
  const student = namedStudent ?? context.students.find((item) => item.id === contextId)
  const wantsCases = /\bcases?\b|\bincidents?\b|\bsanctions?\b/.test(query)
  const wantsPlans = /\bplans?\b|\bfollow ups?\b/.test(query)
  const wantsSessions = /\bsessions?\b/.test(query)
  const wantsDocuments = /\b(?:documents?|pdfs?|files?|call slips?|waivers?|good moral(?: certificate)?)\b/.test(query)
  const wantsSummary = /\b(?:summary|summariz\w*|status)\b/.test(query) || (namedStudent != null && normalize(namedStudent.full_name) === query)
  if (!(lookingUp || wantsSummary || wantsAlerts || wantsCases || wantsPlans || wantsSessions || wantsDocuments)) return help
  if (!student) {
    return { text: 'Open a student record or add a student’s name to your question so I know whose record to look up.', links: [rosterLink] }
  }

  const title = student.full_name
  const source = { studentId: student.id, links: [studentLink(student)] }
  const recordItems = [`Grade and section: ${student.grade_level} / ${student.section}`, `Guidance status: ${statusLabel(student.status)}`]
  if (wantsAlerts) return summarizeAlerts(context.openAlerts, student)
  const formRoutes = [
    { pattern: /\bcall slips?\b/, label: 'Open call slip', suffix: 'call-slip' },
    { pattern: /\bwaivers?\b/, label: 'Open waiver', suffix: 'waiver' },
    { pattern: /\bgood moral\b/, label: 'Open Good Moral Certificate', suffix: 'good-moral' },
  ]
  const form = formRoutes.find(({ pattern }) => pattern.test(query))
  if (form && /\b(?:open|create|make|generate|where|how)\b/.test(query)) {
    return { ...source, title, text: 'Use the form in the student’s record.', links: [...source.links, { label: form.label, to: `${studentPath(student)}/${form.suffix}` }] }
  }
  if (form?.suffix === 'good-moral') {
    return {
      ...source,
      title,
      text: 'The app can generate a Good Moral Certificate for a cleared student, but it does not track previously issued certificates.',
      links: [...source.links, { label: form.label, to: `${studentPath(student)}/${form.suffix}` }],
    }
  }
  if ((lookingUp || /\bstatus\b/.test(query)) && !(wantsCases || wantsPlans || wantsSessions || wantsDocuments)) {
    return { ...source, title, items: recordItems }
  }

  const detail = await context.loadDetail(student.id)
  if (wantsCases) {
    const cases = [...detail.cases].sort((a, b) => (b.occurred_on ?? b.created_at).localeCompare(a.occurred_on ?? a.created_at))
    return {
      ...source,
      ...recordList(`${title} · Recent cases`, cases.map((entry) => [
        `${formatDateOnly(entry.occurred_on ?? entry.created_at)} — ${entry.title}`,
        ...entry.violations.map((violation) => optionLabel(VIOLATION_OPTIONS, violation)),
        optionLabel(SANCTION_PROGRESS_OPTIONS, entry.sanction_progress),
      ].join(' · ')), 'No cases are recorded for this student.'),
    }
  }
  if (wantsPlans) {
    return {
      ...source,
      ...recordList(`${title} · Action plans`, detail.plans.map((plan) => `${plan.goal} · ${optionLabel(PLAN_STATUSES, plan.status)}${plan.target_date ? ` · Due ${formatDateOnly(plan.target_date)}` : ''}`), 'No action plans are recorded for this student.'),
    }
  }
  if (wantsSessions) {
    return {
      ...source,
      ...recordList(`${title} · Sessions`, detail.sessions.map((session) => `${formatDateOnly(session.session_date)} — ${optionLabel(SESSION_TYPES, session.session_type)}`), 'No sessions are recorded for this student.'),
    }
  }
  if (wantsDocuments) {
    const items = form?.suffix === 'call-slip'
      ? detail.callSlips.map((slip) => `Call slip scheduled for ${formatTimestamp(slip.scheduled_at)}`)
      : form?.suffix === 'waiver'
        ? detail.waivers.map((waiver) => `Waiver recorded ${formatDateOnly(waiver.created_at)}`)
        : detail.documents.map((document) => `${document.title} · ${optionLabel(DOCUMENT_TYPES, document.doc_type)}`)
    return {
      ...source,
      ...recordList(`${title} · Documents`, items, 'No matching documents are recorded for this student.'),
      links: form ? [...source.links, { label: form.label, to: `${studentPath(student)}/${form.suffix}` }] : source.links,
    }
  }
  return {
    ...source,
    title: `${title} · Student summary`,
    items: [
      ...recordItems,
      `Cases: ${detail.cases.length}`,
      `Active action plans: ${detail.plans.filter((plan) => plan.status === 'active').length}`,
      `Sessions: ${detail.sessions.length}`,
      `Documents: ${detail.documents.length}`,
      `Open alerts: ${context.openAlerts.filter((alert) => alert.student_id === student.id).length}`,
    ],
  }
}
