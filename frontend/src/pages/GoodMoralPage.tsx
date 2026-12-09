import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.tsx'
import { PdfCanvas } from '../components/PdfCanvas.tsx'
import { Banner, Field, PageHeader } from '../components/ui.tsx'
import { downloadPdf, printPdf } from '../lib/files.ts'
import { downloadName, messageFrom, requiredText, todayInputValue } from '../lib/format.ts'
import { useOffice } from '../office/OfficeContext.tsx'
import { renderGoodMoral } from '../pdf/goodMoral.tsx'

const SCHOOL_NAME = 'Napindan Integrated School'

export function GoodMoralPage() {
  const { studentId = '' } = useParams()
  const { profile } = useAuth()
  const { students, loading } = useOffice()
  const student = students.find((item) => item.id === studentId) ?? null
  const [schoolYear, setSchoolYear] = useState(currentSchoolYear())
  const [issuedOn, setIssuedOn] = useState(todayInputValue())
  const [issuedAtPlace, setIssuedAtPlace] = useState('Taguig City, Metro Manila')
  const [signingOfficer, setSigningOfficer] = useState(profile?.full_name ?? '')
  const [signingOfficerTitle, setSigningOfficerTitle] = useState('Officer-in-Charge')
  const [blob, setBlob] = useState<Blob | null>(null)
  const [previewKey, setPreviewKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const formKey = [schoolYear, issuedOn, issuedAtPlace, signingOfficer, signingOfficerTitle].join('|')
  const previewFresh = blob != null && previewKey === formKey

  if (loading) return <p className="muted">Loading student…</p>
  if (!student || !profile) {
    return (
      <div className="page">
        <p>This student is not in your records.</p>
        <Link to="/">Back to students</Link>
      </div>
    )
  }

  if (student.status !== 'cleared') {
    return (
      <div className="page narrow">
        <p className="back"><Link to={`/students/${student.id}`}>Back to {student.full_name}</Link></p>
        <PageHeader title="Good Moral Certificate" />
        <Banner tone="warn">This certificate can only be issued when the student status is Cleared.</Banner>
      </div>
    )
  }

  async function createPreview(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const issueDate = new Date(`${issuedOn}T00:00:00`)
      if (Number.isNaN(issueDate.getTime())) throw new Error('Choose a valid issue date.')
      const next = await renderGoodMoral({
        schoolName: SCHOOL_NAME,
        studentName: student!.full_name,
        studentSex: student!.sex,
        schoolYear: requiredText(schoolYear, 'School year'),
        issuedAt: issueDate,
        issuedAtPlace: requiredText(issuedAtPlace, 'Place of issue'),
        signingOfficer: requiredText(signingOfficer, 'Signing officer'),
        signingOfficerTitle: requiredText(signingOfficerTitle, 'Officer title'),
      })
      setBlob(next)
      setPreviewKey(formKey)
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  function run(action: 'print' | 'download') {
    if (!blob || !previewFresh) return
    if (action === 'print') {
      printPdf(blob)
      setNotice('The print dialog should open.')
      return
    }
    downloadPdf(blob, downloadName('good-moral-certificate', student!.full_name))
    setNotice('Certificate downloaded.')
  }

  return (
    <div className="page narrow">
      <p className="back"><Link to={`/students/${student.id}`}>Back to {student.full_name}</Link></p>
      <PageHeader
        title="Good Moral Certificate"
        lede="Review the certificate details, create the PDF, then print it."
      />
      <form className="panel" onSubmit={(event) => void createPreview(event)}>
        <dl className="info-grid">
          <dt>Student</dt>
          <dd>{student.full_name}</dd>
          <dt>School</dt>
          <dd>{SCHOOL_NAME}</dd>
          <dt>Status</dt>
          <dd>Cleared</dd>
        </dl>
        <div className="split">
          <Field label="School year">
            <input
              value={schoolYear}
              onChange={(event) => setSchoolYear(event.target.value)}
              placeholder="2026 - 2027"
              required
            />
          </Field>
          <Field label="Issue date">
            <input type="date" value={issuedOn} onChange={(event) => setIssuedOn(event.target.value)} required />
          </Field>
        </div>
        <Field label="Place of issue">
          <input value={issuedAtPlace} onChange={(event) => setIssuedAtPlace(event.target.value)} required />
        </Field>
        <div className="split">
          <Field label="Signing officer">
            <input value={signingOfficer} onChange={(event) => setSigningOfficer(event.target.value)} required />
          </Field>
          <Field label="Officer title">
            <input
              value={signingOfficerTitle}
              onChange={(event) => setSigningOfficerTitle(event.target.value)}
              required
            />
          </Field>
        </div>
        {error && !blob ? <Banner tone="error">{error}</Banner> : null}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Creating…' : 'Create PDF'}
        </button>
        {blob && !previewFresh ? (
          <p className="muted">The form changed. Create the PDF again before printing.</p>
        ) : null}
      </form>

      {previewFresh ? (
        <section className="panel">
          <h2>PDF</h2>
          <PdfCanvas source={blob} />
          <div className="form-actions">
            <button type="button" className="btn btn-primary" onClick={() => run('print')}>Print</button>
            <button type="button" className="btn btn-ghost" onClick={() => run('download')}>Download</button>
          </div>
          {error ? <Banner tone="error">{error}</Banner> : null}
          {notice ? <Banner tone="ok">{notice}</Banner> : null}
        </section>
      ) : null}
    </div>
  )
}

function currentSchoolYear(date = new Date()): string {
  const startYear = date.getMonth() >= 5 ? date.getFullYear() : date.getFullYear() - 1
  return `${startYear} - ${startYear + 1}`
}
