import { Fragment, useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.tsx'
import { DateInput } from '../components/DateInput.tsx'
import { LoadingStatus } from '../components/LoadingStatus.tsx'
import { Modal, useModal } from '../components/Modal.tsx'
import { StudentBreadcrumbs } from '../components/StudentBreadcrumbs.tsx'
import { useAnimatedDismiss } from '../components/useAnimatedDismiss.ts'
import { Banner, Field, FilePicker, OpenFileButton, SavedFiles, StatusPill, useEditWindow } from '../components/ui.tsx'
import { combineDraftFacts, NarrativeDraftButton } from '../components/NarrativeDraftButton.tsx'
import {
  createCase,
  createPlan,
  createSession,
  deleteCallSlip,
  deleteCase,
  deletePlan,
  deleteSession,
  deleteStudentFile,
  deleteWaiver,
  fetchStudentDetail,
  updateCallSlip,
  updateCase,
  updateDocument,
  updatePlan,
  updatePlanStatus,
  updateSession,
  updateStudent,
  updateStudentStatus,
  updateWaiver,
  uploadStudentFile,
} from '../lib/api.ts'
import { ATTACHABLE_ACCEPT, ATTACHABLE_EXTENSIONS } from '../lib/files.ts'
import {
  dateTimeLocalValue,
  formatClassAdviser,
  formatDateOnly,
  formatSchedule,
  formatTimestamp,
  messageFrom,
  NAME_PATTERN_SOURCE,
  optionalLetters,
  optionalText,
  parseOptionalAge,
  recorded,
  requiredLetters,
  requiredSex,
  requiredText,
  sanitizeLetters,
  todayInputValue,
} from '../lib/format.ts'
import {
  DOCUMENT_TYPES,
  optionLabel,
  PLAN_STATUSES,
  SANCTION_OPTIONS,
  SANCTION_PROGRESS_OPTIONS,
  SESSION_TYPES,
  SEX_OPTIONS,
  sexLabel,
  statusHint,
  statusLabel,
  STATUS_OPTIONS,
  VIOLATION_OPTIONS,
} from '../lib/labels.ts'
import { formatStudentName, studentNameParts } from '../lib/studentName.ts'
import { organizeStudentDocuments } from '../lib/studentDocuments.ts'
import { useOffice } from '../office/OfficeContext.tsx'
import type {
  ActionPlan,
  CallSlip,
  CaseNote,
  DocumentType,
  GuidanceDocument,
  GuidanceStatus,
  PlanStatus,
  SanctionProgress,
  SanctionType,
  SessionLog,
  SessionType,
  Student,
  StudentDetail,
  StudentInput,
  StudentSex,
  ViolationType,
  WaiverRecord,
} from '../lib/types.ts'

export function StudentRecord() {
  const { studentId = '' } = useParams()
  const { profile } = useAuth()
  const { students, loading, refresh, openAlerts } = useOffice()
  const student = students.find((item) => item.id === studentId) ?? null
  const [detail, setDetail] = useState<StudentDetail | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [statusOpen, setStatusOpen] = useState(false)

  const loadDetail = useCallback(async () => {
    try {
      setDetail(await fetchStudentDetail(studentId))
      setDetailError(null)
    } catch (caught) {
      setDetailError(messageFrom(caught))
    }
  }, [studentId])

  useEffect(() => {
    void loadDetail()
  }, [loadDetail])

  if (loading) return <LoadingStatus>Loading student records…</LoadingStatus>
  if (!student || !profile) {
    return (
      <div className="page">
        <p>This student is not in your records.</p>
        <Link to="/students">Back to students</Link>
      </div>
    )
  }

  const studentAlert = openAlerts.find((alert) => alert.student_id === student.id)

  return (
    <div className="page student-record">
      <StudentBreadcrumbs student={student} />
      <header className="page-header record-hero">
        <div className="record-identity">
          <span className="student-avatar" aria-hidden="true">
            <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M5 21v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1" />
            </svg>
          </span>
          <div>
            <p className="eyebrow">Student record</p>
            <h1>{student.full_name}</h1>
            <ul className="record-metadata">
              <li>Grade {student.grade_level} · {student.section}</li>
              {student.sex ? <li>{sexLabel(student.sex)}</li> : null}
              {student.age != null ? <li>Age {student.age}</li> : null}
            </ul>
          </div>
        </div>
      </header>
      {studentAlert ? (
        <Banner tone="warn">This student requires a parent conference. Alerted {formatTimestamp(studentAlert.created_at)}.</Banner>
      ) : null}
      <section className="panel record-status">
        <div className="status-heading">
          <div className="status-title">
            <h2>Status</h2>
            <StatusPill status={student.status} />
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setStatusOpen(true)}>
            Update status
          </button>
        </div>
        <p className="muted">{statusHint(student.status)}</p>
        {detail && detail.events.length > 0 ? (
          <ol className="timeline" aria-label="Status history">
            {detail.events.map((event) => (
              <li key={event.id} className="timeline-item">
                <span className="timeline-rail" aria-hidden="true">
                  <span className="timeline-dot" />
                </span>
                <div className="timeline-content">
                  <p className="timeline-date">{formatTimestamp(event.created_at)}</p>
                  <p className="timeline-title">
                    {event.from_status
                      ? `${statusLabel(event.from_status)} to ${statusLabel(event.to_status)}`
                      : `Opened as ${statusLabel(event.to_status)}`}
                  </p>
                  {event.description ? <p className="timeline-note">{event.description}</p> : null}
                  {event.actor_name ? <p className="timeline-actor">Updated by {event.actor_name}</p> : null}
                </div>
              </li>
            ))}
          </ol>
        ) : null}
      </section>
      {statusOpen ? (
        <StatusDialog
          current={student.status}
          onClose={() => setStatusOpen(false)}
          onSave={async (next, description) => {
            await updateStudentStatus(student.id, next, description)
            await refresh()
            await loadDetail()
          }}
        />
      ) : null}

      <InfoSection student={student} onSaved={async () => { await refresh() }} />

      {detailError ? <Banner tone="error">{detailError}</Banner> : null}
      {detail ? (
        <>
          <CasesSection
            studentId={student.id}
            detail={detail}
            onChanged={async () => {
              await Promise.all([loadDetail(), refresh()])
            }}
          />
          <PlansSection studentId={student.id} detail={detail} onChanged={loadDetail} />
          <SessionsSection studentId={student.id} detail={detail} onChanged={loadDetail} />
          <DocumentsSection student={student} detail={detail} onChanged={loadDetail} />
        </>
      ) : !detailError ? <LoadingStatus>Loading the record…</LoadingStatus> : null}
    </div>
  )
}

function StatusDialog({
  current,
  onClose,
  onSave,
}: {
  current: GuidanceStatus
  onClose: () => void
  onSave: (status: GuidanceStatus, description: string) => Promise<void>
}) {
  const [next, setNext] = useState<GuidanceStatus>(current)
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const modal = useModal(onClose, busy)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy || modal.closing) return
    setError(null)
    if (next === current) {
      setError('Choose a different status.')
      return
    }
    try {
      const note = requiredText(description, 'Description')
      setBusy(true)
      await onSave(next, note)
      modal.close()
    } catch (caught) {
      setError(messageFrom(caught))
      setBusy(false)
    }
  }

  return (
    <Modal
      dialog={modal}
      title="Update status"
      description="Choose a new guidance status and add a note for the student's history."
      size="wide"
      onSubmit={(event) => void onSubmit(event)}
      actions={
        <>
          <button type="button" className="btn btn-ghost" onClick={modal.cancel} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      <Field label="Status">
        <select value={next} onChange={(event) => setNext(event.target.value as GuidanceStatus)}>
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </Field>
      <p className="muted">{statusHint(next)}</p>
      <Field label="Description">
        <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} required />
      </Field>
      {error ? <Banner tone="error">{error}</Banner> : null}
    </Modal>
  )
}

function useInlineEditor() {
  const [editing, setEditing] = useState(false)
  const { dismiss, closing, ref } = useAnimatedDismiss<HTMLFormElement>()

  return {
    editing,
    openEditor: () => setEditing(true),
    closeEditor: () => dismiss(() => setEditing(false)),
    editorProps: { ref, className: 'inline-editor', 'data-closing': closing || undefined, inert: closing },
  }
}

function InfoSection({
  student,
  onSaved,
}: {
  student: Student
  onSaved: () => Promise<void>
}) {
  const { editing, openEditor, closeEditor, editorProps } = useInlineEditor()
  const initialName = studentNameParts(student)
  const [lastName, setLastName] = useState(initialName.last_name)
  const [firstName, setFirstName] = useState(initialName.first_name)
  const [middleName, setMiddleName] = useState(initialName.middle_name ?? '')
  const [gradeLevel, setGradeLevel] = useState(student.grade_level)
  const [section, setSection] = useState(student.section)
  const [classAdviser, setClassAdviser] = useState(formatClassAdviser(student.class_adviser) ?? '')
  const [sex, setSex] = useState<StudentSex | ''>(student.sex ?? '')
  const [age, setAge] = useState(student.age == null ? '' : String(student.age))
  const [contactName, setContactName] = useState(
    student.emergency_contact_name ?? ''
  )
  const [contactPhone, setContactPhone] = useState(
    student.emergency_contact_phone ?? ''
  )
  const [relationship, setRelationship] = useState(
    student.emergency_contact_relationship ?? ''
  )
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const name = studentNameParts(student)
    setLastName(name.last_name)
    setFirstName(name.first_name)
    setMiddleName(name.middle_name ?? '')
    setGradeLevel(student.grade_level)
    setSection(student.section)
    setClassAdviser(formatClassAdviser(student.class_adviser) ?? '')
    setSex(student.sex ?? '')
    setAge(student.age == null ? '' : String(student.age))
    setContactName(student.emergency_contact_name ?? '')
    setContactPhone(student.emergency_contact_phone ?? '')
    setRelationship(student.emergency_contact_relationship ?? '')
  }, [student])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)

    try {
      const name = {
        first_name: requiredLetters(firstName, 'First name'),
        middle_name: optionalLetters(middleName, 'Middle name'),
        last_name: requiredLetters(lastName, 'Last name'),
      }
      const input: StudentInput = {
        ...name,
        full_name: formatStudentName(name),
        grade_level: requiredText(gradeLevel, 'Grade'),
        section: requiredText(section, 'Section'),
        class_adviser: formatClassAdviser(classAdviser),
        sex: requiredSex(sex),
        age: parseOptionalAge(age),
        emergency_contact_name: optionalLetters(contactName, 'Emergency contact'),
        emergency_contact_phone: optionalText(contactPhone),
        emergency_contact_relationship: relationship.trim() || null,
      }

      await updateStudent(student.id, input)
      await onSaved()
      closeEditor()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  const emergencyContact = student.emergency_contact_name
    ? `${student.emergency_contact_name}${student.emergency_contact_relationship ? ` (${student.emergency_contact_relationship})` : ''}`
    : 'Not recorded'
  const details = [
    ['Name', student.full_name],
    ['Grade', student.grade_level],
    ['Age', recorded(student.age)],
    ['Section', student.section],
    ['Sex', sexLabel(student.sex)],
    ['Class adviser', recorded(formatClassAdviser(student.class_adviser))],
    ['Emergency contact', emergencyContact],
    ['Contact number', recorded(student.emergency_contact_phone)],
  ]

  return (
    <section className="panel">
      <div className="section-head">
        <h2>Student information</h2>
        <div className="record-info-actions">
          <span className="record-info-updated">
            Last updated · <time dateTime={student.updated_at}>{formatTimestamp(student.updated_at)}</time>
          </span>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={editing ? closeEditor : openEditor}
            disabled={busy}
          >
            {editing ? 'Close' : 'Edit'}
          </button>
        </div>
      </div>

      {editing ? (
        <form {...editorProps} onSubmit={(event) => void onSubmit(event)}>
          <div className="split">
            <Field label="Last name">
              <input
                value={lastName}
                onChange={(event) => setLastName(sanitizeLetters(event.target.value))}
                placeholder="Dela Cruz"
                pattern={NAME_PATTERN_SOURCE}
                title="Last name can only contain letters."
                required
              />
            </Field>

            <Field label="First name">
              <input
                value={firstName}
                onChange={(event) => setFirstName(sanitizeLetters(event.target.value))}
                placeholder="Juan"
                pattern={NAME_PATTERN_SOURCE}
                title="First name can only contain letters."
                required
              />
            </Field>

            <Field label="Middle initial or name">
              <input
                value={middleName}
                onChange={(event) => setMiddleName(sanitizeLetters(event.target.value))}
                placeholder="D. or Dela"
                pattern={NAME_PATTERN_SOURCE}
                title="Middle initial or name can only contain letters."
              />
            </Field>
          </div>

          <div className="split">
            <Field label="Grade">
              <input
                value={gradeLevel}
                onChange={(event) => setGradeLevel(event.target.value)}
                placeholder="e.g. Grade 8"
                required
              />
            </Field>

            <Field label="Section">
              <input
                value={section}
                onChange={(event) => setSection(event.target.value)}
                placeholder="e.g. MAKABAYAN"
                required
              />
            </Field>

            <Field label="Sex">
              <select
                value={sex}
                onChange={(event) =>
                  setSex(event.target.value as StudentSex | '')
                }
                required
              >
                <option value="">Select sex</option>

                {SEX_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Age">
              <input
                value={age}
                onChange={(event) =>
                  setAge(event.target.value.replace(/\D/g, '').slice(0, 2))
                }
                placeholder="e.g. 14"
                inputMode="numeric"
                pattern="[0-9]{1,2}"
              />
            </Field>
          </div>

          <Field label="Class adviser">
            <input value={classAdviser} onChange={(event) => setClassAdviser(event.target.value)} maxLength={240} />
          </Field>
          <Field label="Emergency contact">
            <input
              value={contactName}
              onChange={(event) => setContactName(sanitizeLetters(event.target.value))}
              placeholder="Maria Santos"
              pattern={NAME_PATTERN_SOURCE}
              title="Emergency contact can only contain letters."
            />
          </Field>

          <div className="split">
            <Field label="Contact number">
              <input
                type="tel"
                value={contactPhone}
                onChange={(event) =>
                  setContactPhone(
                    event.target.value.replace(/\D/g, '').slice(0, 11)
                  )
                }
                placeholder="e.g. 09171234567"
                minLength={11}
                maxLength={11}
                pattern="[0-9]{11}"
                inputMode="numeric"
                title="Contact number must contain exactly 11 digits."
              />
            </Field>

            <Field label="Relationship">
              <input
                value={relationship}
                onChange={(event) => setRelationship(event.target.value)}
                placeholder="e.g. Mother"
              />
            </Field>
          </div>

          {error ? <Banner tone="error">{error}</Banner> : null}

          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy}
          >
            {busy ? 'Saving…' : 'Save information'}
          </button>
        </form>
      ) : (
        <dl className="record-info">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

function CasesSection({
  studentId,
  detail,
  onChanged,
}: {
  studentId: string
  detail: StudentDetail
  onChanged: () => Promise<void>
}) {
  const [title, setTitle] = useState('')
  const [violations, setViolations] = useState<ViolationType[]>([])
  const [sanctions, setSanctions] = useState<SanctionType[]>([])
  const [sanctionProgress, setSanctionProgress] = useState<SanctionProgress>('pending')
  const [sanctionRemarks, setSanctionRemarks] = useState('')
  const [occurredOn, setOccurredOn] = useState('')
  const [narrative, setNarrative] = useState('')
  const [perpetrator, setPerpetrator] = useState('')
  const [victim, setVictim] = useState('')
  const [additionalNotes, setAdditionalNotes] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const caseTitle = requiredText(title, 'Title')
      if (violations.length === 0) throw new Error('Select at least one case violation.')
      const caseNarrative = requiredText(narrative, 'Narrative')
      const caseId = await createCase({
        studentId,
        title: caseTitle,
        violations,
        sanctions,
        narrative: caseNarrative,
        perpetrator: optionalText(perpetrator),
        victim: optionalText(victim),
        additionalNotes: optionalText(additionalNotes),
        sanctionRemarks: optionalText(sanctionRemarks),
        sanctionProgress: sanctions.length === 0 ? 'pending' : sanctionProgress,
        occurredOn: occurredOn || null,
      })
      for (const file of files) {
        await uploadStudentFile({
          studentId,
          file,
          extension: fileExtension(file.name),
          docType: 'case_file',
          title: files.length === 1 ? caseTitle : `${caseTitle} — ${file.name}`,
          description: caseNarrative,
          caseHistoryId: caseId,
        })
      }
      setTitle('')
      setViolations([])
      setSanctions([])
      setSanctionProgress('pending')
      setSanctionRemarks('')
      setNarrative('')
      setPerpetrator('')
      setVictim('')
      setAdditionalNotes('')
      setOccurredOn('')
      setFiles([])
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel">
      <h2 className="record-content-heading">Case history</h2>
      {detail.cases.length === 0 ? (
        <p className="record-empty-note">Cases will appear here once they’re added to this record.</p>
      ) : (
        <ul className="entries">
          {detail.cases.map((item) => (
            <CaseEntry
              key={item.id}
              item={item}
              studentId={studentId}
              documents={detail.documents.filter((document) => document.case_history_id === item.id)}
              onChanged={onChanged}
            />
          ))}
        </ul>
      )}
      <details className="adder">
        <summary>Add a case</summary>
        <form onSubmit={(event) => void onSubmit(event)}>
          <Field label="Title"><input value={title} onChange={(event) => setTitle(event.target.value)} required /></Field>
          <DateInput label="Date" value={occurredOn} onValueChange={setOccurredOn} />
          <ChoiceGrid
            legend="Case — select all violations that apply"
            options={VIOLATION_OPTIONS}
            selected={violations}
            onChange={setViolations}
          />
          <Field label="Narrative">
            <textarea value={narrative} onChange={(event) => setNarrative(event.target.value)} rows={4} required />
          </Field>
          <NarrativeDraftButton target="narrative" facts={narrative} caseContext={combineDraftFacts(narrative, additionalNotes)}
            violations={violations} onApply={setNarrative} disabled={busy} />
          <div className="split">
            <Field label="Perpetrator">
              <input value={perpetrator} onChange={(event) => setPerpetrator(event.target.value)} />
            </Field>
            <Field label="Victim">
              <input value={victim} onChange={(event) => setVictim(event.target.value)} />
            </Field>
          </div>
          <Field label="Additional notes">
            <textarea value={additionalNotes} onChange={(event) => setAdditionalNotes(event.target.value)} rows={3} />
          </Field>
          <ChoiceGrid
            legend="Sanction — optional until a decision is made"
            options={SANCTION_OPTIONS}
            selected={sanctions}
            onChange={setSanctions}
          />
          {sanctions.includes('parent_conference') ? (
            <Banner tone="warn">Saving this record creates a parent conference alert.</Banner>
          ) : null}
          <CaseRemarksFields hasSanctions={sanctions.length > 0} status={sanctionProgress} onStatusChange={setSanctionProgress}
            remarks={sanctionRemarks} onRemarksChange={setSanctionRemarks} />
          <FilePicker
            label="Attach files (optional)"
            accept={ATTACHABLE_ACCEPT}
            extensions={ATTACHABLE_EXTENSIONS}
            files={files}
            disabled={busy}
            emptyLabel="Drop files here"
            hint="or choose files · PDF, Word, or image"
            onFiles={(next) => {
              setError(null)
              setFiles(next)
            }}
            onReject={setError}
          />
          {error ? <Banner tone="error">{error}</Banner> : null}
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </form>
      </details>
    </section>
  )
}

function CaseRemarksFields({ hasSanctions, status, onStatusChange, remarks, onRemarksChange }: {
  hasSanctions: boolean
  status: SanctionProgress
  onStatusChange: (status: SanctionProgress) => void
  remarks: string
  onRemarksChange: (remarks: string) => void
}) {
  return (
    <div className="case-remarks-fields">
      <Field label="Remarks status">
        <select value={hasSanctions ? status : 'pending'} disabled={!hasSanctions}
          onChange={(event) => onStatusChange(event.target.value as SanctionProgress)}>
          {SANCTION_PROGRESS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </Field>
      <Field label="Remarks">
        <textarea value={remarks} onChange={(event) => onRemarksChange(event.target.value)} rows={3}
          placeholder="Add completion details or the next required action." />
      </Field>
    </div>
  )
}

function CaseFields({ item }: { item: CaseNote }) {
  const rows = [
    ['Case', item.violations.map((value) => optionLabel(VIOLATION_OPTIONS, value)).join(', ')],
    ['Narrative', item.narrative],
    ['Perpetrator', item.perpetrator],
    ['Victim', item.victim],
    ['Additional notes', item.additional_notes],
    ['Sanction', item.sanctions.length > 0
      ? item.sanctions.map((value) => optionLabel(SANCTION_OPTIONS, value)).join(', ')
      : 'Pending decision'],
    ['Remarks status', optionLabel(SANCTION_PROGRESS_OPTIONS, item.sanction_progress)],
    ['Remarks', item.sanction_remarks],
  ]
  const filled = rows.filter((row): row is [string, string] => Boolean(row[1]))
  if (filled.length === 0) return null
  return (
    <dl className="info-grid case-fields">
      {filled.map(([label, value]) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </Fragment>
      ))}
    </dl>
  )
}

function ChoiceGrid<T extends string>({
  legend,
  options,
  selected,
  onChange,
}: {
  legend: string
  options: Array<{ value: T; label: string }>
  selected: T[]
  onChange: (next: T[]) => void
}) {
  return (
    <fieldset className="choice-field">
      <legend>{legend}</legend>
      <div className="choice-grid">
        {options.map((option) => {
          const checked = selected.includes(option.value)
          return (
            <label key={option.value} className={`choice-card${checked ? ' choice-card-selected' : ''}`}>
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onChange(
                  checked
                    ? selected.filter((value) => value !== option.value)
                    : [...selected, option.value],
                )}
              />
              <span>{option.label}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

function PlansSection({
  studentId,
  detail,
  onChanged,
}: {
  studentId: string
  detail: StudentDetail
  onChanged: () => Promise<void>
}) {
  const [goal, setGoal] = useState('')
  const [targetDate, setTargetDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await createPlan({
        studentId,
        goal: requiredText(goal, 'Goal'),
        targetDate: targetDate || null,
      })
      setGoal('')
      setTargetDate('')
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  async function changeStatus(planId: string, next: PlanStatus) {
    setError(null)
    try {
      await updatePlanStatus(studentId, planId, next)
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    }
  }

  return (
    <section className="panel">
      <h2 className="record-content-heading">Action plan</h2>
      {detail.plans.length === 0 ? (
        <p className="record-empty-note">Add a goal to start tracking this student’s progress.</p>
      ) : (
        <ul className="entries">
          {detail.plans.map((plan) => (
            <PlanEntry key={plan.id} plan={plan} cases={detail.cases} onChanged={onChanged} onStatus={(next) => changeStatus(plan.id, next)} />
          ))}
        </ul>
      )}
      <details className="adder">
        <summary>Add a goal</summary>
        <form onSubmit={(event) => void onSubmit(event)}>
          <Field label="Goal">
            <textarea value={goal} onChange={(event) => setGoal(event.target.value)} rows={3} required />
          </Field>
          <NarrativeDraftButton target="plan_goal" facts={goal} cases={detail.cases} onApply={setGoal} disabled={busy} />
          <DateInput label="Target date" value={targetDate} onValueChange={setTargetDate} />
          {error ? <Banner tone="error">{error}</Banner> : null}
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save goal'}</button>
        </form>
      </details>
    </section>
  )
}

function SessionsSection({
  studentId,
  detail,
  onChanged,
}: {
  studentId: string
  detail: StudentDetail
  onChanged: () => Promise<void>
}) {
  const [sessionDate, setSessionDate] = useState(todayInputValue())
  const [sessionType, setSessionType] = useState<SessionType>('routine')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await createSession({
        studentId,
        sessionDate,
        sessionType,
        notes: requiredText(notes, 'Notes'),
      })
      setNotes('')
      setSessionDate(todayInputValue())
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel">
      <h2 className="record-content-heading">Session logs</h2>
      {detail.sessions.length === 0 ? (
        <p className="record-empty-note">Logged guidance sessions will appear here.</p>
      ) : (
        <ul className="entries">
          {detail.sessions.map((session) => (
            <SessionEntry key={session.id} session={session} cases={detail.cases} onChanged={onChanged} />
          ))}
        </ul>
      )}
      <details className="adder">
        <summary>Add a session</summary>
        <form onSubmit={(event) => void onSubmit(event)}>
          <div className="split">
            <DateInput label="Date" value={sessionDate} onValueChange={setSessionDate} required />
            <Field label="Type">
              <select value={sessionType} onChange={(event) => setSessionType(event.target.value as SessionType)}>
                {SESSION_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Notes">
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={4} required />
          </Field>
          <NarrativeDraftButton target="session_notes" facts={notes} cases={detail.cases} onApply={setNotes} disabled={busy} />
          {error ? <Banner tone="error">{error}</Banner> : null}
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save session'}</button>
        </form>
      </details>
    </section>
  )
}

const DOCUMENT_OPTIONS = [
  { route: 'good-moral', label: 'Good Moral Certificate', description: 'Certify the student’s good moral character.' },
  { route: 'incident-report', label: 'Incident Report', description: 'Prepare a report from the student’s case details.' },
  { route: 'call-slip', label: 'Call Slip', description: 'Schedule a visit to the guidance office.' },
  { route: 'waiver', label: 'Waiver', description: 'Prepare a consent form.' },
]

function DocumentChooser({ student }: { student: Student }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="btn btn-primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Generate Documents
      </button>
      {open ? <DocumentChooserDialog student={student} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function DocumentChooserDialog({ student, onClose }: { student: Student; onClose: () => void }) {
  const modal = useModal(onClose)
  return (
    <Modal dialog={modal} title="Generate Documents" description={student.full_name} size="wide">
      <div className="document-options">
        {DOCUMENT_OPTIONS.map(({ route, label, description }) => {
          const eligible = route !== 'good-moral' || student.status === 'cleared'
          return (
            <DocumentOption key={route} label={label}
              to={eligible ? `/students/${student.id}/${route}` : undefined}
              description={eligible ? description : 'Available when the student is cleared.'}
            />
          )
        })}
      </div>
    </Modal>
  )
}

function DocumentOption({ label, description, to }: { label: string; description: string; to?: string }) {
  const descriptionId = useId()
  const content = (
    <>
      <span className="document-option-icon" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 3h7l4 4v14H7zM14 3v5h4M10 12h5m-5 4h5" />
        </svg>
      </span>
      <span><strong>{label}</strong><small id={descriptionId}>{description}</small></span>
      {to ? (
        <svg className="document-option-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12h14m-5-5 5 5-5 5" />
        </svg>
      ) : null}
    </>
  )
  const props = { className: 'document-option', 'aria-label': label, 'aria-describedby': descriptionId }
  return to
    ? <Link {...props} to={to}>{content}</Link>
    : <button {...props} type="button" disabled>{content}</button>
}

function DocumentsSection({
  student,
  detail,
  onChanged,
}: {
  student: Student
  detail: StudentDetail
  onChanged: () => Promise<void>
}) {
  const [docType, setDocType] = useState<DocumentType>('other')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const documents = organizeStudentDocuments(detail)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (files.length === 0) {
      setError('Choose a file to upload.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const label = requiredText(title, 'Title')
      for (const file of files) {
        await uploadStudentFile({
          studentId: student.id,
          file,
          extension: fileExtension(file.name),
          docType,
          title: files.length === 1 ? label : `${label} — ${file.name}`,
          description: description.trim() || null,
          caseHistoryId: null,
        })
      }
      setTitle('')
      setDescription('')
      setFiles([])
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel">
      <div className="section-head">
        <h2>Documents</h2>
        <DocumentChooser student={student} />
      </div>
      <DocumentGroup title="Call slips" empty={documents.slips.length + documents.looseSlips.length === 0}
        emptyText="Saved call slips will appear here.">
        {documents.slips.map(({ form, attachment }) => (
          <CallSlipEntry key={form.id} slip={form} attachment={attachment} onChanged={onChanged} />
        ))}
        {documents.looseSlips.map((document) => <DocumentEntry key={document.id} document={document} onChanged={onChanged} />)}
      </DocumentGroup>
      <DocumentGroup title="Waivers" empty={documents.consentForms.length + documents.looseWaivers.length === 0}
        emptyText="Attached waivers will appear here.">
        {documents.consentForms.map(({ form, attachment }) => (
          <WaiverEntry key={form.id} waiver={form} attachment={attachment} onChanged={onChanged} />
        ))}
        {documents.looseWaivers.map((document) => <DocumentEntry key={document.id} document={document} onChanged={onChanged} />)}
      </DocumentGroup>
      <DocumentGroup title="Files" empty={documents.files.length === 0}
        emptyText="Certificates, incident reports, and other uploads will appear here.">
        {documents.files.map((document) => <DocumentEntry key={document.id} document={document} onChanged={onChanged} />)}
      </DocumentGroup>
      <details className="adder">
        <summary>Upload a document</summary>
        <form onSubmit={(event) => void onSubmit(event)}>
          <Field label="Title"><input value={title} onChange={(event) => setTitle(event.target.value)} required /></Field>
          <Field label="Type">
            <select value={docType} onChange={(event) => setDocType(event.target.value as DocumentType)}>
              {DOCUMENT_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </Field>
          <Field label="Description">
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} />
          </Field>
          <FilePicker
            label="Files"
            accept={ATTACHABLE_ACCEPT}
            extensions={ATTACHABLE_EXTENSIONS}
            files={files}
            disabled={busy}
            emptyLabel="Drop files here"
            hint="or choose files · PDF, Word, or image"
            onFiles={(next) => {
              setError(null)
              setFiles(next)
            }}
            onReject={setError}
          />
          {error ? <Banner tone="error">{error}</Banner> : null}
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</button>
        </form>
      </details>
    </section>
  )
}

function DocumentGroup({ title, empty, emptyText, children }: { title: string; empty: boolean; emptyText: string; children: ReactNode }) {
  const headingId = useId()
  return (
    <section className="record-document-group" aria-labelledby={headingId}>
      <h3 id={headingId} className="record-content-heading">{title}</h3>
      {empty ? <p className="record-empty-note">{emptyText}</p> : <ul className="entries">{children}</ul>}
    </section>
  )
}

function EntryPair({ lead, detail }: { lead: string; detail: string }) {
  return (
    <div className="entry-pair">
      <strong>{lead}</strong>
      <span className="entry-divider" aria-hidden="true" />
      <span>{detail}</span>
    </div>
  )
}

function EntryTools({
  createdAt,
  busy,
  alwaysEditable = false,
  onEdit,
  onDelete,
}: {
  createdAt: string
  busy: boolean
  alwaysEditable?: boolean
  onEdit: () => void
  onDelete: () => Promise<void>
}) {
  const withinWindow = useEditWindow(createdAt)
  const open = alwaysEditable || withinWindow
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const disabled = busy || deleting

  async function confirmDelete() {
    if (disabled) return
    setDeleting(true)
    setError(null)
    try {
      await onDelete()
      setConfirming(false)
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setDeleting(false)
    }
  }

  if (!open && !deleting) return null
  return (
    <div className="row-actions">
      <button type="button" className="btn btn-ghost btn-small" onClick={onEdit} disabled={disabled}>Edit</button>
      {confirming ? (
        <>
          <button
            type="button"
            className="btn btn-danger btn-small"
            disabled={disabled}
            onClick={() => void confirmDelete()}
          >
            {deleting ? 'Deleting…' : 'Confirm delete'}
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={() => {
            setConfirming(false)
            setError(null)
          }} disabled={disabled}>Cancel</button>
        </>
      ) : (
        <button type="button" className="btn btn-danger btn-small" onClick={() => setConfirming(true)} disabled={disabled}>Delete</button>
      )}
      {error ? <Banner tone="error">{error}</Banner> : null}
    </div>
  )
}

function CaseEntry({
  item,
  studentId,
  documents,
  onChanged,
}: {
  item: CaseNote
  studentId: string
  documents: GuidanceDocument[]
  onChanged: () => Promise<void>
}) {
  const { editing, openEditor, closeEditor, editorProps } = useInlineEditor()
  const [title, setTitle] = useState(item.title)
  const [violations, setViolations] = useState<ViolationType[]>(item.violations)
  const [sanctions, setSanctions] = useState<SanctionType[]>(item.sanctions)
  const [sanctionProgress, setSanctionProgress] = useState<SanctionProgress>(item.sanction_progress)
  const [sanctionRemarks, setSanctionRemarks] = useState(item.sanction_remarks ?? '')
  const [occurredOn, setOccurredOn] = useState(item.occurred_on ?? '')
  const [narrative, setNarrative] = useState(item.narrative ?? '')
  const [perpetrator, setPerpetrator] = useState(item.perpetrator ?? '')
  const [victim, setVictim] = useState(item.victim ?? '')
  const [additionalNotes, setAdditionalNotes] = useState(item.additional_notes ?? '')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function beginEdit() {
    setTitle(item.title)
    setViolations(item.violations)
    setSanctions(item.sanctions)
    setSanctionProgress(item.sanction_progress)
    setSanctionRemarks(item.sanction_remarks ?? '')
    setOccurredOn(item.occurred_on ?? '')
    setNarrative(item.narrative ?? '')
    setPerpetrator(item.perpetrator ?? '')
    setVictim(item.victim ?? '')
    setAdditionalNotes(item.additional_notes ?? '')
    setFiles([])
    setError(null)
    openEditor()
  }

  async function onSave(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const caseTitle = requiredText(title, 'Title')
      if (violations.length === 0) throw new Error('Select at least one case violation.')
      const caseNarrative = requiredText(narrative, 'Narrative')
      await updateCase(studentId, item.id, {
        title: caseTitle,
        violations,
        sanctions,
        narrative: caseNarrative,
        perpetrator: optionalText(perpetrator),
        victim: optionalText(victim),
        additionalNotes: optionalText(additionalNotes),
        sanctionRemarks: optionalText(sanctionRemarks),
        sanctionProgress: sanctions.length === 0 ? 'pending' : sanctionProgress,
        occurredOn: occurredOn || null,
      })
      for (const file of files) {
        await uploadStudentFile({
          studentId,
          file,
          extension: fileExtension(file.name),
          docType: 'case_file',
          title: files.length === 1 ? caseTitle : `${caseTitle} — ${file.name}`,
          description: caseNarrative,
          caseHistoryId: item.id,
        })
      }
      closeEditor()
      setFiles([])
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li>
      {editing ? (
        <form {...editorProps} onSubmit={(event) => void onSave(event)}>
          <Field label="Title"><input value={title} onChange={(event) => setTitle(event.target.value)} required /></Field>
          <DateInput label="Date" value={occurredOn} onValueChange={setOccurredOn} />
          <ChoiceGrid
            legend="Case — select all violations that apply"
            options={VIOLATION_OPTIONS}
            selected={violations}
            onChange={setViolations}
          />
          <Field label="Narrative">
            <textarea value={narrative} onChange={(event) => setNarrative(event.target.value)} rows={4} required />
          </Field>
          <NarrativeDraftButton target="narrative" facts={narrative}
            caseContext={combineDraftFacts(narrative.trim() || item.narrative, additionalNotes)}
            violations={violations} onApply={setNarrative} disabled={busy} />
          <div className="split">
            <Field label="Perpetrator">
              <input value={perpetrator} onChange={(event) => setPerpetrator(event.target.value)} />
            </Field>
            <Field label="Victim">
              <input value={victim} onChange={(event) => setVictim(event.target.value)} />
            </Field>
          </div>
          <Field label="Additional notes">
            <textarea value={additionalNotes} onChange={(event) => setAdditionalNotes(event.target.value)} rows={3} />
          </Field>
          <ChoiceGrid
            legend="Sanction — optional until a decision is made"
            options={SANCTION_OPTIONS}
            selected={sanctions}
            onChange={setSanctions}
          />
          {sanctions.includes('parent_conference') ? (
            <Banner tone="warn">This record appears in Alerts until the parent conference notice is acknowledged.</Banner>
          ) : null}
          <CaseRemarksFields hasSanctions={sanctions.length > 0} status={sanctionProgress} onStatusChange={setSanctionProgress}
            remarks={sanctionRemarks} onRemarksChange={setSanctionRemarks} />
          <FilePicker
            label="Attach files (optional)"
            accept={ATTACHABLE_ACCEPT}
            extensions={ATTACHABLE_EXTENSIONS}
            files={files}
            disabled={busy}
            emptyLabel="Drop files here"
            hint="or choose files · PDF, Word, or image"
            onFiles={(next) => {
              setError(null)
              setFiles(next)
            }}
            onReject={setError}
          />
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={closeEditor} disabled={busy}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      ) : (
        <>
          <div className="entry-top">
            <EntryPair
              lead={item.title}
              detail={item.violations.map((value) => optionLabel(VIOLATION_OPTIONS, value)).join(', ')}
            />
            <EntryTools
              createdAt={item.created_at}
              busy={busy}
              alwaysEditable
              onEdit={beginEdit}
              onDelete={async () => {
                await deleteCase(studentId, item.id)
                await onChanged()
              }}
            />
          </div>
          {item.occurred_on ? <p className="muted">{formatDateOnly(item.occurred_on)}</p> : null}
          <CaseFields item={item} />
          <SavedFiles
            files={documents}
            onRemove={async (id) => {
              await deleteStudentFile(studentId, id)
              await onChanged()
            }}
          />
        </>
      )}
    </li>
  )
}

function StatusSelect({
  value,
  disabled,
  onChange,
}: {
  value: PlanStatus
  disabled: boolean
  onChange: (next: PlanStatus) => void
}) {
  return (
    <label className="plan-status-field">
      <span>Status</span>
      <select
        className="plan-status"
        aria-label="Goal status"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as PlanStatus)}
      >
        {PLAN_STATUSES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  )
}

function PlanEntry({
  plan,
  cases,
  onChanged,
  onStatus,
}: {
  plan: ActionPlan
  cases: CaseNote[]
  onChanged: () => Promise<void>
  onStatus: (next: PlanStatus) => Promise<void>
}) {
  const { studentId = '' } = useParams()
  const editable = useEditWindow(plan.created_at)
  const { editing, openEditor, closeEditor, editorProps } = useInlineEditor()
  const [goal, setGoal] = useState(plan.goal)
  const [targetDate, setTargetDate] = useState(plan.target_date ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSave(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await updatePlan(studentId, plan.id, {
        goal: requiredText(goal, 'Goal'),
        status: plan.status,
        targetDate: targetDate || null,
      })
      closeEditor()
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li>
      {editing ? (
        <form {...editorProps} onSubmit={(event) => void onSave(event)}>
          <Field label="Goal">
            <textarea value={goal} onChange={(event) => setGoal(event.target.value)} rows={3} required />
          </Field>
          <NarrativeDraftButton target="plan_goal" facts={goal} cases={cases} onApply={setGoal} disabled={busy} />
          <StatusSelect value={plan.status} disabled={!editable || busy} onChange={(next) => void onStatus(next)} />
          <DateInput label="Target date" value={targetDate} onValueChange={setTargetDate} />
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={closeEditor} disabled={busy}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      ) : (
        <>
          <div className="entry-top">
            <strong>{plan.goal}</strong>
            <EntryTools
              createdAt={plan.created_at}
              busy={busy}
              onEdit={() => {
                setGoal(plan.goal)
                setTargetDate(plan.target_date ?? '')
                openEditor()
              }}
              onDelete={async () => {
                await deletePlan(studentId, plan.id)
                await onChanged()
              }}
            />
          </div>
          <StatusSelect value={plan.status} disabled={!editable} onChange={(next) => void onStatus(next)} />
          {plan.target_date ? <p className="muted">Target {formatDateOnly(plan.target_date)}</p> : null}
        </>
      )}
    </li>
  )
}

function SessionEntry({ session, cases, onChanged }: { session: SessionLog; cases: CaseNote[]; onChanged: () => Promise<void> }) {
  const { studentId = '' } = useParams()
  const { editing, openEditor, closeEditor, editorProps } = useInlineEditor()
  const [sessionDate, setSessionDate] = useState(session.session_date)
  const [sessionType, setSessionType] = useState<SessionType>(session.session_type)
  const [notes, setNotes] = useState(session.notes)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSave(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await updateSession(studentId, session.id, {
        sessionDate,
        sessionType,
        notes: requiredText(notes, 'Notes'),
      })
      closeEditor()
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li>
      {editing ? (
        <form {...editorProps} onSubmit={(event) => void onSave(event)}>
          <div className="split">
            <DateInput label="Date" value={sessionDate} onValueChange={setSessionDate} required />
            <Field label="Type">
              <select value={sessionType} onChange={(event) => setSessionType(event.target.value as SessionType)}>
                {SESSION_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Notes">
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={4} required />
          </Field>
          <NarrativeDraftButton target="session_notes" facts={notes} cases={cases} onApply={setNotes} disabled={busy} />
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={closeEditor} disabled={busy}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      ) : (
        <>
          <div className="entry-top">
            <EntryPair lead={formatDateOnly(session.session_date)} detail={optionLabel(SESSION_TYPES, session.session_type)} />
            <EntryTools
              createdAt={session.created_at}
              busy={busy}
              onEdit={() => {
                setSessionDate(session.session_date)
                setSessionType(session.session_type)
                setNotes(session.notes)
                openEditor()
              }}
              onDelete={async () => {
                await deleteSession(studentId, session.id)
                await onChanged()
              }}
            />
          </div>
          <p>{session.notes}</p>
          {session.counselor_name ? <p className="muted">{session.counselor_name}</p> : null}
        </>
      )}
    </li>
  )
}

function DocumentDetails({ title, metadata, description, actions }: {
  title: string
  metadata: string
  description?: string | null
  actions: ReactNode
}) {
  return (
    <div className="record-document-details">
      <div className="entry-top">
        <strong>{title}</strong>
        {actions}
      </div>
      <p className="record-document-metadata">{metadata}</p>
      {description ? <p className="record-document-description">{description}</p> : null}
    </div>
  )
}

function DocumentEntry({ document, onChanged, embedded = false, repeatedDescription }: {
  document: GuidanceDocument
  onChanged: () => Promise<void>
  embedded?: boolean
  repeatedDescription?: string
}) {
  const { studentId = '' } = useParams()
  const { editing, openEditor, closeEditor, editorProps } = useInlineEditor()
  const [title, setTitle] = useState(document.title)
  const [docType, setDocType] = useState<DocumentType>(document.doc_type)
  const [description, setDescription] = useState(document.description ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSave(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await updateDocument(studentId, document.id, {
        title: requiredText(title, 'Title'),
        docType,
        description: description.trim() || null,
      })
      closeEditor()
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  const Row = embedded ? 'div' : 'li'
  return (
    <Row className={`file-row${embedded ? ' record-form-attachment' : ''}`}>
      <div className="record-file-preview"><SavedFiles files={[document]} /></div>
      <div>
        {editing ? (
          <form {...editorProps} onSubmit={(event) => void onSave(event)}>
            <Field label="Title"><input value={title} onChange={(event) => setTitle(event.target.value)} required /></Field>
            <Field label="Type">
              <select value={docType} onChange={(event) => setDocType(event.target.value as DocumentType)}>
                {DOCUMENT_TYPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </Field>
            <Field label="Description">
              <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} />
            </Field>
            {error ? <Banner tone="error">{error}</Banner> : null}
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={closeEditor} disabled={busy}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        ) : (
          <DocumentDetails
            title={document.title}
            metadata={`${optionLabel(DOCUMENT_TYPES, document.doc_type)} · ${formatTimestamp(document.created_at)}`}
            description={document.description === repeatedDescription ? null : document.description}
            actions={
              <EntryTools
                createdAt={document.created_at}
                busy={busy}
                onEdit={() => {
                  setTitle(document.title)
                  setDocType(document.doc_type)
                  setDescription(document.description ?? '')
                  openEditor()
                }}
                onDelete={async () => {
                  await deleteStudentFile(studentId, document.id)
                  await onChanged()
                }}
              />
            }
          />
        )}
      </div>
    </Row>
  )
}

function FormAttachment({ document, attachment, repeatedDescription, onChanged }: {
  document: CallSlip['document']
  attachment?: GuidanceDocument
  repeatedDescription: string
  onChanged: () => Promise<void>
}) {
  if (attachment) return <DocumentEntry document={attachment} onChanged={onChanged} embedded repeatedDescription={repeatedDescription} />
  return document ? <div className="record-form-attachment"><OpenFileButton path={document.storage_path} label="Open PDF" /></div> : null
}

function CallSlipEntry({ slip, attachment, onChanged }: {
  slip: CallSlip
  attachment?: GuidanceDocument
  onChanged: () => Promise<void>
}) {
  const { studentId = '' } = useParams()
  const { editing, openEditor, closeEditor, editorProps } = useInlineEditor()
  const [scheduledLocal, setScheduledLocal] = useState(dateTimeLocalValue(slip.scheduled_at))
  const [guardianName, setGuardianName] = useState(slip.guardian_name)
  const [reason, setReason] = useState(slip.reason)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSave(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const when = new Date(scheduledLocal)
      if (Number.isNaN(when.getTime())) throw new Error('Choose a date and time.')
      await updateCallSlip(studentId, slip.id, {
        scheduledAt: when.toISOString(),
        guardianName: requiredText(guardianName, 'Guardian'),
        reason: requiredText(reason, 'Reason'),
      })
      closeEditor()
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li>
      {editing ? (
        <form {...editorProps} onSubmit={(event) => void onSave(event)}>
          <DateInput label="Schedule" value={scheduledLocal} onValueChange={setScheduledLocal} withTime required />
          <Field label="Guardian">
            <input value={guardianName} onChange={(event) => setGuardianName(event.target.value)} required />
          </Field>
          <Field label="Reason">
            <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} required />
          </Field>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={closeEditor} disabled={busy}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      ) : (
        <>
          <DocumentDetails
            title={formatTimestamp(slip.scheduled_at)}
            metadata={`Parent or guardian: ${slip.guardian_name}`}
            description={slip.reason}
            actions={
              <EntryTools
                createdAt={slip.created_at}
                busy={busy}
                onEdit={() => {
                  setScheduledLocal(dateTimeLocalValue(slip.scheduled_at))
                  setGuardianName(slip.guardian_name)
                  setReason(slip.reason)
                  openEditor()
                }}
                onDelete={async () => {
                  await deleteCallSlip(studentId, slip.id)
                  await onChanged()
                }}
              />
            }
          />
          <FormAttachment document={slip.document} attachment={attachment}
            repeatedDescription={`${formatSchedule(new Date(slip.scheduled_at))}. ${slip.reason.trim()}`} onChanged={onChanged} />
        </>
      )}
    </li>
  )
}

function WaiverEntry({ waiver, attachment, onChanged }: {
  waiver: WaiverRecord
  attachment?: GuidanceDocument
  onChanged: () => Promise<void>
}) {
  const { studentId = '' } = useParams()
  const { editing, openEditor, closeEditor, editorProps } = useInlineEditor()
  const [guardianName, setGuardianName] = useState(waiver.guardian_name)
  const [purpose, setPurpose] = useState(waiver.purpose)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSave(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await updateWaiver(studentId, waiver.id, {
        guardianName: requiredText(guardianName, 'Guardian'),
        purpose: requiredText(purpose, 'Purpose'),
      })
      closeEditor()
      await onChanged()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li>
      {editing ? (
        <form {...editorProps} onSubmit={(event) => void onSave(event)}>
          <Field label="Guardian">
            <input value={guardianName} onChange={(event) => setGuardianName(event.target.value)} required />
          </Field>
          <Field label="Purpose">
            <textarea value={purpose} onChange={(event) => setPurpose(event.target.value)} rows={3} required />
          </Field>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={closeEditor} disabled={busy}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </form>
      ) : (
        <>
          <DocumentDetails
            title={waiver.guardian_name}
            metadata={formatTimestamp(waiver.created_at)}
            description={waiver.purpose}
            actions={
              <EntryTools
                createdAt={waiver.created_at}
                busy={busy}
                onEdit={() => {
                  setGuardianName(waiver.guardian_name)
                  setPurpose(waiver.purpose)
                  openEditor()
                }}
                onDelete={async () => {
                  await deleteWaiver(studentId, waiver.id)
                  await onChanged()
                }}
              />
            }
          />
          <FormAttachment document={waiver.document} attachment={attachment} repeatedDescription={waiver.purpose} onChanged={onChanged} />
        </>
      )}
    </li>
  )
}

function fileExtension(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase() ?? 'bin'
  return /^[a-z0-9]{1,5}$/.test(extension) ? extension : 'bin'
}
