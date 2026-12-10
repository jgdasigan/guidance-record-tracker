import { formatClassSection, recorded } from '../lib/format.ts'
import type { Student } from '../lib/types.ts'

export function DocumentStudentDetails({ student, showContact = false }: { student: Student; showContact?: boolean }) {
  const fields = [
    { label: 'Student', value: student.full_name },
    { label: 'Grade and section', value: `${student.grade_level} · ${formatClassSection(student.section)}` },
    { label: 'Age', value: recorded(student.age) },
    ...(showContact ? [{ label: 'Contact number', value: recorded(student.emergency_contact_phone) }] : []),
  ]

  return (
    <dl className="record-info">
      {fields.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
