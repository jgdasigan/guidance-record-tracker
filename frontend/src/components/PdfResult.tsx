import { Banner } from './ui.tsx'
import { PdfCanvas } from './PdfCanvas.tsx'

export function PdfResult({
  file,
  busy,
  attached,
  error,
  notice,
  onPrint,
  onDownload,
  onAttach,
}: {
  file: Blob | null
  busy: boolean
  attached: boolean
  error: string | null
  notice: string | null
  onPrint: () => void
  onDownload: () => void
  onAttach: () => void
}) {
  if (!file) return null
  return (
    <section className="panel">
      <h2>PDF</h2>
      <PdfCanvas source={file} />
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onPrint}>
          Print
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onDownload}>
          Download
        </button>
        <button type="button" className="btn btn-primary" disabled={busy || attached} onClick={onAttach}>
          {attached ? 'Attached' : busy ? 'Working…' : 'Attach to this record'}
        </button>
      </div>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {notice ? <Banner tone="ok">{notice}</Banner> : null}
    </section>
  )
}
