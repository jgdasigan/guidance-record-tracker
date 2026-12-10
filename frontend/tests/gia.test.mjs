import assert from 'node:assert/strict'
import test from 'node:test'
import { answerGiaQuestion } from '../src/lib/gia.ts'

const ana = { id: 'ana', full_name: 'Ana Dela Cruz', grade_level: '10', section: 'A', status: 'cleared' }
const ben = { id: 'ben', full_name: 'Ben Reyes', grade_level: '11', section: 'B', status: 'for_counseling' }
const caseNote = {
  title: 'Classroom follow-up',
  occurred_on: '2026-11-12',
  created_at: '2026-11-13T00:00:00Z',
  violations: ['behavioral_concerns'],
  sanction_progress: 'ongoing',
}
const emptyDetail = { cases: [], plans: [], sessions: [], documents: [], callSlips: [], waivers: [] }

function context(overrides = {}) {
  return {
    students: [ana, ben],
    openAlerts: [{ student_id: ana.id, student_name: ana.full_name, message: 'Parent conference requested.' }],
    loadDetail: () => assert.fail('This question should not request student history'),
    ...overrides,
  }
}

test('reports student record totals and school-wide alerts from the supplied data', async () => {
  const summary = await answerGiaQuestion('Summarize the student records', context())
  assert.equal(summary.title, 'Student records summary')
  assert.equal(summary.text, '2 student records.')
  assert.equal(summary.textFormat, undefined)
  assert.ok(summary.items.includes('Cleared: 1'))
  assert.ok(summary.links.some(({ to }) => to === '/dashboard'))
  assert.deepEqual(await answerGiaQuestion('Summarize the student roster', context()), summary)
  const alerts = await answerGiaQuestion('Show school-wide open alerts', context({ activeStudentId: ben.id }))
  assert.deepEqual(alerts.items, ['Ana Dela Cruz: Parent conference requested.'])
})

test('uses the open route for this student and the last answer for pronouns', async () => {
  const requested = []
  const records = context({
    activeStudentId: ana.id,
    previousStudentId: ben.id,
    loadDetail: async (id) => {
      requested.push(id)
      return { ...emptyDetail, cases: [caseNote] }
    },
  })
  const cases = await answerGiaQuestion('Show recent cases for this student', records)
  assert.match(cases.items[0], /Classroom follow-up · Behavioral concerns · Ongoing/)
  assert.equal(cases.links[0].to, '/students/ana')
  const plans = await answerGiaQuestion('Show their action plans', records)
  assert.equal(plans.title, 'Ben Reyes · Action plans')
  assert.deepEqual(requested, ['ana', 'ben'])
})

test('does not silently use the open record when a named student is unmatched', async () => {
  const answer = await answerGiaQuestion('Show recent cases for Unknown Student', context({ activeStudentId: ana.id }))
  assert.match(answer.text, /couldn’t find that student in the records/)
  assert.equal(answer.studentId, undefined)
})

test('offers record links for ambiguous names instead of fetching private details', async () => {
  const duplicate = { ...ana, id: 'ana-b', section: 'B' }
  const answer = await answerGiaQuestion('Find student Ana Dela Cruz', context({ students: [ana, duplicate] }))
  assert.match(answer.text, /More than one/)
  assert.deepEqual(answer.links.map(({ to }) => to), ['/students/ana', '/students/ana-b'])
})

test('finds a named student with accents and links to the existing forms', async () => {
  const lookup = await answerGiaQuestion('Find student Ána Dela Cruz', context())
  assert.equal(lookup.studentId, 'ana')
  assert.ok(lookup.items.includes('Guidance status: Cleared'))
  const callSlip = await answerGiaQuestion('Create a call slip for Ana Dela Cruz', context())
  assert.ok(callSlip.links.some(({ to }) => to === '/students/ana/call-slip'))
})

test('requires a record context before loading student detail', async () => {
  const answer = await answerGiaQuestion('Summarize this student', context())
  assert.match(answer.text, /Open a student record/)
  assert.deepEqual(answer.links.map(({ to }) => to), ['/students'])
})

test('the student records analysis prompt does not reuse the previous student', async () => {
  const analysis = '**Next step:** Review the open alert.\n\n- Check its recorded status.'
  const answer = await answerGiaQuestion('Analyze the student records', context({
    previousStudentId: ana.id,
    analyze: async (input) => {
      assert.deepEqual(input, {
        scope: 'roster',
        focus: 'overview',
        metrics: { cleared: 1, under_assessment: 0, for_counseling: 1, for_recommendation: 0, open_alerts: 1 },
      })
      return { text: analysis }
    },
  }))
  assert.equal(answer.text, analysis)
  assert.equal(answer.textFormat, 'markdown')
  assert.ok(answer.items.includes('Cleared: 1'))
  assert.ok(answer.links.some(({ to }) => to === '/dashboard'))
})

test('analyzes a record using just counts and status and preserves the local answer on failure', async () => {
  const answer = await answerGiaQuestion('Analyze cases in the student records for Ana Dela Cruz', context({
    loadDetail: async (id) => {
      assert.equal(id, ana.id)
      return { ...emptyDetail, cases: [{ ...caseNote, narrative: 'Private case notes.' }] }
    },
    analyze: async (input) => {
      assert.deepEqual(input, {
        scope: 'record', focus: 'cases', status: 'cleared',
        metrics: { cases: 1, active_plans: 0, sessions: 0, documents: 0, open_alerts: 1 },
      })
      throw new Error('Analysis unavailable.')
    },
  }))
  assert.equal(answer.text, 'Analysis unavailable.')
  assert.equal(answer.textFormat, undefined)
  assert.ok(answer.items.includes('Cases: 1'))
  assert.equal(answer.links[0].to, '/students/ana')
})
