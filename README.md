# Guidance Record and Status System

School counselors use this app to keep a private record for each student: who they are, what has happened, what sanctions were decided, what the counselor and student are working toward, and what was said in each session. A status shows whether the record is under assessment, for counseling, cleared, or for recommendation.

## Records and statuses

Each student profile has four sections:

- **Student information** — name, grade, section, age, emergency contact.
- **Case history** — one combined record for the selected violations, narrative, optional sanctions, and sanction remarks. A case can have files attached.
- **Action plan** — goals the counselor and student set, such as attendance or anger management.
- **Session logs** — date, type (`routine`, `crisis`, `academic`), and a short note.

Status is one label on the student, plus a history of every change:

| Status | Meaning |
|---|---|
| Under Assessment | The incident is being reviewed. |
| For Counseling | Active counseling or follow-ups are required. |
| Cleared | The guidance case is resolved. |
| For Recommendation | Another school authority needs to recommend or take action. |

Adding **Conference with the parents** to a case raises an alert automatically. The dashboard lists unacknowledged conference alerts, and a counselor can acknowledge one after it has been seen.

## Cases, sanctions, and remarks

Common violations and sanctions are selected from checklists. One incident can include multiple violations. A case can be saved before a sanction is decided, then updated later:

- **Case** — prohibited items, bullying, cheating, physical abuse, frequent absences, behavioral concerns, or another violation.
- **Sanction** — student conference, parent conference, one-to-five-day suspension, transfer out, or another sanction.
- **Remarks** — Pending decision, Ongoing, or Completed, with optional details.

## Access and privacy

- **Counselor** — search students, open records, write cases, plans, sessions, and forms, change status, upload and print documents.
- **Admin** — same access, plus the ability to invite other staff.

There is no student or parent login. Parents receive a printed or downloaded call slip. A person can only sign in after a staff account has been set up for their email; anyone else has no access. Public sign-up stays off.

## Forms and the call slip

On a student record, **Create form** offers:

- **Call slip** — parent or guardian permission for the student to report to the guidance office at a scheduled time.
- **Waiver** — a short consent form with the student's information and signature lines.
- **Upload** — an existing file (a signed slip, a scanned waiver, any other case document) with a title and description.

Call slip, in order:

1. Counselor clicks **Create form**, then **Call slip**, on that student's record.
2. Counselor picks the date and time the student should come to the office.
3. The form fills itself in with the student's name, grade, section, age, and emergency contact. The counselor can correct the guardian name, and writes the reason for the call.
4. The app builds a one-page PDF: school and office name, student block, schedule, reason, and signature lines for the counselor, the guardian, and the student.
5. The counselor chooses **Print**, **Download**, **Attach to this record**, or any combination. Attaching stores the PDF securely and adds it to the student's documents list, tied to the call slip.

The waiver follows the same last step: preview, PDF, then print and/or attach.

## What's included

- **Sign in** — email and password.
- **Student list** — search by name or section; filter by status and by grade. Unacknowledged parent-conference alerts sit at the top.
- **Reporting overview** — student counts, status shares, and violation-tag percentages by school year, grade, gender, and section.
- **Year-end student list** — an Excel workbook grouped into grade-level sheets with student name, case, and year-end disposition.
- **Student record** — the four sections, the status control, documents, and **Create form**.
- **Call slip and waiver** — the flow above, opened from that student so the record is already chosen.
- **Alerts** — parent-conference cases only, with acknowledge.

For an existing Supabase project, run `supabase/combined-case-records.sql` once before deploying this version.