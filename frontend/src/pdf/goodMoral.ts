import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib'

export const GOOD_MORAL_SCHOOL = 'Napindan Integrated School'

export interface GoodMoralPdfData {
  studentName: string
  gradeLevel: string
  schoolYear: string
  issuedOn: string
  classAdviser: string
}

// These lines are measured from the top left of the supplied certificate, in PDF points.
const FIELDS = {
  studentName: { label: 'Student name', left: 260.67, right: 458.67, baseline: 293.6 },
  gradeLevel: { label: 'Grade', left: 190.4, right: 274.4, baseline: 314.63 },
  schoolYear: { label: 'School year', left: 320.13, right: 410.13, baseline: 335.65 },
  issuedOn: { label: 'Issue date', left: 170.58, right: 332.58, baseline: 504.95 },
  classAdviser: { label: 'Class adviser', left: 313.53, right: 523.53, baseline: 631.65 },
}

export async function renderGoodMoral(data: GoodMoralPdfData): Promise<Blob> {
  const response = await fetch(new URL('../assets/good-moral-template.pdf', import.meta.url))
  if (!response.ok) throw new Error('Could not load the Good Moral Certificate template.')
  return fillGoodMoralTemplate(await response.arrayBuffer(), data)
}

export async function fillGoodMoralTemplate(template: ArrayBuffer | Uint8Array, data: GoodMoralPdfData): Promise<Blob> {
  const document = await PDFDocument.load(template)
  const page = document.getPage(0)
  const regular = await document.embedFont(StandardFonts.TimesRoman)
  const bold = await document.embedFont(StandardFonts.TimesRomanBold)

  drawField(page, bold, FIELDS.studentName, data.studentName)
  drawField(page, regular, FIELDS.gradeLevel, data.gradeLevel.replace(/^grade(?=[\s\d-])[\s-]*/i, ''))
  drawField(page, regular, FIELDS.schoolYear, data.schoolYear)
  drawField(page, regular, FIELDS.issuedOn, formatIssueDate(data.issuedOn))
  drawField(page, bold, FIELDS.classAdviser, data.classAdviser)

  document.setTitle(`Good Moral Certificate - ${data.studentName}`)
  const bytes = await document.save()
  return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' })
}

function drawField(page: PDFPage, font: PDFFont, field: typeof FIELDS.studentName, value: string) {
  const text = value.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (!text) throw new Error(`${field.label} is required.`)

  let unitWidth: number
  try {
    unitWidth = font.widthOfTextAtSize(text, 1)
  } catch {
    throw new Error(`${field.label} contains characters the certificate font cannot display.`)
  }
  const size = Math.min(12, (field.right - field.left - 4) / unitWidth)
  if (size < 7) throw new Error(`${field.label} is too long to print legibly on the certificate.`)

  page.drawText(text, {
    x: (field.left + field.right - unitWidth * size) / 2,
    y: page.getHeight() - field.baseline,
    font,
    size,
  })
}

function formatIssueDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('Choose a valid issue date.')
  }
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(date)
}
