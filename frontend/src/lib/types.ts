export type StaffRole = 'admin' | 'counselor'

export type GuidanceStatus = 'under_assessment' | 'for_counseling' | 'cleared' | 'for_recommendation'

export type SessionType = 'routine' | 'crisis' | 'academic'

export type ViolationType =
  | 'vape'
  | 'cigarettes'
  | 'alcohol'
  | 'illegal_drugs'
  | 'deadly_weapons'
  | 'bullying'
  | 'cheating'
  | 'physical_abuse'
  | 'frequent_absences'
  | 'behavioral_concerns'
  | 'other'

export type SanctionType =
  | 'student_conference'
  | 'parent_conference'
  | 'suspension_1_day'
  | 'suspension_2_days'
  | 'suspension_3_days'
  | 'suspension_4_days'
  | 'suspension_5_days'
  | 'transfer_out'
  | 'other'

export type SanctionProgress = 'pending' | 'ongoing' | 'completed'

export type PlanStatus = 'active' | 'met' | 'dropped'

export type DocumentType = 'call_slip' | 'waiver' | 'case_file' | 'good_moral_certificate' | 'incident_report' | 'other'

export type IncidentReportValues = Record<string, string | string[]>

export type IncidentReportField = { key: string; label: string } & (
  | { kind: 'text' | 'date' | 'textarea' }
  | { kind: 'checklist'; options: { value: string; label: string }[] }
)

export interface IncidentReportDraft {
  schemaVersion: number
  sections: { title: string; fields: IncidentReportField[] }[]
  values: IncidentReportValues
}

export type StudentSex = 'male' | 'female'

export interface Profile {
  id: string
  full_name: string
  role: StaffRole
}

export interface SchoolSettings {
  school_name: string
  office_name: string
}

export interface StudentNameParts {
  last_name: string
  first_name: string
  middle_name: string | null
}

export interface Student {
  id: string
  full_name: string
  last_name?: string | null
  first_name?: string | null
  middle_name?: string | null
  grade_level: string
  section: string
  class_adviser: string | null
  sex: StudentSex | null
  age: number | null
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  emergency_contact_relationship: string | null
  status: GuidanceStatus
  created_at: string
  updated_at: string
}

export interface StudentInput extends Partial<StudentNameParts> {
  full_name: string
  grade_level: string
  section: string
  class_adviser: string | null
  sex: StudentSex
  age: number | null
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  emergency_contact_relationship: string | null
}

export interface CaseNote {
  id: string
  title: string
  violations: ViolationType[]
  sanctions: SanctionType[]
  narrative: string | null
  perpetrator: string | null
  victim: string | null
  additional_notes: string | null
  sanction_remarks: string | null
  sanction_progress: SanctionProgress
  occurred_on: string | null
  created_at: string
  updated_at: string
}

export interface CaseMark {
  id: string
  student_id: string
  title: string
  violations: ViolationType[]
  sanctions: SanctionType[]
  sanction_progress: SanctionProgress
  occurred_on: string | null
  created_at: string
}

export interface ActionPlan {
  id: string
  goal: string
  status: PlanStatus
  target_date: string | null
  created_at: string
}

export interface SessionLog {
  id: string
  session_date: string
  session_type: SessionType
  notes: string
  created_at: string
  counselor_name: string | null
}

export interface StatusEvent {
  id: string
  from_status: GuidanceStatus | null
  to_status: GuidanceStatus
  description: string | null
  created_at: string
  actor_name: string | null
}

export interface GuidanceDocument {
  id: string
  case_history_id: string | null
  doc_type: DocumentType
  title: string
  description: string | null
  storage_path: string
  created_at: string
}

export interface LinkedFile {
  storage_path: string
  title: string
}

export interface CallSlip {
  id: string
  scheduled_at: string
  guardian_name: string
  reason: string
  document_id: string | null
  created_at: string
  document: LinkedFile | null
}

export interface WaiverRecord {
  id: string
  guardian_name: string
  purpose: string
  document_id: string | null
  created_at: string
  document: LinkedFile | null
}

export interface AlertRow {
  id: string
  student_id: string
  message: string
  created_at: string
  acknowledged_at: string | null
  student_name: string
  grade_level: string
  section: string
}

export interface StudentDetail {
  cases: CaseNote[]
  plans: ActionPlan[]
  sessions: SessionLog[]
  documents: GuidanceDocument[]
  events: StatusEvent[]
  callSlips: CallSlip[]
  waivers: WaiverRecord[]
}
