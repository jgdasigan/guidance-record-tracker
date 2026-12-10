import { useId, useLayoutEffect, useRef, type DragEventHandler, type FormEventHandler, type ReactNode } from 'react'
import { useAnimatedDismiss } from './useAnimatedDismiss.ts'

export function useModal(onClose: () => void, busy = false) {
  const { ref, closing, dismiss } = useAnimatedDismiss<HTMLDialogElement>()
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [ref])

  const close = () => dismiss(onClose)
  const cancel = () => { if (!busy && !closing) close() }
  return { ref, closing, busy, close, cancel }
}

function isBackdrop(event: { target: EventTarget; currentTarget: HTMLDialogElement; clientX: number; clientY: number }) {
  if (event.target !== event.currentTarget) return false
  const bounds = event.currentTarget.getBoundingClientRect()
  return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom
}

export function Modal({
  dialog, title, description, size = 'standard', tone = 'default', children, actions, footerNote, onSubmit, onDragOver, onDrop,
}: {
  dialog: ReturnType<typeof useModal>
  title: string
  description?: ReactNode
  size?: 'compact' | 'standard' | 'wide' | 'viewer'
  tone?: 'default' | 'danger'
  children: ReactNode
  actions?: ReactNode
  footerNote?: ReactNode
  onSubmit?: FormEventHandler<HTMLFormElement>
  onDragOver?: DragEventHandler<HTMLDialogElement>
  onDrop?: DragEventHandler<HTMLDialogElement>
}) {
  const titleId = useId()
  const descriptionId = useId()
  const pointerOnBackdrop = useRef(false)
  const { ref, busy, closing, cancel } = dialog
  const content = (
    <>
      <div
        className="modal-body"
        inert={closing}
        tabIndex={size === 'viewer' ? 0 : undefined}
        role={size === 'viewer' ? 'region' : undefined}
        aria-label={size === 'viewer' ? 'File preview' : undefined}
      >
        {children}
      </div>
      {actions || footerNote ? (
        <footer className="modal-footer" inert={closing}>
          {footerNote ? <div className="modal-footer-note">{footerNote}</div> : null}
          {actions ? <div className="modal-actions">{actions}</div> : null}
        </footer>
      ) : null}
    </>
  )

  return (
    <dialog
      ref={ref}
      className={`modal modal-${size}`}
      data-tone={tone}
      data-closing={closing || undefined}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onCancel={(event) => {
        event.preventDefault()
        cancel()
      }}
      onPointerDown={(event) => { pointerOnBackdrop.current = isBackdrop(event) }}
      onClick={(event) => {
        if (pointerOnBackdrop.current && isBackdrop(event)) cancel()
        pointerOnBackdrop.current = false
      }}
    >
      <header className="modal-header">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description ? <div className="modal-description" id={descriptionId}>{description}</div> : null}
        </div>
        <button type="button" className="modal-close" aria-label="Close" title="Close" onClick={cancel} disabled={busy || closing}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </header>
      {onSubmit ? (
        <form className="modal-layout" onSubmit={onSubmit}>{content}</form>
      ) : <div className="modal-layout">{content}</div>}
    </dialog>
  )
}
