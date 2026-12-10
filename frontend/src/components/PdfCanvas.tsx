import { useEffect, useRef, useState } from 'react'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

export function PdfCanvas({ source }: { source: Blob | string }) {
  const pagesRef = useRef<HTMLDivElement>(null)
  const [message, setMessage] = useState('Preparing preview…')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const pages = pagesRef.current
    if (!pages) return

    let cancelled = false
    let cancelRender: (() => void) | null = null
    let destroyLoading: (() => void) | null = null
    pages.replaceChildren()
    setFailed(false)
    setMessage('Preparing preview…')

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

        if (!cancelled) setMessage('')
      } catch {
        if (cancelled) return
        setFailed(true)
        setMessage('Could not show this PDF. Close the preview and open it again to retry.')
      }
    })()

    return () => {
      cancelled = true
      cancelRender?.()
      destroyLoading?.()
      pages.replaceChildren()
    }
  }, [source])

  return (
    <div className="pdf-preview">
      {message ? <p className={failed ? 'banner banner-error' : 'muted'}>{message}</p> : null}
      <div ref={pagesRef} className="pdf-pages" />
    </div>
  )
}
