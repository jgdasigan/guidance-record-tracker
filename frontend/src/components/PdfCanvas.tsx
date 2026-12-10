import { useEffect, useRef, useState } from 'react'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

export function PdfCanvas({ source, onReadyChange }: { source: Blob | string; onReadyChange?: (ready: boolean) => void }) {
  const pagesRef = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    const pages = pagesRef.current
    if (!pages) return

    let cancelled = false
    let cancelRender: (() => void) | null = null
    let destroyLoading: (() => void) | null = null
    pages.replaceChildren()
    setStatus('loading')
    onReadyChange?.(false)

    void (async () => {
      try {
        // Keep the worker and viewer on the same compatibility build for older browsers.
        const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
        GlobalWorkerOptions.workerSrc = workerUrl
        if (cancelled) return
        const request = typeof source === 'string'
          ? { url: source }
          : { data: new Uint8Array(await source.arrayBuffer()) }
        if (cancelled) return

        const loadingTask = getDocument(request)
        destroyLoading = () => {
          void loadingTask.destroy().catch(() => undefined)
        }
        const pdf = await loadingTask.promise

        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
          if (cancelled) return
          const page = await pdf.getPage(pageNumber)
          const viewport = page.getViewport({ scale: 1.5 })
          const canvas = document.createElement('canvas')
          canvas.className = 'pdf-canvas'
          canvas.width = viewport.width
          canvas.height = viewport.height
          pages.append(canvas)

          const renderTask = page.render({ canvas, viewport })
          cancelRender = () => renderTask.cancel()
          await renderTask.promise
          cancelRender = null
        }

        if (!cancelled) {
          setStatus('ready')
          onReadyChange?.(true)
        }
      } catch {
        if (!cancelled) {
          pages.replaceChildren()
          setStatus('error')
        }
      }
    })()

    return () => {
      cancelled = true
      cancelRender?.()
      destroyLoading?.()
      pages.replaceChildren()
    }
  }, [source, onReadyChange])

  return (
    <div className="pdf-preview">
      {status === 'loading' ? (
        <p className="pdf-preview-status" role="status"><span className="pdf-preview-spinner" aria-hidden="true" />Preparing preview…</p>
      ) : null}
      {status === 'error' ? (
        <p className="banner banner-error" role="alert">Could not show this PDF. Reopen or regenerate the preview to retry.</p>
      ) : null}
      <div ref={pagesRef} className="pdf-pages" aria-busy={status === 'loading'} />
    </div>
  )
}
