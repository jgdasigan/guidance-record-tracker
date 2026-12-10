import { Link } from 'react-router-dom'
import type { Student } from '../lib/types.ts'

function Chevron() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 4 4 4-4 4" />
    </svg>
  )
}

export function StudentBreadcrumbs({
  student,
  documentTitle,
}: {
  student: Pick<Student, 'id' | 'full_name'>
  documentTitle?: string
}) {
  return (
    <nav className="student-breadcrumbs" aria-label="Breadcrumb">
      <ol>
        <li>
          <Link to="/students">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M13 8H3m4-4L3 8l4 4" />
            </svg>
            Students
          </Link>
        </li>
        <li>
          <Chevron />
          {documentTitle ? (
            <Link to={`/students/${student.id}`}>{student.full_name}</Link>
          ) : (
            <span aria-current="page">{student.full_name}</span>
          )}
        </li>
        {documentTitle ? (
          <li>
            <Chevron />
            <span aria-current="page">{documentTitle}</span>
          </li>
        ) : null}
      </ol>
    </nav>
  )
}
