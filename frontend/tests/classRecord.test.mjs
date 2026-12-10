import assert from 'node:assert/strict'
import test from 'node:test'
import xlsx from 'xlsx'
import { parseClassRecord, planRosterImport } from '../src/lib/classRecord.ts'
import { formatClassAdviser } from '../src/lib/format.ts'
import { filterStudents, indexCases, sectionShares } from '../src/lib/overview.ts'
import { studentNameParts } from '../src/lib/studentName.ts'

const { utils, write } = xlsx

function classSheet(adviser) {
  const sheet = utils.aoa_to_sheet([])
  utils.sheet_add_aoa(sheet, [[adviser], [], [7], ['Rizal']], { origin: 'E23' })
  utils.sheet_add_aoa(sheet, [['Sample Student']], { origin: 'K11' })
  utils.sheet_add_aoa(sheet, [['Another Student']], { origin: 'N11' })
  return sheet
}

test('reads the adviser from INPUT DATA E23 and keeps it in the import plan', () => {
  const workbook = utils.book_new()
  utils.book_append_sheet(workbook, classSheet('Other Adviser'), 'Summary')
  utils.book_append_sheet(workbook, classSheet(' María\u00a0  P. Niño '), 'INPUT DATA')
  const roster = parseClassRecord(write(workbook, { type: 'array', bookType: 'xlsx' }), 'class.xlsx')
  assert.equal(roster.classAdviser, 'María P. Niño')
  const plan = planRosterImport(roster, [{ full_name: 'Sample Student', grade_level: '7', section: 'Rizal' }])
  assert.equal(plan.classAdviser, 'María P. Niño')
  assert.equal(plan.alreadyRecorded, 1)
  assert.deepEqual(plan.toAdd, [{ name: 'Another Student', sex: 'female' }])
})

test('capitalizes imported adviser names and initials without changing other fields', () => {
  const workbook = utils.book_new()
  utils.book_append_sheet(workbook, classSheet('MARÍA P. NIÑO'), 'INPUT DATA')
  const roster = parseClassRecord(write(workbook, { type: 'array', bookType: 'xlsx' }), 'class.xlsx')
  assert.equal(roster.classAdviser, 'María P. Niño')
  assert.equal(planRosterImport(roster, []).classAdviser, 'María P. Niño')
  assert.equal(roster.section, 'Rizal')
  assert.equal(roster.learners[0].name, 'Sample Student')
})

test('formats existing advisers stored in lowercase or sentence case', () => {
  assert.equal(formatClassAdviser('Benjamin l. manomboc'), 'Benjamin L. Manomboc')
  assert.equal(formatClassAdviser('  maría p. niño  '), 'María P. Niño')
  assert.equal(formatClassAdviser('María P. Niño'), 'María P. Niño')
  assert.equal(formatClassAdviser('María de la Cruz'), 'María de la Cruz')
  assert.equal(formatClassAdviser('Ana McDonald'), 'Ana McDonald')
  assert.equal(formatClassAdviser('  '), null)
})

test('an empty adviser cell does not block a CSV import', () => {
  const sheet = classSheet('')
  utils.sheet_add_aoa(sheet, [['SPECIAL SCIENCE']], { origin: 'E26' })
  utils.sheet_add_aoa(sheet, [['SAMPLE STUDENT']], { origin: 'K11' })
  const csv = utils.sheet_to_csv(sheet, { range: 'A1:N26' })
  const { classAdviser, section, learners } = parseClassRecord(new TextEncoder().encode(csv).buffer, 'class.csv')
  assert.equal(classAdviser, null)
  assert.equal(section, 'Special science')
  assert.equal(learners[0].name, 'Sample Student')
  assert.equal(learners.length, 2)
})

test('extracts names from both Excel roster columns and keeps surname-first display', () => {
  const sheet = classSheet('')
  utils.sheet_add_aoa(sheet, [['RIZAL']], { origin: 'E26' })
  utils.sheet_add_aoa(sheet, [
    ['DELA CRUZ, JUAN MIGUEL, DE LOS REYES'],
    ['SANTOS, MARIA ISABEL'],
  ], { origin: 'K11' })
  utils.sheet_add_aoa(sheet, [
    ['SAMPLE, ANA PAULA P.'],
    ['SAMPLE, ANA PAULA, P.'],
  ], { origin: 'N11' })
  const book = utils.book_new()
  utils.book_append_sheet(book, sheet, 'INPUT DATA')
  const roster = parseClassRecord(write(book, { type: 'array', bookType: 'xlsx' }), 'class.xlsx')
  const [male, noMiddle, singleComma, doubleComma] = roster.learners
  assert.equal(roster.section, 'Rizal')
  assert.deepEqual(male.nameParts, { last_name: 'Dela Cruz', first_name: 'Juan Miguel', middle_name: 'De Los Reyes' })
  assert.deepEqual(noMiddle.nameParts, { last_name: 'Santos', first_name: 'Maria Isabel', middle_name: null })
  assert.deepEqual(singleComma.nameParts, { last_name: 'Sample', first_name: 'Ana Paula', middle_name: 'P.' })
  assert.equal(singleComma.name, 'Sample, Ana Paula, P.')
  assert.deepEqual(doubleComma, singleComma)
  const plan = planRosterImport(roster, [{ full_name: 'SAMPLE, ANA PAULA P.', grade_level: '7', section: 'RIZAL' }])
  assert.equal(plan.alreadyRecorded, 1)
  assert.equal(plan.repeatedInFile, 1)
  assert.equal(plan.toAdd.length, 2)
})

test('preserves mixed-case names and normalizes accented and hyphenated all-caps names', () => {
  const sheet = classSheet('Sample Adviser')
  utils.sheet_add_aoa(sheet, [['Science and Technology']], { origin: 'E26' })
  utils.sheet_add_aoa(sheet, [["O'NEILL, ANA-MARÍA, Ñ."], ['McDonald, Juan Miguel, P.']], { origin: 'K11' })
  const book = utils.book_new()
  utils.book_append_sheet(book, sheet, 'INPUT DATA')
  const { section, learners } = parseClassRecord(write(book, { type: 'array', bookType: 'xlsx' }), 'class.xlsx')
  assert.equal(section, 'Science and Technology')
  assert.equal(learners[0].name, "O'Neill, Ana-María, Ñ.")
  assert.equal(learners[1].name, 'McDonald, Juan Miguel, P.')
})

test('groups uppercase legacy sections with normalized imports in dashboard filters and reports', () => {
  const students = [{ section: 'GENEROSITY' }, { section: 'Generosity' }, { section: 'Rizal' }]
  const filters = { year: 'all', grade: 'all', sex: 'all', section: 'Generosity', caseHistory: 'all' }
  const matching = filterStudents(students, indexCases([]), filters)
  assert.deepEqual(matching, students.slice(0, 2))
  assert.deepEqual(sectionShares(matching), [{ key: 'Generosity', label: 'Generosity', count: 2, percent: 100 }])
})

test('opens old imported names correctly and prefers explicitly stored name parts', () => {
  assert.deepEqual(studentNameParts({ full_name: 'SAMPLE, ANA PAULA P.' }), {
    last_name: 'SAMPLE', first_name: 'ANA PAULA', middle_name: 'P.',
  })
  assert.deepEqual(studentNameParts({
    full_name: 'DELA CRUZ, MA. TERESA P.',
    first_name: 'MA. TERESA P.', last_name: 'DELA CRUZ', middle_name: null,
  }), {
    last_name: 'DELA CRUZ', first_name: 'MA. TERESA P.', middle_name: null,
  })
  assert.deepEqual(studentNameParts({ full_name: 'Juan P. Santos' }), {
    last_name: 'Santos', first_name: 'Juan', middle_name: 'P.',
  })
})
