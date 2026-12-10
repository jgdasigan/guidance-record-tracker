import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type DragEvent, type FormEvent, type PointerEvent, type WheelEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.tsx'
import { LoadingStatus } from '../components/LoadingStatus.tsx'
import { Modal, useModal } from '../components/Modal.tsx'
import { Banner, EmptyState, Field, PageHeader, StatusPill, StudentAvatar } from '../components/ui.tsx'
import { createStudent, createStudents, deleteStudent } from '../lib/api.ts'
import { isClassRecordFile, parseClassRecord, planRosterImport, type ClassRoster } from '../lib/classRecord.ts'
import {
  formatClassAdviser,
  formatClassSection,
  messageFrom,
  NAME_PATTERN_SOURCE,
  optionalLetters,
  parseAge,
  requiredLetters,
  requiredSex,
  requiredText,
  sanitizeLetters,
} from '../lib/format.ts'
import { SEX_OPTIONS, sexLabel, STATUS_OPTIONS, STATUS_RANK, VIOLATION_OPTIONS } from '../lib/labels.ts'
import { deleteStudentRecords } from '../lib/studentDeletion.ts'
import { formatStudentName, rosterDisplayName } from '../lib/studentName.ts'
import { useOffice } from '../office/OfficeContext.tsx'
import type { GuidanceStatus, Student, StudentSex, ViolationType } from '../lib/types.ts'

const DELETE_CONFIRMATION = 'confirm'
const MAX_PAGE_SIZE = 15
const ROSTER_WHEEL_IDLE_MS = 180
const ROSTER_WHEEL_THRESHOLD = 36
const ROSTER_SWIPE_THRESHOLD = 48
const rosterSizing = { '--roster-page-limit': MAX_PAGE_SIZE } as CSSProperties

function normalizeRosterSearch(value: string) {
  return value.toLowerCase().replace(/[,\s]+/g, ' ').trim()
}

function useRosterPageSize() {
  const viewportRef = useRef<HTMLDivElement>(null)
  const [pageSize, setPageSize] = useState(MAX_PAGE_SIZE)

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return

    const fitRows = () => {
      const styles = getComputedStyle(viewport)
      const minimumRowHeight = parseFloat(styles.getPropertyValue('--roster-min-row-height'))
      const headingHeight = parseFloat(styles.getPropertyValue('--roster-heading-height'))
      const availableHeight = viewport.getBoundingClientRect().height - headingHeight
      const fittedRows = Math.floor(availableHeight / minimumRowHeight)
      setPageSize(Math.max(1, Math.min(MAX_PAGE_SIZE, fittedRows)))
    }

    fitRows()
    const observer = new ResizeObserver(fitRows)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [])

  return { viewportRef, pageSize }
}

export function Dashboard() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const { students: officeStudents, caseMarks, loading, error, refresh, openAlerts } = useOffice()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<GuidanceStatus | 'all'>('all')
  const [grade, setGrade] = useState('all')
  const [section, setSection] = useState('all')
  const [violation, setViolation] = useState<ViolationType | 'all'>('all')
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [deleting, setDeleting] = useState<{ records: Student[]; entireRoster: boolean } | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set())
  const [rosterOffset, setRosterOffset] = useState(0)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const filterToggleRef = useRef<HTMLButtonElement>(null)
  const wheelGesture = useRef({ lastEvent: -Infinity, distance: 0, turnedPage: false })
  const swipeStart = useRef<{ id: number; x: number; y: number } | null>(null)
  const swipeDirection = useRef<-1 | 1 | null>(null)
  const { viewportRef, pageSize } = useRosterPageSize()
  const isAdmin = profile?.role === 'admin'
  const selecting = isAdmin && selectionMode
  const students = useMemo(() => officeStudents.filter((student) => !deletedIds.has(student.id)), [deletedIds, officeStudents])

  const grades = useMemo(
    () => [...new Set(students.map((student) => student.grade_level))].sort((a, b) => a.localeCompare(b)),
    [students],
  )
  const sections = useMemo(
    () => [...new Set(
      students
        .filter((student) => grade === 'all' || student.grade_level === grade)
        .map((student) => formatClassSection(student.section)),
    )].sort((a, b) => a.localeCompare(b)),
    [grade, students],
  )
  const matchingCaseStudents = useMemo(() => {
    if (violation === 'all') return null
    return new Set(
      caseMarks
        .filter((mark) => mark.violations.includes(violation))
        .map((mark) => mark.student_id),
    )
  }, [caseMarks, violation])

  useEffect(() => {
    if (section !== 'all' && !sections.includes(section)) setSection('all')
  }, [section, sections])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const nameNeedle = normalizeRosterSearch(query)
    return students
      .filter((student) => {
        const matchesQuery = needle === ''
          || (nameNeedle !== '' && normalizeRosterSearch(student.full_name).includes(nameNeedle))
          || student.section.toLowerCase().includes(needle)
        const matchesStatus = status === 'all' || student.status === status
        const matchesGrade = grade === 'all' || student.grade_level === grade
        const matchesSection = section === 'all' || formatClassSection(student.section) === section
        const matchesViolation = matchingCaseStudents == null || matchingCaseStudents.has(student.id)
        return matchesQuery && matchesStatus && matchesGrade && matchesSection && matchesViolation
      })
      .sort((a, b) => {
        const urgency = STATUS_RANK[a.status] - STATUS_RANK[b.status]
        if (urgency !== 0) return urgency
        return a.full_name.localeCompare(b.full_name)
      })
  }, [grade, matchingCaseStudents, query, section, status, students])

  useEffect(() => setRosterOffset(0), [grade, query, section, status, violation])

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(Math.floor(rosterOffset / pageSize), pageCount - 1)
  const first = currentPage * pageSize
  const visible = filtered.slice(first, first + pageSize)
  const cleared = students.filter((student) => student.status === 'cleared').length
  const selected = selecting ? students.filter((student) => selectedIds.has(student.id)) : []
  const selectedOutsideFilters = selecting
    ? selected.length - filtered.filter((student) => selectedIds.has(student.id)).length
    : 0

  useLayoutEffect(() => {
    const direction = swipeDirection.current
    swipeDirection.current = null
    if (!direction || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const rows = viewportRef.current?.querySelectorAll('.roster-row') ?? []
    const animations = Array.from(rows, (row) => row.animate([
      { transform: `translateY(${direction * 20}px)`, opacity: 0.45 },
      { transform: 'translateY(0)', opacity: 1 },
    ], { duration: 200, easing: 'cubic-bezier(.2, .75, .3, 1)' }))
    return () => animations.forEach((animation) => animation.cancel())
  }, [currentPage, viewportRef])

  function turnPage(direction: -1 | 1) {
    const nextPage = currentPage + direction
    if (nextPage >= 0 && nextPage < pageCount) {
      swipeDirection.current = direction
      setRosterOffset(nextPage * pageSize)
    }
  }

  function onRosterWheel(event: WheelEvent<HTMLDivElement>) {
    if (pageCount < 2 || event.ctrlKey || event.metaKey || event.shiftKey) return
    const { deltaMode, deltaX, deltaY, timeStamp } = event
    if (Math.abs(deltaY) <= Math.abs(deltaX)) return

    const gesture = wheelGesture.current
    // Let wheel momentum finish before accepting a new page turn.
    if (timeStamp - gesture.lastEvent >= ROSTER_WHEEL_IDLE_MS) {
      gesture.distance = 0
      gesture.turnedPage = false
    }
    gesture.lastEvent = timeStamp
    if (gesture.turnedPage) return

    const pixelsPerUnit = deltaMode === window.WheelEvent.DOM_DELTA_PAGE ? event.currentTarget.clientHeight
      : deltaMode === window.WheelEvent.DOM_DELTA_LINE ? 16 : 1
    gesture.distance += deltaY * pixelsPerUnit
    if (Math.abs(gesture.distance) < ROSTER_WHEEL_THRESHOLD) return
    gesture.turnedPage = true
    turnPage(gesture.distance > 0 ? 1 : -1)
  }

  function onRosterPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'touch') return
    swipeStart.current = pageCount > 1 && event.isPrimary
      ? { id: event.pointerId, x: event.clientX, y: event.clientY }
      : null
  }

  function onRosterPointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = swipeStart.current
    if (start?.id !== event.pointerId) return
    swipeStart.current = null
    const vertical = start.y - event.clientY
    if (Math.abs(vertical) >= ROSTER_SWIPE_THRESHOLD && Math.abs(vertical) > Math.abs(start.x - event.clientX)) {
      turnPage(vertical > 0 ? 1 : -1)
    }
  }

  function toggleSelected(studentId: string) {
    setSelectedIds((previous) => {
      const next = new Set(previous)
      if (next.has(studentId)) next.delete(studentId)
      else next.add(studentId)
      return next
    })
  }

  function requestDeletion(records: Student[]) {
    if (!isAdmin || records.length === 0) return
    setDeleting({ records, entireRoster: records.length === students.length })
  }

  function onDeletionFinished(ids: string[]) {
    const removed = new Set(ids)
    if (removed.size) {
      setDeletedIds((previous) => new Set([...previous, ...removed]))
      setSelectedIds((previous) => new Set([...previous].filter((id) => !removed.has(id))))
    }
    void refresh({ afterCurrent: true })
  }

  return (
    <div className="page workspace-page students-page">
      <PageHeader
        title="Students"
        lede="Find a student, review their guidance status, or add a new record."
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => void refresh()}>
              Refresh
            </button>
            {isAdmin ? (
              <button
                type="button"
                className="btn btn-ghost"
                aria-pressed={selecting}
                disabled={!selecting && students.length === 0}
                onClick={() => {
                  setSelectionMode(!selecting)
                  setSelectedIds(new Set())
                }}
              >
                {selecting ? 'Done selecting' : 'Select records'}
              </button>
            ) : null}
            <button type="button" className="btn btn-ghost" onClick={() => setImporting(true)}>
              Batch add students
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
              Add student
            </button>
          </>
        }
      />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <div className="roster-summary" aria-label="Student records summary">
        <SummaryCard label="Total students" value={students.length} detail="School records" loading={loading} />
        <SummaryCard label="Open guidance records" value={students.length - cleared} detail="Not yet cleared" loading={loading} />
        <SummaryCard label="Cleared students" value={cleared} detail="Current status" loading={loading} />
      </div>
      {openAlerts.length > 0 ? (
        <Link className="roster-alert-link" to="/alerts">
          {openAlerts.length} open {openAlerts.length === 1 ? 'alert' : 'alerts'} <span aria-hidden="true">→</span>
        </Link>
      ) : null}
      <section className="panel roster-panel">
        <div
          className="filters"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && filtersOpen) {
              setFiltersOpen(false)
              filterToggleRef.current?.focus()
            }
          }}
        >
          <Field label="Search">
            <input
              type="search"
              value={query}
              placeholder="Name or section"
              onChange={(event) => setQuery(event.target.value)}
            />
          </Field>
          <button
            ref={filterToggleRef}
            className="btn btn-ghost roster-filter-toggle"
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="roster-filters"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            {filtersOpen ? 'Hide filters' : 'Filters'}
          </button>
          <div className="roster-filter-fields" id="roster-filters" data-open={filtersOpen || undefined}>
            <Field label="Status">
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as GuidanceStatus | 'all')}
              >
                <option value="all">All statuses</option>
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Grade">
              <select value={grade} onChange={(event) => setGrade(event.target.value)}>
                <option value="all">All grades</option>
                {grades.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </Field>
            <Field label="Section">
              <select value={section} onChange={(event) => setSection(event.target.value)}>
                <option value="all">All sections</option>
                {sections.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </Field>
            <Field label="Case violation">
              <select
                value={violation}
                onChange={(event) => setViolation(event.target.value as ViolationType | 'all')}
              >
                <option value="all">All case violations</option>
                {VIOLATION_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </Field>
          </div>
        </div>
        {selecting ? (
          <div className="roster-selection" role="group" aria-label="Bulk record selection">
            <span className="roster-selection-count" aria-live="polite">
              {selected.length} selected{selectedOutsideFilters > 0 ? ` (${selectedOutsideFilters} outside current filters)` : ''}
            </span>
            {/* <button type="button" className="btn btn-ghost btn-small"
              disabled={visible.length === 0 || visible.every((student) => selectedIds.has(student.id))}
              onClick={() => setSelectedIds((previous) => new Set([...previous, ...visible.map((student) => student.id)]))}
            >
              Select page
            </button> */}
            <button type="button" className="btn btn-ghost btn-small"
              disabled={selected.length === students.length}
              onClick={() => setSelectedIds(new Set(students.map((student) => student.id)))}
            >
              Select all
            </button>
            <button type="button" className="btn btn-ghost btn-small"
              disabled={selected.length === 0}
              onClick={() => setSelectedIds(new Set())}
            >
              Deselect all
            </button>
            <button type="button" className="btn btn-danger btn-small"
              disabled={selected.length === 0}
              onClick={() => requestDeletion(selected)}
            >
              Delete selected
            </button>
          </div>
        ) : null}
        <div
          className="roster-viewport"
          ref={viewportRef}
          style={rosterSizing}
          data-page-gestures={pageCount > 1 || undefined}
          onWheel={onRosterWheel}
          onPointerDown={onRosterPointerDown}
          onPointerUp={onRosterPointerUp}
          onPointerCancel={() => { swipeStart.current = null }}
        >
          {loading && filtered.length === 0 ? <LoadingStatus>Loading student records…</LoadingStatus> : null}
          {!loading && !error && filtered.length === 0 ? (
            students.length === 0
              ? <EmptyState title="No students yet" description="Add a student or import student records from a class file." />
              : <EmptyState title="No students match these filters" description="Try a different search or clear some filters." />
          ) : null}
          {filtered.length > 0 ? (
            <div className={`roster${isAdmin ? ' roster-admin' : ''}`} role="table" aria-label="Student records">
              <div className="roster-head" role="row">
                <span role="columnheader">Student</span>
                <span role="columnheader">Grade</span>
                <span role="columnheader">Section</span>
                <span role="columnheader">Sex</span>
                <span role="columnheader">Age</span>
                <span role="columnheader">Status</span>
                {isAdmin ? <span role="columnheader">{selecting ? 'Select' : 'Actions'}</span> : null}
              </div>
              {visible.map((student) => (
                <div
                  key={student.id}
                  className="roster-row"
                  role="row"
                  data-selected={selecting && selectedIds.has(student.id) ? '' : undefined}
                  onClick={() => selecting ? toggleSelected(student.id) : navigate(`/students/${student.id}`)}
                >
                  <span role="cell">
                    <RosterStudentName student={student} selecting={selecting} />
                  </span>
                  <span role="cell" data-label="Grade">{student.grade_level}</span>
                  <span role="cell" data-label="Section">{student.section}</span>
                  <span role="cell" data-label="Sex">{student.sex ? sexLabel(student.sex) : '—'}</span>
                  <span role="cell" data-label="Age">{student.age ?? '—'}</span>
                  <span role="cell" className="roster-status"><StatusPill status={student.status} /></span>
                  {isAdmin ? (
                    <span role="cell">
                      {selecting ? (
                        <input
                          className="roster-select-record"
                          type="checkbox"
                          aria-label={`Select ${student.full_name}`}
                          checked={selectedIds.has(student.id)}
                          onClick={(event) => event.stopPropagation()}
                          onChange={() => toggleSelected(student.id)}
                        />
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger roster-delete"
                          onClick={(event) => {
                            event.stopPropagation()
                            requestDeletion([student])
                          }}
                        >
                          Delete
                        </button>
                      )}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
        {filtered.length > 0 ? (
          <footer className="roster-pagination">
            <span aria-live="polite">
              {first + 1}–{first + visible.length} of {filtered.length}
            </span>
            <nav className="roster-page-controls" aria-label="Student records pagination">
              <RosterPageButton direction="previous" disabled={currentPage === 0} onClick={() => turnPage(-1)} />
              <span className="roster-page-position">{currentPage + 1} / {pageCount}</span>
              <RosterPageButton direction="next" disabled={currentPage === pageCount - 1} onClick={() => turnPage(1)} />
            </nav>
          </footer>
        ) : null}
      </section>
      {adding ? (
        <AddStudentDialog
          onClose={() => setAdding(false)}
          onCreated={() => void refresh()}
        />
      ) : null}
      {importing ? (
        <ImportClassListDialog
          students={students}
          onClose={() => setImporting(false)}
          onImported={() => void refresh()}
        />
      ) : null}
      {isAdmin && deleting ? (
        <DeleteStudentsDialog
          {...deleting}
          onClose={() => setDeleting(null)}
          onFinished={onDeletionFinished}
        />
      ) : null}
    </div>
  )
}

function RosterStudentName({ student, selecting }: { student: Student; selecting: boolean }) {
  const name = (
    <>
      <StudentAvatar name={student.full_name} />
      <span>{student.first_name && student.last_name ? student.full_name : rosterDisplayName(student.full_name)}</span>
    </>
  )
  return selecting
    ? <span className="roster-name">{name}</span>
    : <Link className="roster-name" to={`/students/${student.id}`} onClick={(event) => event.stopPropagation()}>{name}</Link>
}

function RosterPageButton({ direction, disabled, onClick }: { direction: 'previous' | 'next'; disabled: boolean; onClick: () => void }) {
  const previous = direction === 'previous'
  return (
    <button type="button" disabled={disabled} onClick={onClick} aria-label={previous ? 'Previous page' : 'Next page'}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d={previous ? 'm9.5 4-4 4 4 4' : 'm6.5 4 4 4-4 4'} />
      </svg>
    </button>
  )
}

function SummaryCard({ label, value, detail, loading }: { label: string; value: number; detail: string; loading: boolean }) {
  return (
    <article className="summary-card">
      <h2>{label}</h2>
      <strong>{loading ? '—' : value.toLocaleString()}</strong>
      <span>{detail}</span>
    </article>
  )
}

function AddStudentDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: () => void
}) {
  const { profile } = useAuth()
  const [lastName, setLastName] = useState('')
  const [firstName, setFirstName] = useState('')
  const [middleName, setMiddleName] = useState('')
  const [gradeLevel, setGradeLevel] = useState('')
  const [section, setSection] = useState('')
  const [classAdviser, setClassAdviser] = useState('')
  const [sex, setSex] = useState<StudentSex | ''>('')
  const [age, setAge] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [relationship, setRelationship] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const modal = useModal(onClose, busy)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (!profile || busy || modal.closing) return
    setBusy(true)
    setError(null)
    try {
      const name = {
        first_name: requiredLetters(firstName, 'First name'),
        last_name: requiredLetters(lastName, 'Last name'),
        middle_name: optionalLetters(middleName, 'Middle name'),
      }
      await createStudent({
        ...name,
        full_name: formatStudentName(name),
        grade_level: requiredText(gradeLevel, 'Grade'),
        section: requiredText(section, 'Section'),
        class_adviser: formatClassAdviser(classAdviser),
        sex: requiredSex(sex),
        age: parseAge(age),
        emergency_contact_name: requiredLetters(contactName, 'Emergency contact'),
        emergency_contact_phone: requiredText(contactPhone, 'Contact number'),
        emergency_contact_relationship: relationship.trim() || null,
      }, profile.id)
      onCreated()
      modal.close()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      dialog={modal}
      title="Add student"
      description="Create a guidance record for one student."
      onSubmit={(event) => void onSubmit(event)}
      actions={
        <>
          <button type="button" className="btn btn-ghost" onClick={modal.cancel} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save student'}
          </button>
        </>
      }
    >
      <h3 className="modal-section-title">Student details</h3>
      <div className="modal-fields">
        <Field label="Last name">
          <input
            value={lastName}
            onChange={(event) => setLastName(sanitizeLetters(event.target.value))}
            placeholder="Dela Cruz"
            pattern={NAME_PATTERN_SOURCE}
            title="Last name can only contain letters."
            required
          />
        </Field>
        <Field label="First name">
          <input
            value={firstName}
            onChange={(event) => setFirstName(sanitizeLetters(event.target.value))}
            placeholder="Juan"
            pattern={NAME_PATTERN_SOURCE}
            title="First name can only contain letters."
            required
          />
        </Field>
        <Field label="Middle initial or name">
          <input
            value={middleName}
            onChange={(event) => setMiddleName(sanitizeLetters(event.target.value))}
            placeholder="D. or Dela"
            pattern={NAME_PATTERN_SOURCE}
            title="Middle initial or name can only contain letters."
          />
        </Field>
      </div>
      <div className="modal-fields">
        <Field label="Grade">
          <input value={gradeLevel} onChange={(event) => setGradeLevel(event.target.value)} placeholder="7" required />
        </Field>
        <Field label="Section">
          <input value={section} onChange={(event) => setSection(event.target.value)} placeholder="Rizal" required />
        </Field>
        <Field label="Sex">
          <select value={sex} onChange={(event) => setSex(event.target.value as StudentSex | '')} required>
            <option value="">Select</option>
            {SEX_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Age">
          <input
            value={age}
            onChange={(event) => setAge(event.target.value)}
            placeholder="15"
            inputMode="numeric"
            required
          />
        </Field>
      </div>
      <Field label="Class adviser">
        <input value={classAdviser} onChange={(event) => setClassAdviser(event.target.value)} maxLength={240} />
      </Field>
      <h3 className="modal-section-title">Emergency contact details</h3>
      <Field label="Emergency contact">
        <input
          value={contactName}
          onChange={(event) => setContactName(sanitizeLetters(event.target.value))}
          placeholder="Maria Santos"
          pattern={NAME_PATTERN_SOURCE}
          title="Emergency contact can only contain letters."
          required
        />
      </Field>
      <div className="modal-fields modal-fields-two">
        <Field label="Contact number">
          <input
            type="tel"
            value={contactPhone}
            onChange={(event) => setContactPhone(event.target.value)}
            placeholder="09171234567"
            required
            minLength={11}
            maxLength={11}
            pattern="[0-9]{11}"
            inputMode="numeric"
          />
        </Field>
        <Field label="Relationship">
          <input value={relationship} onChange={(event) => setRelationship(event.target.value)} placeholder="Mother" />
        </Field>
      </div>
      {error ? <Banner tone="error">{error}</Banner> : null}
    </Modal>
  )
}

function ImportClassListDialog({
  students,
  onClose,
  onImported,
}: {
  students: Student[]
  onClose: () => void
  onImported: () => void
}) {
  const { profile } = useAuth()
  const fileRef = useRef<HTMLInputElement>(null)
  const [fileLabel, setFileLabel] = useState<string | null>(null)
  const [roster, setRoster] = useState<ClassRoster | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const modal = useModal(onClose, busy)

  const plan = roster ? planRosterImport(roster, students) : null

  async function readFile(file: File | undefined) {
    if (!file || busy) return
    setError(null)
    setRoster(null)
    if (!isClassRecordFile(file.name)) {
      setFileLabel(null)
      setError('Only CSV or Excel files are accepted (.csv, .xlsx, .xls, or .xlsm).')
      return
    }
    setFileLabel(file.name)
    try {
      setRoster(parseClassRecord(await file.arrayBuffer(), file.name))
    } catch (caught) {
      setError(messageFrom(caught))
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    void readFile(file)
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (!busy) setDragging(true)
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    setDragging(false)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    const dropped = event.dataTransfer.files
    if (dropped.length > 1) {
      setRoster(null)
      setFileLabel(null)
      setError('Drop one CSV or Excel file.')
      return
    }
    void readFile(dropped[0])
  }

  async function onImport() {
    if (!profile || !plan || plan.toAdd.length === 0 || busy || modal.closing) return
    setBusy(true)
    setError(null)
    try {
      await createStudents(
        plan.toAdd.map((learner) => ({
          ...learner.nameParts,
          full_name: learner.name,
          grade_level: plan.gradeLevel,
          section: plan.section,
          class_adviser: plan.classAdviser,
          sex: learner.sex,
          age: null,
          emergency_contact_name: null,
          emergency_contact_phone: null,
          emergency_contact_relationship: null,
        })),
        profile.id,
      )
      onImported()
      modal.close()
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      dialog={modal}
      title="Batch add students"
      description="Upload a class record, then review the students before adding them."
      size="wide"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => event.preventDefault()}
      actions={
        <>
          <button type="button" className="btn btn-ghost" onClick={modal.cancel} disabled={busy}>Cancel</button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !plan || plan.toAdd.length === 0}
            onClick={() => void onImport()}
          >
            {busy ? 'Adding…' : plan ? `Add ${plan.toAdd.length} students` : 'Add students'}
          </button>
        </>
      }
    >
      <div
        className={`drop-zone${dragging ? ' drop-zone-active' : ''}`}
        role="button"
        tabIndex={0}
        aria-disabled={busy}
        onClick={() => { if (!busy) fileRef.current?.click() }}
        onKeyDown={(event) => {
          if (busy) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            fileRef.current?.click()
          }
        }}
        onDragEnter={onDragOver}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <strong>{fileLabel ?? 'Drop a CSV or Excel file here'}</strong>
        <span className="muted">or choose a file · .csv, .xlsx, .xls, .xlsm</span>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.xlsx,.xls,.xlsm,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        hidden
        onChange={onFile}
      />
      {plan ? (
        <>
          <p>
            Grade {plan.gradeLevel} · Section {plan.section}. {plan.toAdd.length} will be added.
          </p>
          <p className="muted">Class adviser: {plan.classAdviser ?? 'Not recorded (INPUT DATA!E23 is blank).'}</p>
          {plan.alreadyRecorded > 0 ? (
            <p className="muted">Skipped {plan.alreadyRecorded} existing {plan.alreadyRecorded === 1 ? 'record' : 'records'} for this grade and section.</p>
          ) : null}
          {plan.repeatedInFile > 0 ? (
            <p className="muted">{plan.repeatedInFile} repeated names in the file were skipped.</p>
          ) : null}
          {plan.toAdd.length > 0 ? (
            <ol className="import-list">
              {plan.toAdd.map((learner) => (
                <li key={`${learner.sex}-${learner.name}`}>
                  {learner.name}
                  <span className="muted"> · {sexLabel(learner.sex)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">Everyone in this file already has a record for this grade and section.</p>
          )}
          <p className="muted">
            Age and emergency contact are not in this file. Add those later on each student record.
          </p>
        </>
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
    </Modal>
  )
}

function DeleteStudentsDialog({
  records,
  entireRoster,
  onClose,
  onFinished,
}: {
  records: Student[]
  entireRoster: boolean
  onClose: () => void
  onFinished: (deletedIds: string[]) => void
}) {
  const [phrase, setPhrase] = useState('')
  const [busy, setBusy] = useState(false)
  const [remaining, setRemaining] = useState(records)
  const [failures, setFailures] = useState<Map<string, unknown>>(() => new Map())
  const [completed, setCompleted] = useState(0)
  const modal = useModal(onClose, busy)
  const confirmed = phrase.trim() === DELETE_CONFIRMATION
  const title = records.length === 1
    ? `Delete ${records[0].full_name}`
    : `Delete ${entireRoster ? 'all ' : ''}${records.length} student records`

  async function onDelete(event: FormEvent) {
    event.preventDefault()
    if (busy || modal.closing || !confirmed || remaining.length === 0) return
    setBusy(true)
    setCompleted(0)
    try {
      const { deleted, failures: nextFailures } = await deleteStudentRecords(
        remaining.map((student) => student.id), deleteStudent, setCompleted,
      )
      setFailures(nextFailures)
      setRemaining((previous) => previous.filter((student) => nextFailures.has(student.id)))
      onFinished(deleted)
      if (nextFailures.size === 0) modal.close()
    } finally {
      setBusy(false)
    }
  }

  const retrying = remaining.length < records.length || failures.size > 0

  return (
    <Modal
      dialog={modal}
      title={title}
      description={`This permanently removes the selected student ${records.length === 1 ? 'record' : 'records'}, including cases, sessions, and files.`}
      tone="danger"
      size="wide"
      onSubmit={(event) => void onDelete(event)}
      actions={
        <>
          <button type="button" className="btn btn-ghost" onClick={modal.cancel} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-danger" disabled={busy || !confirmed || remaining.length === 0}>
            {busy || modal.closing ? 'Deleting…' : retrying ? `Retry ${remaining.length} remaining` : records.length === 1 ? 'Delete student' : `Delete ${records.length} records`}
          </button>
        </>
      }
    >
      {records.length > 1 && !entireRoster && !retrying ? (
        <p className="muted">
          {records.slice(0, 5).map((student) => student.full_name).join(', ')}
          {records.length > 5 ? ` and ${records.length - 5} more` : ''}
        </p>
      ) : null}
      <Field label="Type confirm to delete">
        <input value={phrase} onChange={(event) => setPhrase(event.target.value)} autoComplete="off" disabled={busy} autoFocus />
      </Field>
      {busy ? (
        <p role="status" className="muted">Processed {completed} of {remaining.length}…</p>
      ) : failures.size > 0 ? (
        <>
          <Banner tone="error">{records.length - remaining.length} deleted. {remaining.length} could not finish. You can retry the remaining records.</Banner>
          <ul className="deletion-failures muted">
            {remaining.slice(0, 5).map((student) => (
              <li key={student.id}>{student.full_name}: {messageFrom(failures.get(student.id))}</li>
            ))}
            {remaining.length > 5 ? <li>And {remaining.length - 5} more.</li> : null}
          </ul>
        </>
      ) : null}
    </Modal>
  )
}
