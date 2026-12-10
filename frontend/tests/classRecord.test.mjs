import assert from 'node:assert/strict'
import test from 'node:test'
import xlsx from 'xlsx'
import { parseClassRecord, planRosterImport } from '../src/lib/classRecord.ts'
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

test('an empty adviser cell does not block a CSV import', () => {
  const csv = utils.sheet_to_csv(classSheet(''), { range: 'A1:N26' })
  const { classAdviser, learners } = parseClassRecord(new TextEncoder().encode(csv).buffer, 'class.csv')
  assert.equal(classAdviser, null)
  assert.equal(learners.length, 2)
})

test('extracts names from both Excel roster columns and keeps surname-first display', () => {
  const sheet = classSheet('')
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
  assert.deepEqual(male.nameParts, { last_name: 'DELA CRUZ', first_name: 'JUAN MIGUEL', middle_name: 'DE LOS REYES' })
  assert.deepEqual(noMiddle.nameParts, { last_name: 'SANTOS', first_name: 'MARIA ISABEL', middle_name: null })
  assert.deepEqual(singleComma.nameParts, { last_name: 'SAMPLE', first_name: 'ANA PAULA', middle_name: 'P.' })
  assert.equal(singleComma.name, 'SAMPLE, ANA PAULA, P.')
  assert.deepEqual(doubleComma, singleComma)
  const plan = planRosterImport(roster, [{ full_name: 'SAMPLE, ANA PAULA P.', grade_level: '7', section: 'Rizal' }])
  assert.equal(plan.alreadyRecorded, 1)
  assert.equal(plan.repeatedInFile, 1)
  assert.equal(plan.toAdd.length, 2)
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
