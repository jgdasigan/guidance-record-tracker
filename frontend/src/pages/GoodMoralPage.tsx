import { Link, useParams } from 'react-router-dom'
import { DateInput } from '../components/DateInput.tsx'
import { GeneratedDocument } from '../components/GeneratedDocument.tsx'
import { LoadingStatus } from '../components/LoadingStatus.tsx'
import { StudentBreadcrumbs } from '../components/StudentBreadcrumbs.tsx'
import { Banner, Field, PageHeader } from '../components/ui.tsx'
import { formatClassAdviser, todayInputValue } from '../lib/format.ts'
import { schoolYearOf } from '../lib/overview.ts'
import { useOffice } from '../office/OfficeContext.tsx'
import { renderGoodMoral, type GoodMoralPdfData } from '../pdf/goodMoral.ts'

const TITLE = 'Good Moral Certificate'

const FIELDS: { key: Exclude<keyof GoodMoralPdfData, 'issuedOn'>; label: string }[] = [
  { key: 'studentName', label: 'Student name' },
  { key: 'gradeLevel', label: 'Grade' },
  { key: 'classAdviser', label: 'Class adviser' },
  { key: 'schoolYear', label: 'School year' },
]

export function GoodMoralPage() {
  const { studentId = '' } = useParams()
  const { students, loading } = useOffice()
  const student = students.find((item) => item.id === studentId) ?? null

  if (loading) return <LoadingStatus>Loading student records…</LoadingStatus>
  if (!student) {
    return (
      <div className="page">
        <p>This student is not in your records.</p>
        <Link to="/students">Back to students</Link>
      </div>
    )
  }

  const issuedOn = todayInputValue()
  return (
    <div className="page narrow student-document">
      <StudentBreadcrumbs student={student} documentTitle={TITLE} />
      <PageHeader title={TITLE} lede="Review the student’s details, then preview and save the certificate to their record." />
      {student.status === 'cleared' ? (
        <GeneratedDocument
          key={student.id}
          studentId={student.id}
          studentName={student.full_name}
          docType="good_moral_certificate"
          title={TITLE}
          initialDraft={{
            studentName: student.full_name,
            gradeLevel: student.grade_level,
            schoolYear: schoolYearOf(`${issuedOn}T00:00:00`),
            issuedOn,
            classAdviser: formatClassAdviser(student.class_adviser) ?? '',
          }}
          renderPdf={renderGoodMoral}
          renderFields={(draft, update) => (
            <div className="split">
              {FIELDS.map(({ key, label }) => (
                <Field key={key} label={label}>
                  <input value={draft[key]} required onChange={(event) => (
                    update({ ...draft, [key]: event.target.value })
                  )} />
                </Field>
              ))}
              <DateInput label="Issue date" value={draft.issuedOn} onValueChange={(value) => update({ ...draft, issuedOn: value })} required />
            </div>
          )}
        />
      ) : (
        <Banner tone="warn">This certificate can only be issued when the student status is Cleared.</Banner>
      )}
    </div>
  )
}
