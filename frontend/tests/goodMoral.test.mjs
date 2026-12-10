import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { fillGoodMoralTemplate } from '../src/pdf/goodMoral.ts'

const template = await readFile(new URL('../src/assets/good-moral-template.pdf', import.meta.url))
const sample = {
  studentName: 'María de la Cruz',
  gradeLevel: 'Grade 7',
  schoolYear: '2026-2027',
  issuedOn: '2026-12-10',
  classAdviser: 'Ana P. Niño',
}

test('fills the certificate blanks and keeps the supplied enrollment wording', async () => {
  const blob = await fillGoodMoralTemplate(template, sample)
  assert.equal(blob.type, 'application/pdf')
  const loading = getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    standardFontDataUrl: fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url)).replaceAll('\\', '/'),
  })
  try {
    const pdf = await loading.promise
    assert.equal(pdf.numPages, 1)
    const page = await pdf.getPage(1)
    const { items } = await page.getTextContent()
    const text = items.map((item) => item.str ?? '').join(' ').replace(/\s+/g, ' ')
    assert.match(text, /is officially enrolled as Grade/)
    assert.match(text, /Not valid without seal/)

    for (const [value, xMin, xMax, baseline] of [
      [sample.studentName, 260, 459, 293.6],
      ['7', 190, 275, 314.63],
      [sample.schoolYear, 320, 411, 335.65],
      ['December 10, 2026', 170, 333, 504.95],
      [sample.classAdviser, 313, 524, 631.65],
    ]) {
      const field = items.find((item) => item.str === value && Math.abs(page.view[3] - item.transform[5] - baseline) < 1)
      assert.ok(field, `${value} should be on its template line`)
      assert.ok(field.transform[4] >= xMin && field.transform[4] + field.width <= xMax, `${value} should fit in the blank`)
    }
  } finally {
    await loading.destroy()
  }
})

test('rejects a missing adviser and a date that would be rolled into another month', async () => {
  await assert.rejects(fillGoodMoralTemplate(template, { ...sample, classAdviser: ' ' }), /Class adviser is required/)
  await assert.rejects(fillGoodMoralTemplate(template, { ...sample, issuedOn: '2026-02-31' }), /valid issue date/)
})
