import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react'
import { messageFrom, withinEditWindow } from '../lib/format.ts'
import { signedDocumentUrls } from '../lib/api.ts'
import { isImagePath, isPdfPath } from '../lib/files.ts'
import { statusLabel } from '../lib/labels.ts'
import type { GuidanceStatus } from '../lib/types.ts'
import { PdfCanvas } from './PdfCanvas.tsx'
import { Modal, useModal } from './Modal.tsx'

export function Banner({
  tone,
  children,
}: {
  tone: 'error' | 'ok' | 'warn'
  children: ReactNode
}) {
  return (
    <p className={`banner banner-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  )
}

export function EmptyState({ title, description, showIcon = true }: {
  title: string
  description: string
  showIcon?: boolean
}) {
  return (
    <div className="empty-state">
      <div className="empty-state-copy">
        {showIcon ? (
          <svg viewBox="0 0 96 80" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M13 4h70a10 10 0 0 1 10 10v35a10 10 0 0 1-10 10H63a4 4 0 0 0-4 4v12a2 2 0 0 1-3.4 1.4L39 59H13A10 10 0 0 1 3 49V14A10 10 0 0 1 13 4Z" />
            <path d="m38 21.5 20 20m0-20-20 20" />
          </svg>
        ) : null}
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
    </div>
  )
}

export function Field({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function StatusPill({ status }: { status: GuidanceStatus }) {
  return <span className={`pill pill-${status}`}>{statusLabel(status)}</span>
}

export function StudentAvatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part.at(0)?.toUpperCase()).join('')
  return <span className="student-avatar" aria-hidden="true">{initials}</span>
}

export function PageHeader({
  title,
  lede,
  actions,
}: {
  title: string
  lede?: string
  actions?: ReactNode
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {lede ? <p className="lede">{lede}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  )
}

export function FilePicker({
  label,
  accept,
  extensions,
  files,
  disabled = false,
  emptyLabel,
  hint,
  onFiles,
  onReject,
}: {
  label: string
  accept: string
  extensions: string[]
  files: File[]
  disabled?: boolean
  emptyLabel: string
  hint: string
  onFiles: (files: File[]) => void
  onReject: (message: string) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  function add(incoming: File[]) {
    if (disabled || incoming.length === 0) return
    const accepted: File[] = []
    let rejected = false
    for (const file of incoming) {
      const name = file.name.toLowerCase()
      if (extensions.some((extension) => name.endsWith(extension))) accepted.push(file)
      else rejected = true
    }
    if (accepted.length > 0) onFiles([...files, ...accepted])
    if (rejected) onReject('Only PDF, Word, or image files are accepted.')
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (!disabled) setDragging(true)
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    setDragging(false)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    setDragging(false)
    add([...event.dataTransfer.files])
  }

  return (
    <div className="field">
      <span>{label}</span>
      <div
        className={`drop-zone${dragging ? ' drop-zone-active' : ''}`}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        onClick={(event) => {
          event.preventDefault()
          if (!disabled) inputRef.current?.click()
        }}
        onKeyDown={(event) => {
          if (disabled) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            inputRef.current?.click()
          }
        }}
        onDragEnter={onDragOver}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <strong>{emptyLabel}</strong>
        <span className="muted">{hint}</span>
      </div>
      {files.length > 0 ? (
        <div className="thumbs">
          {files.map((file, index) => (
            <PendingThumb
              key={`${file.name}-${file.lastModified}-${file.size}-${index}`}
              file={file}
              onRemove={() => onFiles(files.filter((_, item) => item !== index))}
            />
          ))}
        </div>
      ) : null}
      <input
        ref={inputRef}
        className="file-input-clip"
        type="file"
        accept={accept}
        multiple
        tabIndex={-1}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const picked = [...(event.target.files ?? [])]
          event.target.value = ''
          add(picked)
        }}
      />
    </div>
  )
}

function PendingThumb({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const image = isImagePath(file.name)
  const pdf = isPdfPath(file.name)

  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])

  return (
    <>
      <FileThumb
        name={file.name}
        previewUrl={image ? url : null}
        pdf={pdf}
        onOpen={() => setOpen(true)}
        onRemove={onRemove}
      />
      {open && url ? (
        <FileViewer
          url={url}
          name={file.name}
          kind={image ? 'image' : pdf ? 'pdf' : 'file'}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

export function FileThumb({
  name,
  previewUrl,
  pdf,
  onOpen,
  onRemove,
}: {
  name: string
  previewUrl: string | null
  pdf: boolean
  onOpen: () => void
  onRemove?: () => void
}) {
  return (
    <div className="thumb">
      <button type="button" className="thumb-open" onClick={onOpen} aria-label={`Open ${name}`} title={name}>
        {previewUrl ? <img src={previewUrl} alt="" /> : (
          <svg className="thumb-icon" viewBox="0 0 32 36" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 3h11l7 7v21a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
            <path d="M19 3v7h7" />
            {pdf
              ? <text x="16" y="24" fill="currentColor" stroke="none" textAnchor="middle" fontSize="7" fontWeight="750">PDF</text>
              : <path d="M11 18h10m-10 5h10" />}
          </svg>
        )}
      </button>
      {onRemove ? (
        <button type="button" className="thumb-remove" aria-label={`Remove ${name}`} onClick={onRemove}>
          ×
        </button>
      ) : null}
    </div>
  )
}

export function FileViewer({
  url,
  name,
  kind,
  onClose,
}: {
  url: string
  name: string
  kind: 'image' | 'pdf' | 'file'
  onClose: () => void
}) {
  const modal = useModal(onClose)
  const [readyToPrint, setReadyToPrint] = useState(false)

  return (
    <Modal
      dialog={modal}
      title={name}
      size={kind === 'file' ? 'compact' : 'viewer'}
      actions={kind !== 'file'
        ? <button type="button" className="btn btn-primary" disabled={!readyToPrint} onClick={() => window.print()}>Print</button>
        : <a className="btn btn-primary" href={url} download={name} rel="noreferrer">Download</a>}
    >
      {kind === 'image' ? <img src={url} alt={name} onLoad={() => setReadyToPrint(true)} /> : null}
      {kind === 'pdf' ? <PdfCanvas source={url} onReadyChange={setReadyToPrint} /> : null}
      {kind === 'file' ? <p className="muted">This file can be kept with the record. It does not preview here.</p> : null}
    </Modal>
  )
}

export function useEditWindow(createdAt: string | undefined): boolean {
  const [open, setOpen] = useState(() => (createdAt ? withinEditWindow(createdAt) : true))
  useEffect(() => {
    if (!createdAt) {
      setOpen(true)
      return
    }
    const remaining = new Date(createdAt).getTime() + 60 * 60 * 1000 - Date.now()
    if (remaining <= 0) {
      setOpen(false)
      return
    }
    setOpen(true)
    const timer = window.setTimeout(() => setOpen(false), remaining)
    return () => window.clearTimeout(timer)
  }, [createdAt])
  return open
}

export function SavedFiles({
  files,
  onRemove,
}: {
  files: Array<{ id: string; title: string; storage_path: string; created_at?: string }>
  onRemove?: (id: string, storagePath: string) => Promise<void>
}) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [viewer, setViewer] = useState<{ url: string; name: string; path: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const imagePaths = files.map((file) => file.storage_path).filter(isImagePath).join('\n')

  useEffect(() => {
    if (!imagePaths) return
    let cancel = false
    void signedDocumentUrls(imagePaths.split('\n'))
      .then((next) => {
        if (!cancel) setUrls(next)
      })
      .catch((caught) => {
        if (!cancel) setError(messageFrom(caught))
      })
    return () => {
      cancel = true
    }
  }, [imagePaths])

  async function openFile(file: { title: string; storage_path: string }) {
    setError(null)
    try {
      const path = file.storage_path
      const signed = await signedDocumentUrls([path])
      if (!signed[path]) throw new Error('Could not open that file.')
      setViewer({ url: signed[path], name: file.title, path })
    } catch (caught) {
      setError(messageFrom(caught))
    }
  }

  if (files.length === 0) return null

  return (
    <>
      <div className="thumbs">
        {files.map((file) => (
          <SavedThumb
            key={file.id}
            name={file.title}
            createdAt={file.created_at}
            previewUrl={isImagePath(file.storage_path) ? urls[file.storage_path] ?? null : null}
            pdf={isPdfPath(file.storage_path)}
            onOpen={() => void openFile(file)}
            onRemove={onRemove ? () => onRemove(file.id, file.storage_path).catch((caught) => setError(messageFrom(caught))) : undefined}
          />
        ))}
      </div>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {viewer ? (
        <FileViewer
          url={viewer.url}
          name={viewer.name}
          kind={isImagePath(viewer.path) ? 'image' : isPdfPath(viewer.path) ? 'pdf' : 'file'}
          onClose={() => setViewer(null)}
        />
      ) : null}
    </>
  )
}

function SavedThumb({
  name,
  createdAt,
  previewUrl,
  pdf,
  onOpen,
  onRemove,
}: {
  name: string
  createdAt?: string
  previewUrl: string | null
  pdf: boolean
  onOpen: () => void
  onRemove?: () => void
}) {
  const open = useEditWindow(createdAt)
  return (
    <FileThumb
      name={name}
      previewUrl={previewUrl}
      pdf={pdf}
      onOpen={onOpen}
      onRemove={onRemove && (createdAt ? open : true) ? onRemove : undefined}
    />
  )
}

export function OpenFileButton({ path, label = 'Open' }: { path: string; label?: string }) {
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)

  return (
    <span className="open-file">
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => {
          setError(null)
          void signedDocumentUrls([path])
            .then((urls) => {
              const next = urls[path]
              if (!next) throw new Error('Could not open that file.')
              setUrl(next)
            })
            .catch((caught) => setError(messageFrom(caught)))
        }}
      >
        {label}
      </button>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {url ? (
        <FileViewer
          url={url}
          name={label}
          kind={isImagePath(path) ? 'image' : isPdfPath(path) ? 'pdf' : 'file'}
          onClose={() => setUrl(null)}
        />
      ) : null}
    </span>
  )
}
