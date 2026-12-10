import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth/AuthContext.tsx'
import { LoadingStatus } from '../components/LoadingStatus.tsx'
import { Modal, useModal } from '../components/Modal.tsx'
import { Banner, EmptyState, Field, PageHeader } from '../components/ui.tsx'
import { downloadPdf } from '../lib/files.ts'
import { formatClassSection, messageFrom, todayInputValue } from '../lib/format.ts'
import {
  optionLabel,
  SEX_OPTIONS,
  sexLabel,
  STATUS_OPTIONS,
  statusLabel,
  VIOLATION_OPTIONS,
} from '../lib/labels.ts'
import {
  caseSchoolYear,
  filterStudents,
  formatPercent,
  gradeShares,
  gradeSort,
  indexCases,
  marksInYear,
  sectionShares,
  statusShares,
  violationShares,
  type CaseIndex,
  type CaseFilter,
  type SexFilter,
  type Share,
} from '../lib/overview.ts'
import { downloadYearEndStudentList } from '../lib/yearEndReport.ts'
import { useOffice } from '../office/OfficeContext.tsx'
import { renderOverviewReport } from '../pdf/overview.tsx'
import type { GuidanceStatus, Student, ViolationType } from '../lib/types.ts'

const STATUS_COLORS: Record<GuidanceStatus, string> = {
  under_assessment: 'var(--chart-amber)',
  for_counseling: 'var(--chart-rose)',
  cleared: 'var(--chart-green)',
  for_recommendation: 'var(--chart-blue)',
}

const CHART_COLORS = ['green', 'blue', 'amber', 'teal', 'rose', 'slate', 'olive', 'violet']

const CASE_FILTERS: { value: CaseFilter; label: string }[] = [
  { value: 'all', label: 'All records' },
  { value: 'case', label: 'Has a guidance case' },
  { value: 'sanction', label: 'Has a decided sanction' },
  { value: 'none', label: 'No guidance case' },
]

interface ReportFilters {
  year: string
  grade: string
  section: string
  sex: SexFilter
  status: GuidanceStatus | 'all'
  violations: ViolationType[]
}

export function OverviewPage() {
  const { profile } = useAuth()
  const { students, caseMarks: marks, school, loading, error } = useOffice()
  const [year, setYear] = useState('all')
  const [yearTouched, setYearTouched] = useState(false)
  const [grade, setGrade] = useState('all')
  const [sex, setSex] = useState<SexFilter>('all')
  const [section, setSection] = useState('all')
  const [caseHistory, setCaseHistory] = useState<CaseFilter>('all')
  const [reportError, setReportError] = useState<string | null>(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [listBusy, setListBusy] = useState(false)

  const caseIndex = useMemo(() => indexCases(marks), [marks])
  const years = useMemo(
    () => [...new Set(marks.map(caseSchoolYear))].sort().reverse(),
    [marks],
  )

  useEffect(() => {
    if (yearTouched || years.length === 0 || year !== 'all') return
    setYear(years[0])
  }, [year, yearTouched, years])

  const gradeOptions = useMemo(() => {
    const pool = filterStudents(students, caseIndex, {
      year,
      grade: 'all',
      sex,
      section: 'all',
      caseHistory,
    })
    return [...new Set(pool.map((student) => student.grade_level))].sort(gradeSort)
  }, [caseHistory, caseIndex, sex, students, year])

  const sectionOptions = useMemo(() => {
    const pool = filterStudents(students, caseIndex, {
      year,
      grade,
      sex,
      section: 'all',
      caseHistory,
    })
    return [...new Set(pool.map((student) => formatClassSection(student.section)))].sort((a, b) => a.localeCompare(b))
  }, [caseHistory, caseIndex, grade, sex, students, year])

  useEffect(() => {
    if (grade !== 'all' && !gradeOptions.includes(grade)) setGrade('all')
  }, [grade, gradeOptions])

  useEffect(() => {
    if (section !== 'all' && !sectionOptions.includes(section)) setSection('all')
  }, [section, sectionOptions])

  const filtered = useMemo(
    () => filterStudents(students, caseIndex, { year, grade, sex, section, caseHistory }),
    [caseHistory, caseIndex, grade, section, sex, students, year],
  )

  const statuses = useMemo(() => statusShares(filtered, STATUS_OPTIONS), [filtered])
  const grades = useMemo(() => gradeShares(filtered), [filtered])
  const sections = useMemo(
    () => (grade === 'all' ? [] : sectionShares(filtered)),
    [filtered, grade],
  )
  const violations = useMemo(
    () => violationShares(marks, filtered, year),
    [filtered, marks, year],
  )
  let withCase = 0
  let withSanction = 0
  for (const student of filtered) {
    const studentMarks = marksInYear(caseIndex, student.id, year)
    if (studentMarks.length === 0) continue
    withCase += 1
    if (studentMarks.some((mark) => mark.sanctions.length > 0)) withSanction += 1
  }

  const chart = grade === 'all'
    ? colorShares(grades)
    : statuses.map((row) => ({ ...row, color: STATUS_COLORS[row.key as GuidanceStatus] }))
  const focusLabel = grade === 'all' ? 'By grade' : `Grade ${grade}`

  async function downloadReport(reportFilters: ReportFilters): Promise<boolean> {
    if (!profile) return false
    setBusy(true)
    setReportError(null)
    try {
      const reportYear = reportFilters.year
      const reportStudents = studentsMatchingReportFilters(students, caseIndex, reportFilters)
      const selectedViolations = new Set(reportFilters.violations)
      const reportMarks = reportFilters.violations.length === 0
        ? marks
        : marks
          .filter((mark) => mark.violations.some((violation) => selectedViolations.has(violation)))
          .map((mark) => ({
            ...mark,
            violations: mark.violations.filter((violation) => selectedViolations.has(violation)),
          }))
      const reportCaseIndex = indexCases(reportMarks)
      const reportStatuses = statusShares(reportStudents, STATUS_OPTIONS)
      const reportGrades = gradeShares(reportStudents)
      const reportSections = reportFilters.grade === 'all' ? [] : sectionShares(reportStudents)
      let reportWithCase = 0
      let reportWithSanction = 0
      for (const student of reportStudents) {
        const studentMarks = marksInYear(reportCaseIndex, student.id, reportYear)
        if (studentMarks.length === 0) continue
        reportWithCase += 1
        if (studentMarks.some((mark) => mark.sanctions.length > 0)) reportWithSanction += 1
      }

      const blob = await renderOverviewReport({
        schoolName: school.school_name,
        officeName: school.office_name,
        preparedBy: profile.full_name,
        issuedAt: new Date(),
        year: reportYear === 'all' ? 'All years' : reportYear,
        grade: reportFilters.grade === 'all' ? 'All grades' : `Grade ${reportFilters.grade}`,
        sex: reportFilters.sex === 'all' ? 'All' : sexLabel(reportFilters.sex),
        section: reportFilters.section === 'all' ? 'All sections' : reportFilters.section,
        status: reportFilters.status === 'all' ? 'All statuses' : statusLabel(reportFilters.status),
        caseViolations: reportFilters.violations.length === 0
          ? 'All case violations'
          : reportFilters.violations
            .map((violation) => optionLabel(VIOLATION_OPTIONS, violation))
            .join(', '),
        studentCount: reportStudents.length,
        withCase: reportWithCase,
        withSanction: reportWithSanction,
        statuses: reportStatuses,
        grades: reportGrades,
        sections: reportSections,
        violations: violationShares(reportMarks, reportStudents, reportYear),
      })
      downloadPdf(blob, `guidance-dashboard-${todayInputValue()}.pdf`)
      return true
    } catch (caught) {
      setReportError(messageFrom(caught))
      return false
    } finally {
      setBusy(false)
    }
  }

  function downloadStudentList() {
    setListBusy(true)
    setReportError(null)
    try {
      downloadYearEndStudentList(students, marks, year)
    } catch (caught) {
      setReportError(messageFrom(caught))
    } finally {
      setListBusy(false)
    }
  }

  return (
    <div className="page workspace-page">
      <PageHeader
        title="Dashboard"
        actions={
          <>
            <button type="button" className="btn btn-ghost" disabled={listBusy || loading || year === 'all'} onClick={downloadStudentList}>
              {listBusy ? 'Preparing…' : 'Download student list'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || loading}
              onClick={() => {
                setReportError(null)
                setReportOpen(true)
              }}
            >
              Download report
            </button>
          </>
        }
      />
      {error ? <Banner tone="error">{error}</Banner> : null}
      {reportError ? <Banner tone="error">{reportError}</Banner> : null}
      {loading ? <LoadingStatus>Loading records…</LoadingStatus> : (
        <>
          <div className="overview-top">
            <div className="overview-selects">
              <AcademicYearField years={years} value={year} onChange={(value) => {
                setYearTouched(true)
                setYear(value)
              }} />
              <Field label="Grade">
                <select value={grade} onChange={(event) => setGrade(event.target.value)}>
                  <option value="all">All grades</option>
                  {gradeOptions.map((item) => <option key={item} value={item}>Grade {item}</option>)}
                </select>
              </Field>
            </div>
            <StatCard label="Student count" value={String(filtered.length)} icon="students" />
            <StatCard label="With a case history" value={String(withCase)} icon="cases" />
          </div>
          <section className="status-strip" aria-label="Status percentages">
            {statuses.map((item) => (
              <article key={item.key} className={`status-chip status-chip-${item.key}`}>
                <p>{item.label}</p>
                <strong>{formatPercent(item.percent)}</strong>
                <span className="status-count"> ({item.count})</span>
              </article>
            ))}
          </section>
          <section className="chart-card distribution-card">
            <div className="chart-head">
              <h2>{focusLabel}</h2>
              <div className="overview-filters">
                <ChartFilter<SexFilter>
                  label="Gender"
                  value={sex}
                  options={[{ value: 'all', label: 'All' }, ...SEX_OPTIONS]}
                  onChange={setSex}
                />
                <ChartFilter
                  label="Section"
                  value={section}
                  options={[{ value: 'all', label: 'All sections' }, ...sectionOptions.map((label) => ({ value: label, label }))]}
                  onChange={setSection}
                />
                <ChartFilter label="Case history" value={caseHistory} options={CASE_FILTERS} onChange={setCaseHistory} />
              </div>
              <p className="muted chart-count">{filtered.length} {filtered.length === 1 ? 'student' : 'students'}</p>
            </div>
            {filtered.length > 0 ? (
              <ShareChart slices={chart} />
            ) : !error ? (
              students.length === 0
                ? <EmptyState showIcon={false} title="No student records yet" description="Add student records to see the breakdown here." />
                : <EmptyState showIcon={false} title="No students match these filters" description="Adjust the dashboard filters to see a breakdown." />
            ) : null}
            {sections.length > 1 ? (
              <>
                <h3>Sections in grade {grade}</h3>
                <ShareBars slices={colorShares(sections)} />
              </>
            ) : null}
          </section>
          <section className="chart-card violation-card">
            <div className="chart-head">
              <div>
                <h2>Case violations</h2>
                <p className="muted">Percent of all selected violation tags in this view.</p>
              </div>
            </div>
            {violations.length > 0 ? (
              <ShareBars slices={colorShares(violations)} />
            ) : !error ? (
              marks.length === 0
                ? <EmptyState showIcon={false} title="No case violations yet" description="Violations will appear here as they are recorded in student cases." />
                : <EmptyState showIcon={false} title="No case violations match these filters" description="Try a different academic year or student filter." />
            ) : null}
          </section>
        </>
      )}
      {reportOpen ? (
        <ReportFilterDialog
          students={students}
          caseIndex={caseIndex}
          years={years}
          initialFilters={{ year, grade, section, sex, status: 'all', violations: [] }}
          busy={busy}
          error={reportError}
          onClose={() => setReportOpen(false)}
          onGenerate={downloadReport}
        />
      ) : null}
    </div>
  )
}

function AcademicYearField({ years, value, onChange }: { years: string[]; value: string; onChange: (year: string) => void }) {
  return (
    <Field label="Academic year">
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="all">All years</option>
        {years.map((year) => <option key={year} value={year}>{year}</option>)}
      </select>
    </Field>
  )
}

function ChartFilter<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  const selectedLabel = (options.find((option) => option.value === value) ?? options[0])?.label
  return (
    <Field label={label}>
      <select value={value} title={selectedLabel} onChange={(event) => onChange(event.target.value as T)}>
        <button type="button" className="overview-filter-value">{selectedLabel}</button>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </Field>
  )
}

function studentsMatchingReportFilters(
  students: Student[],
  caseIndex: CaseIndex,
  filters: ReportFilters,
): Student[] {
  return students.filter((student) => {
    if (filters.grade !== 'all' && student.grade_level !== filters.grade) return false
    if (filters.section !== 'all' && formatClassSection(student.section) !== filters.section) return false
    if (filters.sex !== 'all' && student.sex !== filters.sex) return false
    if (filters.status !== 'all' && student.status !== filters.status) return false
    if (filters.violations.length === 0) return true
    return marksInYear(caseIndex, student.id, filters.year).some((mark) => (
      mark.violations.some((violation) => filters.violations.includes(violation))
    ))
  })
}

function ReportFilterDialog({
  students,
  caseIndex,
  years,
  initialFilters,
  busy,
  error,
  onClose,
  onGenerate,
}: {
  students: Student[]
  caseIndex: CaseIndex
  years: string[]
  initialFilters: ReportFilters
  busy: boolean
  error: string | null
  onClose: () => void
  onGenerate: (filters: ReportFilters) => Promise<boolean>
}) {
  const [filters, setFilters] = useState(initialFilters)
  const modal = useModal(onClose, busy)
  const grades = useMemo(
    () => [...new Set(students.map((student) => student.grade_level))].sort(gradeSort),
    [students],
  )
  const sections = useMemo(
    () => [...new Set(
      students
        .filter((student) => filters.grade === 'all' || student.grade_level === filters.grade)
        .map((student) => formatClassSection(student.section)),
    )].sort((a, b) => a.localeCompare(b)),
    [filters.grade, students],
  )
  const matchingCount = studentsMatchingReportFilters(students, caseIndex, filters).length

  async function generate() {
    if (busy || modal.closing || matchingCount === 0) return
    if (await onGenerate(filters)) modal.close()
  }

  function toggleViolation(violation: ViolationType) {
    setFilters((current) => ({
      ...current,
      violations: current.violations.includes(violation)
        ? current.violations.filter((item) => item !== violation)
        : [...current.violations, violation],
    }))
  }

  return (
    <Modal
      dialog={modal}
      title="Report filters"
      description="Academic year limits case data. Select case violations to include only students with matching cases."
      size="wide"
      onSubmit={(event) => { event.preventDefault(); void generate() }}
      footerNote={<span aria-live="polite">{matchingCount} {matchingCount === 1 ? 'student matches' : 'students match'} these filters.</span>}
      actions={
        <>
          <button type="button" className="btn btn-ghost" onClick={modal.cancel} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy || matchingCount === 0}>
            {busy ? 'Generating…' : 'Generate report'}
          </button>
        </>
      }
    >
      <AcademicYearField years={years} value={filters.year}
        onChange={(year) => setFilters((current) => ({ ...current, year }))} />
      <div className="modal-fields modal-fields-two">
        <Field label="Grade">
          <select
            value={filters.grade}
            onChange={(event) => {
              const nextGrade = event.target.value
              const validSections = new Set(
                students
                  .filter((student) => nextGrade === 'all' || student.grade_level === nextGrade)
                  .map((student) => formatClassSection(student.section)),
              )
              setFilters((current) => ({
                ...current,
                grade: nextGrade,
                section: current.section === 'all' || validSections.has(current.section)
                  ? current.section
                  : 'all',
              }))
            }}
          >
            <option value="all">All grades</option>
            {grades.map((item) => <option key={item} value={item}>Grade {item}</option>)}
          </select>
        </Field>
        <Field label="Section">
          <select
            value={filters.section}
            onChange={(event) => setFilters((current) => ({ ...current, section: event.target.value }))}
          >
            <option value="all">All sections</option>
            {sections.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </Field>
        <Field label="Gender">
          <select
            value={filters.sex}
            onChange={(event) => setFilters((current) => ({
              ...current,
              sex: event.target.value as SexFilter,
            }))}
          >
            <option value="all">All genders</option>
            {SEX_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select
            value={filters.status}
            onChange={(event) => setFilters((current) => ({
              ...current,
              status: event.target.value as GuidanceStatus | 'all',
            }))}
          >
            <option value="all">All statuses</option>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </Field>
      </div>
      <fieldset className="modal-checklist">
        <legend>Case violations</legend>
        <div className="modal-check-options">
          <label className="modal-check-option">
            <input
              type="checkbox"
              checked={filters.violations.length === 0}
              onChange={() => setFilters((current) => ({ ...current, violations: [] }))}
            />
            <span>All case violations</span>
          </label>
          {VIOLATION_OPTIONS.map((option) => (
            <label key={option.value} className="modal-check-option">
              <input
                type="checkbox"
                checked={filters.violations.includes(option.value)}
                onChange={() => toggleViolation(option.value)}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error ? <Banner tone="error">{error}</Banner> : null}
    </Modal>
  )
}

type ChartShare = Share & { color: string }

function colorShares(rows: Share[]): ChartShare[] {
  return rows.map((row, index) => ({ ...row, color: `var(--chart-${CHART_COLORS[index % CHART_COLORS.length]})` }))
}

function ShareChart({ slices }: { slices: ChartShare[] }) {
  const largest = slices.reduce((best, slice) => (slice.count > best.count ? slice : best), slices[0])
  const positive = slices.filter((slice) => slice.count > 0)
  const total = positive.reduce((sum, slice) => sum + slice.count, 0)
  let offset = 0
  const segments = positive.map((slice) => {
    const length = (slice.count / total) * 100
    const gap = positive.length === 1 ? 0 : Math.min(1.5, length / 4)
    const segment = { ...slice, length: length - gap, offset: offset + gap / 2 }
    offset += length
    return segment
  })

  return (
    <div className="chart-layout">
      <div className="donut-wrap" aria-hidden="true">
        <div className="donut">
          <svg viewBox="0 0 200 200" className="donut-ring" focusable="false">
            <circle className="donut-track" cx="100" cy="100" r="84" />
            <g transform="rotate(-90 100 100)">
              {segments.map((segment) => (
                <circle key={segment.key} cx="100" cy="100" r="84" pathLength="100" stroke={segment.color}
                  strokeDasharray={`${segment.length} 100`} strokeDashoffset={-segment.offset} />
              ))}
            </g>
          </svg>
          <div className="donut-center">
            <strong>{formatPercent(largest?.percent ?? 0)}</strong>
            <span>{largest?.label ?? 'No records'}</span>
          </div>
        </div>
      </div>
      <ShareBars slices={slices} />
    </div>
  )
}

function ShareBars({ slices }: { slices: ChartShare[] }) {
  return (
    <ul className="bar-list">
      {slices.map((slice) => (
        <li key={slice.key} className="bar-row">
          <span className="bar-swatch" style={{ background: slice.color }} aria-hidden="true" />
          <span className="bar-label">{slice.label}</span>
          <div className="bar-track" aria-hidden="true">
            <div className="bar-fill" style={{ width: `${Math.max(slice.percent, slice.count > 0 ? 2 : 0)}%`, background: slice.color }} />
          </div>
          <span className="bar-pct">{formatPercent(slice.percent)}</span>
          <span className="bar-count">{slice.count}</span>
        </li>
      ))}
    </ul>
  )
}

function StatCard({ label, value, icon }: { label: string; value: string; icon: 'students' | 'cases' }) {
  return (
    <article className="stat-card">
      <span className="stat-icon" aria-hidden="true">
        {icon === 'students' ? <PeopleIcon /> : <FolderIcon />}
      </span>
      <div>
        <strong>{value}</strong>
        <span>{label}</span>
      </div>
    </article>
  )
}

function PeopleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.7">
      <circle cx="9" cy="8" r="2.2" />
      <circle cx="16" cy="9" r="1.8" />
      <path d="M4.8 17.5c.6-2.4 2.4-3.6 4.2-3.6s3.6 1.2 4.2 3.6" />
      <path d="M13.2 14.2c1.5-.3 3 .4 3.8 2.3" />
    </svg>
  )
}

function FolderIcon() {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M4 8.5h6l1.5-2H20v11H4v-9z" />
      <path d="M8 13.5h8" />
    </svg>
  )
}
