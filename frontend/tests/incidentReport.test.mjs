import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { fillIncidentReportTemplate } from '../src/pdf/incidentReport.ts'

const template = await readFile(new URL('../src/assets/incident-report-template.pdf', import.meta.url))
const draft = {
  schemaVersion: 1,
  sections: [{ title: 'Details', fields: [
    { key: 'student_name', label: 'Student name', kind: 'text' },
    { key: 'what_happened', label: 'What happened?', kind: 'textarea' },
    { key: 'actions', label: 'Actions taken', kind: 'checklist' },
    { key: 'other_action', label: 'Other action', kind: 'text' },
    { key: 'attachments', label: 'Documents included', kind: 'checklist' },
    { key: 'other_attachment', label: 'Other supporting document', kind: 'text' },
    { key: 'prepared_by', label: 'Prepared by', kind: 'text' },
    { key: 'preparer_signature', label: 'Preparer signature', kind: 'text' },
    { key: 'reviewer_signature', label: 'Reviewer signature', kind: 'text' },
    { key: 'acknowledger_signature', label: 'School head signature', kind: 'text' },
  ] }],
}

async function inspect(values, inspectPdf) {
  const blob = await fillIncidentReportTemplate(template, draft, values)
  assert.equal(blob.type, 'application/pdf')
  const loading = getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    standardFontDataUrl: fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url)).replaceAll('\\', '/'),
  })
  try {
    return await inspectPdf(await loading.promise)
  } finally {
    await loading.destroy()
  }
}

test('preserves the Filipino template and overlays the student, narrative, and preparer', async () => {
  await inspect({
    student_name: 'María de la Cruz',
    what_happened: 'Reported near the courtyard.',
    prepared_by: 'Ana P. Niño',
    preparer_signature: 'Ana Niño',
    reviewer_signature: 'Maria Santos',
    acknowledger_signature: 'Juan Cruz',
    other_action: 'Unchecked action must not print',
  }, async (pdf) => {
    assert.equal(pdf.numPages, 1)
    const page = await pdf.getPage(1)
    const { items } = await page.getTextContent()
    const text = items.map((item) => item.str).join(' ')
    assert.match(text, /NAPINDAN INTEGRATED SCHOOL/)
    assert.match(text, /ULAT NG INSIDENTE/)
    assert.doesNotMatch(text, /Unchecked action must not print/)
    for (const [value, xMin, xMax, baseline] of [
      ['María de la Cruz', 52.25, 209, 215.15],
      ['Reported near the courtyard.', 46.85, 481.97, 347.25],
      ['Ana P. Niño', 52.25, 176.35, 690],
      ['Ana Niño', 52.25, 176.35, 710],
      ['Maria Santos', 219.83, 343.92, 715],
      ['Juan Cruz', 387.4, 511.5, 715],
    ]) {
      const field = items.find((item) => item.str === value)
      assert.ok(field, `${value} should be on the form`)
      assert.ok(Math.abs(page.view[3] - field.transform[5] - baseline) < 1)
      assert.ok(field.transform[4] >= xMin && field.transform[4] + field.width <= xMax)
    }
  })
})

test('marks only selected checkboxes and fills both selected other entries', async () => {
  async function strokes(pdf) {
    const page = await pdf.getPage(1)
    const { fnArray, argsArray } = await page.getOperatorList()
    return fnArray.filter((op, index) => op === OPS.stroke || (op === OPS.constructPath && argsArray[index][0] === OPS.stroke)).length
  }
  const blank = await inspect({}, strokes)
  await inspect({
    actions: ['first_aid', 'other'],
    other_action: 'Consulted nurse',
    attachments: ['other'],
    other_attachment: 'Case notes',
  }, async (pdf) => {
    assert.equal(await strokes(pdf), blank + 6)
    const { items } = await (await pdf.getPage(1)).getTextContent()
    assert.ok(items.some((item) => item.str === 'Consulted nurse'))
    assert.ok(items.some((item) => item.str === 'Case notes'))
  })
})

test('prints a full-length case narrative across continuation pages without dropping text', async () => {
  const narrative = Array.from({ length: 1300 }, (_, index) => `Entry${index}`).join(' ')
  await inspect({ what_happened: narrative }, async (pdf) => {
    assert.ok(pdf.numPages > 2)
    const first = await (await pdf.getPage(1)).getTextContent()
    assert.ok(first.items.some((item) => item.str === 'See continuation'))
    const parts = []
    for (let index = 2; index <= pdf.numPages; index++) {
      const { items } = await (await pdf.getPage(index)).getTextContent()
      parts.push(items.map((item) => item.str).join(' '))
    }
    assert.equal(parts.join(' ').match(/Entry\d+/g).join(' '), narrative)
  })
})
