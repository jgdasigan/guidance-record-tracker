import { useEffect, useRef, useState } from 'react'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerSource from 'pdfjs-dist/build/pdf.worker.min.mjs?raw'

if (!GlobalWorkerOptions.workerSrc) {
  GlobalWorkerOptions.workerSrc = URL.createObjectURL(
    new Blob([workerSource], { type: 'text/javascript' }),
  )
}

export function PdfCanvas({ source }: { source: Blob | string }) {
  const pagesRef = useRef<HTMLDivElement>(null)
  const [message, setMessage] = useState('Preparing preview…')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const pages = pagesRef.current
    if (!pages) return

    let cancelled = false
    let cancelRender: (() => void) | null = null
    let destroyDocument: (() => void) | null = null
    let destroyLoading: (() => void) | null = null
    pages.replaceChildren()
    setFailed(false)
    setMessage('Preparing preview…')

    void (async () => {
      try {
        const request = typeof source === 'string'
          ? { url: source }
          : { data: new Uint8Array(await source.arrayBuffer()) }
        if (cancelled) return

        const loadingTask = getDocument(request)
        destroyLoading = () => {
          void loadingTask.destroy()
        }
        const pdf = await loadingTask.promise
        destroyLoading = null
        destroyDocument = () => {
          void pdf.destroy()
        }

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
      } catch (caught) {
        if (cancelled) return
        setFailed(true)
        setMessage(caught instanceof Error ? caught.message : 'Could not show this PDF.')
      }
    })()

    return () => {
      cancelled = true
      cancelRender?.()
      destroyDocument?.()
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
