import { useEffect, useId, useRef, useState } from 'react'
import { draftGuidanceNarrative, type NarrativeDraftMode, type NarrativeTarget } from '../lib/api.ts'
import { formatDateOnly, messageFrom } from '../lib/format.ts'
import { optionLabel, VIOLATION_OPTIONS } from '../lib/labels.ts'
import type { CaseNote, ViolationType } from '../lib/types.ts'
import { Modal, useModal } from './Modal.tsx'
import { Banner } from './ui.tsx'

interface NarrativeDraftProps {
  target: NarrativeTarget
  facts: string
  caseContext?: string
  cases?: CaseNote[]
  violations?: ViolationType[]
  onApply: (value: string) => void
  disabled?: boolean
}

const MAX_DRAFT_LENGTH = 3000
const draftHints: Record<NarrativeTarget, string> = {
  narrative: 'Include the case details and any decisions already made. Ask for suggestions if the resolution or next steps are still open.',
  plan_goal: 'Include the case details and what the plan should address. Mark any decisions or steps that have already been agreed.',
  session_notes: 'Include what was discussed, how participants responded, and any follow-up they agreed to.',
  what_happened: 'Describe what happened using only facts documented in the case.',
  how_happened: 'Include any documented details about how the incident unfolded.',
  people_present: 'Describe who was documented as present by role, without including names.',
}

export function combineDraftFacts(...parts: Array<string | null | undefined>): string {
  return [...new Set(parts.map((part) => part?.trim()).filter(Boolean))].join('\n\n')
}

function caseFacts(record?: CaseNote): string {
  return combineDraftFacts(record?.narrative, record?.additional_notes)
}

export function NarrativeDraftButton({ disabled, ...props }: NarrativeDraftProps) {
  const [open, setOpen] = useState(false)
  return (
    <div className="narrative-draft-action">
      <button type="button" className="btn btn-ghost btn-small" aria-haspopup="dialog" disabled={disabled}
        onClick={() => setOpen(true)}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 2l1.9 5.1L16 9l-5.1 1.9L9 16l-1.9-5.1L2 9l5.1-1.9L9 2ZM18 12l1.1 2.9L22 16l-2.9 1.1L18 20l-1.1-2.9L14 16l2.9-1.1L18 12Z" />
        </svg>
        Draft with AI
      </button>
      {open ? <NarrativeDraftDialog {...props} onClose={() => setOpen(false)} /> : null}
    </div>
  )
}

function NarrativeDraftDialog({ target, facts, caseContext, cases, violations = [], onApply, onClose }: Omit<NarrativeDraftProps, 'disabled'> & { onClose: () => void }) {
  const [notes, setNotes] = useState(facts)
  const [caseId, setCaseId] = useState(() => cases?.length === 1 ? cases[0].id : '')
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<NarrativeDraftMode | null>(null)
  const busy = pendingAction !== null
  const fieldId = useId()
  const request = useRef<AbortController | null>(null)
  const modal = useModal(onClose)
  const selectedCase = cases?.find((record) => record.id === caseId)
  const categories = cases ? selectedCase?.violations ?? [] : violations
  const reviewedNotes = notes.trim()
  const fullContext = (caseContext ?? caseFacts(selectedCase)).trim()
  const contextCharacters = Array.from(fullContext)
  const contextShortened = contextCharacters.length > MAX_DRAFT_LENGTH
  const reviewedContext = contextShortened
    ? contextCharacters.slice(0, MAX_DRAFT_LENGTH).join('').replace(/\S+$/, '').trimEnd()
    : fullContext
  const notesFit = reviewedNotes.length <= MAX_DRAFT_LENGTH
  const canGenerate = notesFit && Boolean(reviewedNotes || reviewedContext || categories.length)
  const canRephrase = notesFit && Boolean(reviewedNotes)
  const hasCaseSource = Boolean(selectedCase || fullContext || categories.length)
  useEffect(() => () => request.current?.abort(), [])

  function clearDraft() {
    setDraft(null)
    setError(null)
  }

  async function run(mode: NarrativeDraftMode) {
    if (request.current || !(mode === 'generate' ? canGenerate : canRephrase)) return
    const controller = new AbortController()
    request.current = controller
    setPendingAction(mode)
    clearDraft()
    try {
      const source = { target, notes: reviewedNotes }
      const input = mode === 'rephrase'
        ? { ...source, mode }
        : { ...source, mode, violations: categories, caseContext: reviewedContext && reviewedContext !== reviewedNotes ? reviewedContext : undefined }
      const result = await draftGuidanceNarrative(input, controller.signal)
      if (!controller.signal.aborted) setDraft(result.text)
    } catch (caught) {
      if (!controller.signal.aborted) setError(messageFrom(caught))
    } finally {
      request.current = null
      if (!controller.signal.aborted) setPendingAction(null)
    }
  }

  return (
    <Modal dialog={modal} title="Draft with AI"
      description="Remove identifying details from your draft input and review any case details before sending to AI."
      actions={
        <>
          <button type="button" className="btn btn-ghost" onClick={modal.cancel}>Cancel</button>
          <button type="button" className="btn btn-ghost" disabled={busy || !canRephrase}
            onClick={() => void run('rephrase')}>{pendingAction === 'rephrase' ? 'Rephrasing…' : 'Rephrase draft'}</button>
          <button type="button" className={`btn ${draft !== null ? 'btn-ghost' : 'btn-primary'}`} disabled={busy || !canGenerate}
            onClick={() => void run('generate')}>{pendingAction === 'generate' ? 'Drafting…' : 'Generate draft'}</button>
          {draft !== null ? <button type="button" className="btn btn-primary" onClick={() => {
            onApply(draft.trim())
            modal.close()
          }} disabled={!draft.trim()}>Use draft</button> : null}
        </>
      }
    >
      <div className="field">
        <textarea aria-label="Draft input" aria-describedby={`${fieldId}-hint`} value={notes} onChange={(event) => {
          setNotes(event.target.value)
          clearDraft()
        }} disabled={busy} rows={5} />
        <small id={`${fieldId}-hint`} className="narrative-draft-hint">{draftHints[target]}</small>
      </div>
      {!notesFit ? <p className="muted">Shorten the draft input to 3,000 characters or fewer.</p> : null}
      {cases?.length ? (
        <div className="field">
          <label htmlFor={`${fieldId}-case`}><span>Case for generation</span></label>
          <select id={`${fieldId}-case`} value={caseId} disabled={busy} onChange={(event) => {
            setCaseId(event.target.value)
            clearDraft()
          }}>
            <option value="">No case selected</option>
            {cases.map((record) => (
              <option key={record.id} value={record.id}>
                {record.title}{record.occurred_on ? ` — ${formatDateOnly(record.occurred_on)}` : ''}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {hasCaseSource ? (
        <section className="narrative-case-context" aria-labelledby={`${fieldId}-context`}>
          <strong id={`${fieldId}-context`}>Case details for generation</strong>
          {categories.length ? <small className="narrative-draft-hint">
            Case categories: {categories.map((category) => optionLabel(VIOLATION_OPTIONS, category)).join(', ')}.
          </small> : null}
          {reviewedContext ? <p>{reviewedContext}</p> : null}
          {contextShortened ? <small className="narrative-draft-hint">Only the excerpt shown is used for generation.</small> : null}
        </section>
      ) : null}
      {draft !== null ? (
        <div className="field">
          <label htmlFor={`${fieldId}-draft`}><span>Draft</span></label>
          <textarea id={`${fieldId}-draft`} rows={5} value={draft} onChange={(event) => setDraft(event.target.value)} />
        </div>
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
    </Modal>
  )
}
