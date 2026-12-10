import { useState, type FormEvent, type ReactNode } from 'react'
import { PdfCanvas } from './PdfCanvas.tsx'
import { Banner } from './ui.tsx'
import { uploadStudentFile } from '../lib/api.ts'
import { downloadPdf, printPdf } from '../lib/files.ts'
import { downloadName, messageFrom } from '../lib/format.ts'

export function GeneratedDocument<Draft>({
  studentId, studentName, docType, title, caseId = null, initialDraft, initialPreview, initialError,
  renderPdf, renderFields,
}: {
  studentId: string
  studentName: string
  docType: 'good_moral_certificate' | 'incident_report'
  title: string
  caseId?: string | null
  initialDraft: Draft
  initialPreview?: Blob
  initialError?: string
  renderPdf: (draft: Draft) => Promise<Blob>
  renderFields: (draft: Draft, update: (next: Draft) => void) => ReactNode
}) {
  const [draft, setDraft] = useState(initialDraft)
  const [preview, setPreview] = useState<{ file: Blob; draft: Draft; saved: boolean } | null>(
    () => initialPreview ? { file: initialPreview, draft: initialDraft, saved: false } : null,
  )
  const [editing, setEditing] = useState(!initialPreview)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(initialError ?? null)

  async function generate(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError(null)
    if (preview && draft === preview.draft) {
      setEditing(false)
      return
    }
    setBusy(true)
    try {
      setPreview({ file: await renderPdf(draft), draft, saved: false })
      setEditing(false)
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!preview || preview.saved || busy || editing) return
    setBusy(true)
    setError(null)
    try {
      await uploadStudentFile({
        studentId, file: preview.file, extension: 'pdf', docType, title,
        description: null, caseHistoryId: caseId,
      })
      setPreview({ ...preview, saved: true })
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  if (editing || !preview) {
    return (
      <form className="panel document-editor" onSubmit={(event) => void generate(event)}>
        <h2>{preview ? 'Edit document' : 'Document details'}</h2>
        <p className="muted">Changes here apply only to this document.</p>
        <fieldset className="document-fields" disabled={busy}>
          {renderFields(draft, setDraft)}
        </fieldset>
        {error ? <Banner tone="error">{error}</Banner> : null}
        <div className="form-actions">
          {preview ? (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => {
              setDraft(preview.draft)
              setError(null)
              setEditing(false)
            }}>Cancel</button>
          ) : null}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Generating…' : preview ? 'Update preview' : 'Generate preview'}
          </button>
        </div>
      </form>
    )
  }

  return (
    <section className="panel">
      <h2>Preview</h2>
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => {
          setError(null)
          setEditing(true)
        }}>Edit</button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => printPdf(preview.file)}>
          Print
        </button>
        <button
          type="button" className="btn btn-ghost" disabled={busy}
          onClick={() => downloadPdf(preview.file, downloadName(docType.replaceAll('_', '-'), studentName))}
        >
          Download
        </button>
        <button type="button" className="btn btn-primary" disabled={busy || preview.saved} onClick={() => void save()}>
          {preview.saved ? 'Saved' : busy ? 'Saving…' : 'Save to student record'}
        </button>
      </div>
      {preview.saved ? <Banner tone="ok">Saved in the student’s Documents section.</Banner> : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      <PdfCanvas source={preview.file} />
    </section>
  )
}
