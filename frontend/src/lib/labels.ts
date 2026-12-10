import type {
  DocumentType,
  GuidanceStatus,
  PlanStatus,
  SanctionProgress,
  SanctionType,
  SessionType,
  StaffRole,
  StudentSex,
  ViolationType,
} from './types.ts'

export const STATUS_OPTIONS: { value: GuidanceStatus; label: string; hint: string }[] = [
  {
    value: 'under_assessment',
    label: 'Under Assessment',
    hint: 'The incident is being reviewed and the next action has not been decided.',
  },
  {
    value: 'for_counseling',
    label: 'For Counseling',
    hint: 'The student needs active counseling or scheduled follow-ups.',
  },
  {
    value: 'cleared',
    label: 'Cleared',
    hint: 'The guidance case is resolved and no further action is required.',
  },
  {
    value: 'for_recommendation',
    label: 'For Recommendation',
    hint: 'The case requires a recommendation or action by another school authority.',
  },
]

export const STATUS_RANK: Record<GuidanceStatus, number> = {
  under_assessment: 0,
  for_counseling: 1,
  for_recommendation: 2,
  cleared: 3,
}

const STATUS_LABELS = Object.fromEntries(
  STATUS_OPTIONS.map((option) => [option.value, option.label]),
) as Record<GuidanceStatus, string>

export const SEX_OPTIONS: { value: StudentSex; label: string }[] = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
]

export function sexLabel(sex: StudentSex | null): string {
  return SEX_OPTIONS.find((option) => option.value === sex)?.label ?? 'Not recorded'
}

export function statusLabel(status: GuidanceStatus): string {
  return STATUS_LABELS[status]
}

export function statusHint(status: GuidanceStatus): string {
  return STATUS_OPTIONS.find((option) => option.value === status)?.hint ?? ''
}

export const SESSION_TYPES: { value: SessionType; label: string }[] = [
  { value: 'routine', label: 'Routine' },
  { value: 'crisis', label: 'Crisis' },
  { value: 'academic', label: 'Academic' },
]

export const VIOLATION_OPTIONS: { value: ViolationType; label: string }[] = [
  { value: 'vape', label: 'Bringing a vape' },
  { value: 'cigarettes', label: 'Bringing cigarettes' },
  { value: 'alcohol', label: 'Bringing alcohol' },
  { value: 'illegal_drugs', label: 'Bringing illegal drugs' },
  { value: 'deadly_weapons', label: 'Bringing deadly weapons' },
  { value: 'bullying', label: 'Bullying' },
  { value: 'cheating', label: 'Cheating' },
  { value: 'physical_abuse', label: 'Physical abuse' },
  { value: 'frequent_absences', label: 'Frequent absences' },
  { value: 'behavioral_concerns', label: 'Behavioral concerns' },
  { value: 'other', label: 'Other violation' },
]

export const SANCTION_OPTIONS: { value: SanctionType; label: string }[] = [
  { value: 'student_conference', label: 'Conference with the student only' },
  { value: 'parent_conference', label: 'Conference with the parents' },
  { value: 'suspension_1_day', label: 'Suspension for 1 day' },
  { value: 'suspension_2_days', label: 'Suspension for 2 days' },
  { value: 'suspension_3_days', label: 'Suspension for 3 days' },
  { value: 'suspension_4_days', label: 'Suspension for 4 days' },
  { value: 'suspension_5_days', label: 'Suspension for 5 days' },
  { value: 'transfer_out', label: 'Transfer out' },
  { value: 'other', label: 'Other sanction' },
]

export const SANCTION_PROGRESS_OPTIONS: { value: SanctionProgress; label: string }[] = [
  { value: 'pending', label: 'Pending decision' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'completed', label: 'Completed' },
]

export const PLAN_STATUSES: { value: PlanStatus; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'met', label: 'Met' },
  { value: 'dropped', label: 'Dropped' },
]

export const DOCUMENT_TYPES: { value: DocumentType; label: string }[] = [
  { value: 'call_slip', label: 'Call slip' },
  { value: 'waiver', label: 'Waiver' },
  { value: 'case_file', label: 'Case file' },
  { value: 'good_moral_certificate', label: 'Good Moral Certificate' },
  { value: 'incident_report', label: 'Incident Report' },
  { value: 'other', label: 'Other' },
]

export function optionLabel<T extends string>(
  options: { value: T; label: string }[],
  value: T,
): string {
  return options.find((option) => option.value === value)?.label ?? value
}

export function roleLabel(role: StaffRole): string {
  return role === 'admin' ? 'Administrator' : 'Counselor'
}
