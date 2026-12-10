import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import Markdown, { type Components } from 'react-markdown'
import { Link, useMatch } from 'react-router-dom'
import remarkGfm from 'remark-gfm'
import { analyzeGia, fetchStudentDetail } from '../lib/api.ts'
import { messageFrom } from '../lib/format.ts'
import { answerGiaQuestion, type GiaAnswer } from '../lib/gia.ts'
import { useOffice } from '../office/OfficeContext.tsx'
import { useAnimatedDismiss } from './useAnimatedDismiss.ts'
import './AskGia.css'

type Message =
  | { id: string; sender: 'user'; text: string }
  | { id: string; sender: 'assistant'; answer: GiaAnswer }

const welcome = 'Hi! I’m Gia. I can help with student records, recent cases, action plans, and open alerts. What would you like to know?'
const recordPrompts = ['Summarize the student records', 'Show school-wide open alerts', 'Find student', 'Analyze the student records']
// const recordPrompts = ['Summarize this student', 'Show recent cases for this student', 'Show action plans for this student', 'Analyze this student']
const icons = {
  bot: 'M12 8V4H8m-4 9H2m20 0h-2M7 8h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3ZM9 13v2m6-2v2',
  clear: 'M3 6h18m-2 0v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m4 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-5 4v7m4-7v7',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6m0 6 7-7',
  restore: 'M20 4l-7 7m0-6v6h6M4 20l7-7m0 6v-6H5',
  minimize: 'M5 12h14',
  send: 'm22 2-7 20-4-9-9-4 20-7ZM22 2 11 13',
}

function GiaIcon({ name, size = 16 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={icons[name]} />
    </svg>
  )
}

const markdownComponents: Components = {
  table: ({ children }) => (
    <div className="gia-table-scroll" role="region" aria-label="Gia response table" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  th: ({ children, style }) => <th style={style} scope="col">{children}</th>,
}

function Answer({ answer, onOpenSource }: { answer: GiaAnswer; onOpenSource: () => void }) {
  return (
    <>
      {answer.title ? <strong>{answer.title}</strong> : null}
      {answer.text && (answer.textFormat === 'markdown' ? (
        <div className="gia-markdown">
          {/* Only the app supplies clickable source links. */}
          <Markdown remarkPlugins={[remarkGfm]} components={markdownComponents} skipHtml disallowedElements={['a', 'img']} unwrapDisallowed>
            {answer.text}
          </Markdown>
        </div>
      ) : <p className="gia-answer-text">{answer.text}</p>)}
      {answer.items?.length ? <ul>{answer.items.map((item, index) => <li key={index}>{item}</li>)}</ul> : null}
      {answer.links?.length ? (
        <div className="gia-source-links">
          {answer.links.map(({ label, to }) => <Link key={to} to={to} onClick={onOpenSource}>{label}</Link>)}
        </div>
      ) : null}
    </>
  )
}

export function AskGia() {
  const { students, openAlerts, loading, error: officeError } = useOffice()
  const routeStudentId = useMatch('/students/:studentId/*')?.params.studentId
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [sending, setSending] = useState(false)
  const [lastStudentId, setLastStudentId] = useState<string>()
  const inputRef = useRef<HTMLInputElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const restoreLauncherFocus = useRef(false)
  const logRef = useRef<HTMLDivElement>(null)
  const requestRef = useRef<AbortController | null>(null)
  const { dismiss, closing, ref: panelRef } = useAnimatedDismiss<HTMLElement>()
  const studentId = routeStudentId ?? lastStudentId

  useEffect(() => {
    if (open) inputRef.current?.focus()
    else if (restoreLauncherFocus.current) {
      restoreLauncherFocus.current = false
      launcherRef.current?.focus()
    }
  }, [open])

  useEffect(() => {
    const log = logRef.current
    if (open && log) log.scrollTop = log.scrollHeight
  }, [messages, open, sending])

  useEffect(() => () => requestRef.current?.abort(), [])

  function minimize() {
    dismiss(() => {
      restoreLauncherFocus.current = true
      setOpen(false)
    })
  }

  function clearChat() {
    setMessages([])
    setLastStudentId(undefined)
    setInput('')
    inputRef.current?.focus()
  }

  async function sendQuestion(text: string) {
    const question = text.trim()
    if (!question || requestRef.current || loading) return
    const controller = new AbortController()
    requestRef.current = controller
    setInput('')
    setSending(true)
    setMessages((current) => [...current, { id: crypto.randomUUID(), sender: 'user', text: question }])
    try {
      const answer: GiaAnswer = officeError
        ? { text: 'I couldn’t load the office records. Refresh the student records and try again.', links: [{ label: 'Open student records', to: '/students' }] }
        : await answerGiaQuestion(question, {
          students,
          openAlerts,
          activeStudentId: routeStudentId,
          previousStudentId: lastStudentId,
          loadDetail: (id) => fetchStudentDetail(id, controller.signal),
          analyze: (facts) => analyzeGia(facts, controller.signal),
        })
      if (controller.signal.aborted) return
      if (answer.studentId) setLastStudentId(answer.studentId)
      setMessages((current) => [...current, { id: crypto.randomUUID(), sender: 'assistant', answer }])
    } catch (error) {
      if (controller.signal.aborted) return
      const answer = { text: messageFrom(error) }
      setMessages((current) => [...current, { id: crypto.randomUUID(), sender: 'assistant', answer }])
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null
        if (!controller.signal.aborted) setSending(false)
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void sendQuestion(input)
  }

  function choosePrompt(prompt: string) {
    if (prompt === 'Find student') {
      setInput('Find student ')
      inputRef.current?.focus()
    } else {
      void sendQuestion(prompt)
    }
  }

  if (!open) {
    return (
      <button ref={launcherRef} type="button" className="gia-launcher" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <GiaIcon name="bot" size={18} />
        Ask Gia
      </button>
    )
  }

  return (
    <aside
      ref={panelRef}
      className={`gia-panel${expanded ? ' gia-panel-expanded' : ''}`}
      data-closing={closing || undefined}
      inert={closing}
      role="dialog"
      aria-labelledby={panelId}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          minimize()
        }
      }}
    >
      <header className="gia-header">
        <div className="gia-heading">
          <span className="gia-avatar"><GiaIcon name="bot" size={18} /></span>
          <strong id={panelId}>Guidance Information Assistant</strong>
        </div>
        <div className="gia-header-actions">
          <button type="button" onClick={clearChat} disabled={sending || messages.length === 0} aria-label="Clear Gia chat" title="Clear chat">
            <GiaIcon name="clear" />
          </button>
          <button type="button" onClick={() => setExpanded(!expanded)} aria-label={expanded ? 'Restore Gia size' : 'Expand Gia'} title={expanded ? 'Restore size' : 'Expand'}>
            <GiaIcon name={expanded ? 'restore' : 'expand'} />
          </button>
          <button type="button" onClick={minimize} aria-label="Minimize Gia" title="Minimize">
            <GiaIcon name="minimize" size={18} />
          </button>
        </div>
      </header>
      <div className="gia-messages" ref={logRef} role="log" aria-label="Gia conversation">
        <div className="gia-message gia-message-assistant"><p>{welcome}</p></div>
        {messages.map((message) => (
          <div className={`gia-message gia-message-${message.sender}`} key={message.id}>
            {message.sender === 'assistant' ? <Answer answer={message.answer} onOpenSource={minimize} /> : message.text}
          </div>
        ))}
        {sending ? (
          <div className="gia-message gia-message-assistant gia-typing" role="status" aria-label="Gia is checking the records">
            <span /><span /><span />
          </div>
        ) : null}
      </div>
      {messages.length === 0 && !loading ? (
        <div className="gia-suggestions" aria-label="Suggested questions">
          {(studentId ? recordPrompts : rosterPrompts).map((prompt) => (
            <button type="button" key={prompt} onClick={() => choosePrompt(prompt)}>{prompt}</button>
          ))}
        </div>
      ) : null}
      <form className="gia-input" onSubmit={submit}>
        <input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} maxLength={400} placeholder="Ask about student records…" aria-label="Ask Gia a question" />
        <button type="submit" disabled={!input.trim() || sending || loading} aria-label="Send message" title="Send message">
          <GiaIcon name="send" />
        </button>
      </form>
      <footer className="gia-footer">Record lookups stay in the app. AI analysis sends only counts and status to OpenRouter. Verify important information.</footer>
    </aside>
  )
}
