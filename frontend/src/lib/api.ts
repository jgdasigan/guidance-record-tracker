import { recordsRequest } from './aws.ts'
import { assertUploadSize } from './files.ts'
import type {
  AlertRow,
  CaseMark,
  DocumentType,
  GuidanceStatus,
  IncidentReportDraft,
  PlanStatus,
  Profile,
  SanctionProgress,
  SanctionType,
  SchoolSettings,
  SessionType,
  Student,
  StudentDetail,
  StudentInput,
  ViolationType,
} from './types.ts'

function withRecordsVersionMessage<Result>(request: Promise<Result>, feature: string): Promise<Result> {
  return request.catch((error: unknown) => {
    if (error instanceof Error && error.message === 'Unknown action.') {
      throw new Error(`The records service needs an update before it can ${feature}.`, { cause: error })
    }
    throw error
  })
}

export type GiaAnalysisFocus = 'overview' | 'cases' | 'plans' | 'sessions' | 'documents' | 'alerts' | 'status'
export type GiaAnalysisInput = { focus: GiaAnalysisFocus; metrics: Record<string, number> } & (
  { scope: 'roster' } | { scope: 'record'; status: GuidanceStatus }
)

export function analyzeGia(input: GiaAnalysisInput, signal?: AbortSignal): Promise<{ text: string }> {
  return withRecordsVersionMessage(recordsRequest('analyzeGia', { input }, signal), 'run Gia analysis')
}

export type NarrativeTarget = 'narrative' | 'what_happened' | 'how_happened' | 'people_present' | 'plan_goal' | 'session_notes'

export type NarrativeDraftMode = 'generate' | 'rephrase'
type NarrativeDraftInput = { target: NarrativeTarget; notes: string } & (
  | { mode: 'generate'; caseContext?: string; violations: ViolationType[] }
  | { mode: 'rephrase' }
)

export function draftGuidanceNarrative(input: NarrativeDraftInput, signal: AbortSignal): Promise<{ text: string }> {
  return withRecordsVersionMessage(
    recordsRequest('draftGuidanceNarrative', { input }, signal),
    'generate AI drafts',
  )
}

interface Page<T> {
  items: T[]
  cursor?: string
}

async function fetchList<T>(action: 'fetchStudents' | 'fetchCaseMarks' | 'fetchAlerts'): Promise<T[]> {
  const items: T[] = []
  const seenCursors = new Set<string>()
  let cursor: string | undefined
  do {
    const page: Page<T> = await recordsRequest(action, { cursor })
    items.push(...page.items)
    cursor = page.cursor
    if (cursor) {
      if (seenCursors.has(cursor)) throw new Error('Could not load all records. Try again.')
      seenCursors.add(cursor)
    }
  } while (cursor)
  return items
}

export function fetchProfile(): Promise<Profile | null> {
  return recordsRequest('fetchProfile')
}

export function fetchSchool(): Promise<SchoolSettings | null> {
  return recordsRequest('fetchSchool')
}

export function saveSchool(settings: SchoolSettings): Promise<void> {
  return recordsRequest('saveSchool', { settings })
}

export async function fetchStudents(): Promise<Student[]> {
  const students = await fetchList<Student>('fetchStudents')
  return students.sort((left, right) => left.full_name.localeCompare(right.full_name))
}

export function fetchCaseMarks(): Promise<CaseMark[]> {
  return fetchList('fetchCaseMarks')
}

export async function fetchAlerts(): Promise<AlertRow[]> {
  const alerts = await fetchList<AlertRow>('fetchAlerts')
  return alerts.sort((left, right) => right.created_at.localeCompare(left.created_at))
}

export function acknowledgeAlert(studentId: string, alertId: string): Promise<void> {
  return recordsRequest('acknowledgeAlert', { studentId, alertId })
}

export function createStudent(input: StudentInput, _createdBy: string): Promise<string> {
  return recordsRequest('createStudent', { input, id: crypto.randomUUID() })
}

const STUDENT_BATCH_SIZE = 25
const pendingStudentIds = new Map<string, string>()

export function clearPendingStudentImports(): void {
  pendingStudentIds.clear()
}

export async function createStudents(inputs: StudentInput[], _createdBy: string): Promise<void> {
  const occurrences = new Map<string, number>()
  const students = inputs.map((input) => {
    // A roster preview may omit rows already committed when the user retries.
    const fingerprint = JSON.stringify([
      input.full_name, input.grade_level, input.section, input.sex, input.age,
      input.emergency_contact_name, input.emergency_contact_phone, input.emergency_contact_relationship,
    ])
    const occurrence = (occurrences.get(fingerprint) ?? 0) + 1
    occurrences.set(fingerprint, occurrence)
    const key = `${occurrence}:${fingerprint}`
    const id = pendingStudentIds.get(key) ?? crypto.randomUUID()
    pendingStudentIds.set(key, id)
    return { key, input, id }
  })

  for (let offset = 0; offset < students.length; offset += STUDENT_BATCH_SIZE) {
    const batch = students.slice(offset, offset + STUDENT_BATCH_SIZE)
    await recordsRequest('createStudents', {
      students: batch.map(({ input, id }) => ({ input, id })),
    })
  }
  for (const { key, id } of students) {
    if (pendingStudentIds.get(key) === id) pendingStudentIds.delete(key)
  }
}

export async function deleteStudent(studentId: string): Promise<void> {
  const maxSteps = 25
  for (let step = 0; step < maxSteps; step += 1) {
    const { done } = await recordsRequest<{ done: boolean }>('deleteStudent', { studentId })
    if (done) return
  }
  throw new Error('Student deletion is still in progress. Try deleting this student again to continue.')
}

export function updateStudent(studentId: string, input: StudentInput): Promise<void> {
  return recordsRequest('updateStudent', { studentId, input })
}

export function updateStudentStatus(studentId: string, status: GuidanceStatus, description: string): Promise<void> {
  return recordsRequest('updateStudentStatus', { studentId, status, description })
}

export async function fetchStudentDetail(studentId: string, signal?: AbortSignal): Promise<StudentDetail> {
  type Cursors = Partial<Record<keyof StudentDetail, string>>
  type DetailPage = StudentDetail & { cursors?: Cursors }
  const pages: DetailPage[] = []
  let cursors: Cursors | undefined
  do {
    const page: DetailPage = await recordsRequest('fetchStudentDetail', { studentId, cursors }, signal)
    pages.push(page)
    if (JSON.stringify(page.cursors) === JSON.stringify(cursors) && Object.keys(cursors ?? {}).length) {
      throw new Error('Could not load the complete student history. Try again.')
    }
    cursors = page.cursors
  } while (cursors && Object.keys(cursors).length)

  function recent<Item extends { created_at: string }>(
    rows: (page: StudentDetail) => Item[],
    timestamp = (item: Item) => item.created_at,
  ): Item[] {
    return pages.flatMap(rows).sort((left, right) => Date.parse(timestamp(right)) - Date.parse(timestamp(left)))
  }

  return {
    cases: recent((page) => page.cases),
    plans: recent((page) => page.plans),
    sessions: recent((page) => page.sessions, (item) => item.session_date),
    events: recent((page) => page.events),
    documents: recent((page) => page.documents),
    callSlips: recent((page) => page.callSlips, (item) => item.scheduled_at),
    waivers: recent((page) => page.waivers),
  }
}

export function fetchIncidentReportDraft(studentId: string, caseId: string | null, signal?: AbortSignal): Promise<IncidentReportDraft> {
  return withRecordsVersionMessage(
    recordsRequest('fetchIncidentReportDraft', { studentId, caseId }, signal),
    'generate Incident Report previews',
  )
}

interface CaseInput {
  title: string
  violations: ViolationType[]
  sanctions: SanctionType[]
  narrative: string
  perpetrator: string | null
  victim: string | null
  additionalNotes: string | null
  sanctionRemarks: string | null
  sanctionProgress: SanctionProgress
  occurredOn: string | null
}

interface PlanInput {
  goal: string
  targetDate: string | null
}

interface SessionInput {
  sessionDate: string
  sessionType: SessionType
  notes: string
}

interface DocumentInput {
  title: string
  docType: DocumentType
  description: string | null
}

interface CallSlipInput {
  scheduledAt: string
  guardianName: string
  reason: string
}

interface WaiverInput {
  guardianName: string
  purpose: string
}

export function createCase({ studentId, ...input }: CaseInput & { studentId: string }): Promise<string> {
  return recordsRequest('createCase', { studentId, id: crypto.randomUUID(), input })
}

export function updateCase(studentId: string, caseId: string, input: CaseInput): Promise<void> {
  return recordsRequest('updateCase', { studentId, caseId, input })
}

export function deleteCase(studentId: string, caseId: string): Promise<void> {
  return recordsRequest('deleteCase', { studentId, caseId })
}

export function createPlan({ studentId, ...input }: PlanInput & { studentId: string }): Promise<void> {
  return recordsRequest('createPlan', { studentId, id: crypto.randomUUID(), input })
}

export function updatePlan(studentId: string, planId: string, input: PlanInput & { status: PlanStatus }): Promise<void> {
  return recordsRequest('updatePlan', { studentId, planId, input })
}

export function updatePlanStatus(studentId: string, planId: string, status: PlanStatus): Promise<void> {
  return recordsRequest('updatePlanStatus', { studentId, planId, status })
}

export function deletePlan(studentId: string, planId: string): Promise<void> {
  return recordsRequest('deletePlan', { studentId, planId })
}

export function createSession({ studentId, ...input }: SessionInput & { studentId: string }): Promise<void> {
  return recordsRequest('createSession', { studentId, id: crypto.randomUUID(), input })
}

export function updateSession(studentId: string, sessionId: string, input: SessionInput): Promise<void> {
  return recordsRequest('updateSession', { studentId, sessionId, input })
}

export function deleteSession(studentId: string, sessionId: string): Promise<void> {
  return recordsRequest('deleteSession', { studentId, sessionId })
}

export function updateDocument(studentId: string, documentId: string, input: DocumentInput): Promise<void> {
  return recordsRequest('updateDocument', { studentId, documentId, input })
}

export function deleteStudentFile(studentId: string, documentId: string): Promise<void> {
  return recordsRequest('deleteStudentFile', { studentId, documentId })
}

export function insertCallSlip({
  studentId, ...input
}: CallSlipInput & { studentId: string; documentId: string | null }): Promise<string> {
  return recordsRequest('insertCallSlip', { studentId, id: crypto.randomUUID(), input })
}

export function updateCallSlip(
  studentId: string, slipId: string, input: CallSlipInput & { documentId?: string },
): Promise<void> {
  return recordsRequest('updateCallSlip', { studentId, slipId, input })
}

export function deleteCallSlip(studentId: string, slipId: string): Promise<void> {
  return recordsRequest('deleteCallSlip', { studentId, slipId })
}

export function insertWaiver({
  studentId, ...input
}: WaiverInput & { studentId: string; documentId: string | null }): Promise<string> {
  return recordsRequest('insertWaiver', { studentId, id: crypto.randomUUID(), input })
}

export function updateWaiver(
  studentId: string, waiverId: string, input: WaiverInput & { documentId?: string },
): Promise<void> {
  return recordsRequest('updateWaiver', { studentId, waiverId, input })
}

export function deleteWaiver(studentId: string, waiverId: string): Promise<void> {
  return recordsRequest('deleteWaiver', { studentId, waiverId })
}

interface PendingUpload {
  id: string
  staged: boolean
}

const pendingUploads = new WeakMap<Blob, Map<string, PendingUpload>>()

export async function uploadStudentFile({
  studentId, file, ...metadata
}: DocumentInput & { studentId: string; file: Blob; extension: string; caseHistoryId: string | null }): Promise<string> {
  const attachment = file instanceof File
    ? file
    : new File([file], `document.${metadata.extension}`, { type: file.type })
  assertUploadSize(attachment)

  const key = JSON.stringify([studentId, metadata])
  const uploads = pendingUploads.get(file) ?? new Map<string, PendingUpload>()
  pendingUploads.set(file, uploads)
  const upload = uploads.get(key) ?? { id: crypto.randomUUID(), staged: false }
  uploads.set(key, upload)
  // A retry can finalize the same staged file if its first API response was lost.
  if (!upload.staged) {
    const { url, fields } = await recordsRequest<{ url: string; fields: Record<string, string> }>('beginUpload', {
      studentId,
      documentId: upload.id,
      input: { ...metadata, size: attachment.size },
    }).catch((error: unknown) => {
      if ((metadata.docType === 'good_moral_certificate' || metadata.docType === 'incident_report')
        && error instanceof Error && error.message === 'Invalid document type.') {
        throw new Error('The records service needs an update before it can save this document type.', { cause: error })
      }
      throw error
    })
    const form = new FormData()
    for (const [name, value] of Object.entries(fields)) form.append(name, value)
    form.append('file', attachment)
    const response = await fetch(url, { method: 'POST', body: form }).catch(() => null)
    if (!response?.ok) throw new Error('Could not upload the attachment. Try again.')
    upload.staged = true
  }

  const documentId = await recordsRequest<string>('finishUpload', { studentId, documentId: upload.id })
  uploads.delete(key)
  return documentId
}

export async function signedDocumentUrls(paths: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(paths)]
  const maxPaths = 50
  const urls: Record<string, string> = {}
  for (let offset = 0; offset < unique.length; offset += maxPaths) {
    const batch = await recordsRequest<Record<string, string>>('signedDocumentUrls', {
      paths: unique.slice(offset, offset + maxPaths),
    })
    Object.assign(urls, batch)
  }
  return urls
}
