import { useEffect, useId, useRef, useState } from 'react'
import { draftGuidanceNarrative, type NarrativeTarget } from '../lib/api.ts'
import { messageFrom } from '../lib/format.ts'
import type { ViolationType } from '../lib/types.ts'
import { Modal, useModal } from './Modal.tsx'
import { Banner } from './ui.tsx'

interface NarrativeDraftProps {
  target: NarrativeTarget
  facts: string
  violations?: ViolationType[]
  onApply: (value: string) => void
  disabled?: boolean
}

const draftHints: Partial<Record<NarrativeTarget, string>> = {
  narrative: 'Include the case details and any decisions already made. Ask for suggestions if the resolution or next steps are still open.',
  plan_goal: 'Include the case details and what the plan should address. Mark any decisions or steps that have already been agreed.',
  session_notes: 'Include what was discussed, how participants responded, and any follow-up they agreed to.',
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

function NarrativeDraftDialog({ target, facts, violations = [], onApply, onClose }: Omit<NarrativeDraftProps, 'disabled'> & { onClose: () => void }) {
  const [notes, setNotes] = useState(facts)
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fieldId = useId()
  const request = useRef<AbortController | null>(null)
  const modal = useModal(onClose)
  const hint = draftHints[target]
  useEffect(() => () => request.current?.abort(), [])

  async function generate() {
    if (busy || notes.length > 3000 || !notes.trim()) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError(null)
    setDraft(null)
    try {
      const result = await draftGuidanceNarrative(target, notes.trim(), violations, controller.signal)
      if (!controller.signal.aborted) setDraft(result.text)
    } catch (caught) {
      if (!controller.signal.aborted) setError(messageFrom(caught))
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <Modal dialog={modal} title="Draft with AI"
      description="Remove names and other identifying details before sending these facts to OpenRouter."
      actions={
        <>
          <button type="button" className="btn btn-ghost" onClick={modal.cancel}>Cancel</button>
          <button type="button" className={`btn ${draft !== null ? 'btn-ghost' : 'btn-primary'}`} disabled={busy || notes.length > 3000 || !notes.trim()}
            onClick={() => void generate()}>{busy ? 'Drafting…' : draft !== null ? 'Draft again' : 'Generate draft'}</button>
          {draft !== null ? <button type="button" className="btn btn-primary" onClick={() => {
            onApply(draft.trim())
            modal.close()
          }} disabled={!draft.trim()}>Use draft</button> : null}
        </>
      }
    >
      <div className="field">
        <label htmlFor={`${fieldId}-facts`}><span>Facts to include</span></label>
        {hint ? <small id={`${fieldId}-hint`} className="muted">{hint}</small> : null}
        <textarea id={`${fieldId}-facts`} aria-describedby={hint ? `${fieldId}-hint` : undefined} value={notes} onChange={(event) => {
          setNotes(event.target.value)
          setDraft(null)
          setError(null)
        }} disabled={busy} rows={5} maxLength={Math.max(3000, facts.length)} />
      </div>
      {notes.length > 3000 ? <p className="muted">Shorten the facts to 3,000 characters or fewer.</p> : null}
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
