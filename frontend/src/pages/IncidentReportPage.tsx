import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { DateInput } from '../components/DateInput.tsx'
import { GeneratedDocument } from '../components/GeneratedDocument.tsx'
import { LoadingStatus } from '../components/LoadingStatus.tsx'
import { NarrativeDraftButton } from '../components/NarrativeDraftButton.tsx'
import { StudentBreadcrumbs } from '../components/StudentBreadcrumbs.tsx'
import { Banner, PageHeader } from '../components/ui.tsx'
import { fetchIncidentReportDraft } from '../lib/api.ts'
import { formatDateOnly, messageFrom } from '../lib/format.ts'
import type { CaseMark, IncidentReportDraft, IncidentReportValues, Student, ViolationType } from '../lib/types.ts'
import { useOffice } from '../office/OfficeContext.tsx'
import { renderIncidentReport } from '../pdf/incidentReport.ts'

const TITLE = 'Incident Report'
const OTHER_CHECKLISTS: Partial<Record<string, string>> = {
  other_action: 'actions',
  other_attachment: 'attachments',
}

export function IncidentReportPage() {
  const { studentId } = useParams()
  const { students, caseMarks, loading } = useOffice()
  const student = students.find((item) => item.id === studentId)
  if (loading) return <LoadingStatus>Loading student records…</LoadingStatus>
  if (!student) {
    return <div className="page"><p>This student is not in your records.</p><Link to="/students">Back to students</Link></div>
  }
  return <IncidentReport key={student.id} student={student} cases={caseMarks.filter((item) => item.student_id === student.id)} />
}

function IncidentReport({ student, cases }: { student: Student; cases: CaseMark[] }) {
  const [caseId, setCaseId] = useState('')
  const caseSelectId = useId()
  const [generated, setGenerated] = useState<{
    draft: IncidentReportDraft; preview?: Blob; editError?: string; caseId: string | null
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function generate(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError(null)
    try {
      const selectedCase = caseId || null
      const draft = await fetchIncidentReportDraft(student.id, selectedCase, controller.signal)
      let preview: Blob | undefined
      let editError: string | undefined
      try {
        preview = await renderIncidentReport(draft, draft.values)
      } catch (caught) {
        editError = messageFrom(caught)
      }
      if (!controller.signal.aborted) setGenerated({ draft, preview, editError, caseId: selectedCase })
    } catch (caught) {
      if (!controller.signal.aborted) setError(messageFrom(caught))
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <div className="page narrow student-document">
      <StudentBreadcrumbs student={student} documentTitle={TITLE} />
      <PageHeader title={TITLE} lede="Fill the DepEd incident report from the student record and, optionally, a recorded case." />
      {generated ? (
        <GeneratedDocument
          studentId={student.id}
          studentName={student.full_name}
          docType="incident_report"
          title={TITLE}
          caseId={generated.caseId}
          initialDraft={generated.draft.values}
          initialPreview={generated.preview}
          initialError={generated.editError}
          renderPdf={(values) => renderIncidentReport(generated.draft, values)}
          renderFields={(values, update) => (
            <IncidentFields draft={generated.draft} values={values} update={update}
              violations={cases.find((item) => item.id === generated.caseId)?.violations ?? []} />
          )}
        />
      ) : (
        <form className="panel" onSubmit={(event) => void generate(event)}>
          <h2>Choose source data</h2>
          <div className="field">
            <label htmlFor={caseSelectId}><span>Case to prefill from</span></label>
            <select id={caseSelectId} value={caseId} onChange={(event) => setCaseId(event.target.value)} disabled={busy}>
              <option value="">Student information only</option>
              {cases.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}{item.occurred_on ? ` — ${formatDateOnly(item.occurred_on)}` : ''}
                </option>
              ))}
            </select>
          </div>
          {error ? <Banner tone="error">{error}</Banner> : null}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Generating…' : 'Generate preview'}
          </button>
        </form>
      )}
    </div>
  )
}

function IncidentFields({ draft, values, update, violations }: {
  draft: IncidentReportDraft
  values: IncidentReportValues
  update: (next: IncidentReportValues) => void
  violations: ViolationType[]
}) {
  const fieldPrefix = useId()
  return draft.sections.map((section) => (
    <fieldset className="incident-fields" key={section.title}>
      <legend>{section.title}</legend>
      {section.fields.map((field) => {
        const value = values[field.key]
        if (field.kind === 'checklist') {
          const checked = Array.isArray(value) ? value : []
          return (
            <fieldset className="incident-checklist" key={field.key}>
              <legend>{field.label}</legend>
              {field.options.map((option) => (
                <label key={option.value}>
                  <input
                    type="checkbox"
                    checked={checked.includes(option.value)}
                    onChange={(event) => update({
                      ...values,
                      [field.key]: event.target.checked
                        ? [...checked, option.value]
                        : checked.filter((item) => item !== option.value),
                    })}
                  />
                  {option.label}
                </label>
              ))}
            </fieldset>
          )
        }
        const text = typeof value === 'string' ? value : ''
        const changeText = (next: string) => {
          const updated = { ...values, [field.key]: next }
          const checklistKey = OTHER_CHECKLISTS[field.key]
          if (checklistKey && next.trim()) {
            const checked = values[checklistKey]
            if (!Array.isArray(checked) || !checked.includes('other')) {
              updated[checklistKey] = [...(Array.isArray(checked) ? checked : []), 'other']
            }
          }
          update(updated)
        }
        if (field.kind === 'date') {
          return <DateInput key={field.key} label={field.label} value={text} onValueChange={changeText} />
        }
        const id = `${fieldPrefix}-${field.key}`
        const control = {
          id,
          value: text,
          onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => changeText(event.target.value),
        }
        const draftTarget = field.key === 'what_happened' || field.key === 'how_happened' || field.key === 'people_present'
          ? field.key : undefined
        const caseSummary = draft.values.what_happened
        const incidentFacts = typeof values.what_happened === 'string' ? values.what_happened.trim() : ''
        return (
          <div className="field" key={field.key}>
            <label htmlFor={id}><span>{field.label}</span></label>
            {field.kind === 'textarea' ? <textarea {...control} rows={3} /> : <input {...control} />}
            {draftTarget ? <NarrativeDraftButton target={draftTarget} facts={text}
              caseContext={incidentFacts || (typeof caseSummary === 'string' ? caseSummary : '')}
              violations={violations} onApply={changeText} /> : null}
          </div>
        )
      })}
    </fieldset>
  ))
}
