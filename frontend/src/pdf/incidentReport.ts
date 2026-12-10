import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib'
import type { IncidentReportDraft, IncidentReportValues } from '../lib/types.ts'

type Slots = [left: number, right: number, ...baselines: number[]]

// Coordinates in points from the top left of the supplied DepEd form.
const FIELDS: Record<string, Slots> = {
  report_date: [52.25, 209, 166.92],
  incident_when: [303.33, 460, 166.92],
  location: [52.25, 209, 191.55],
  grade_section: [303.33, 460, 191.55],
  student_name: [52.25, 209, 216.15],
  age: [303.33, 460, 216.15],
  staff_involved: [52.25, 206, 259.98],
  others_involved: [303.33, 457, 259.98],
  witness_one: [52.25, 206, 283.4],
  witness_two: [303.33, 457, 283.4],
  guardian_contact: [52.25, 206, 306.83],
  contact_method: [303.33, 457, 306.83],
  what_happened: [46.85, 481.97, 348.25, 357.25, 365.65],
  how_happened: [46.85, 481.97, 386.07, 395.07, 404.1],
  people_present: [46.85, 481.97, 424.5, 433.5],
  other_action: [345, 484.59, 505.57],
  action_details: [46.85, 481.97, 530.77, 543.4],
  recommendations: [46.85, 481.97, 575.2, 587.83, 600.42],
  other_attachment: [426, 482.25, 645.47],
  // Keep the signature lines available for handwriting when no signature is entered.
  prepared_by: [52.25, 176.35, 691],
  preparer_signature: [52.25, 176.35, 711],
  preparer_role: [103, 180.55, 731.93],
  prepared_on: [80, 154.27, 742.72],
  reviewed_by: [219.83, 343.92, 691],
  reviewer_signature: [219.83, 343.92, 716],
  reviewed_on: [247, 321.85, 737.33],
  acknowledged_by: [387.4, 511.5, 691],
  acknowledger_signature: [387.4, 511.5, 716],
  acknowledged_on: [415, 489.42, 737.33],
}

const CHECKBOXES: Record<string, Record<string, [number, number]>> = {
  actions: {
    first_aid: [52.25, 464.13],
    health_room: [303.33, 464.13],
    parent_notified: [52.25, 477.95],
    guidance_office: [303.33, 477.95],
    spoke_to_student: [52.25, 491.75],
    school_head_notified: [303.33, 491.75],
    separated_students: [52.25, 505.57],
    other: [303.33, 505.57],
  },
  attachments: {
    student_statement: [52.25, 632.25],
    witness_statement: [219.83, 632.25],
    photos: [387.4, 632.25],
    medical_record: [52.25, 645.47],
    contact_proof: [219.83, 645.47],
    other: [387.4, 645.47],
  },
}

export async function renderIncidentReport(schema: IncidentReportDraft, values: IncidentReportValues): Promise<Blob> {
  const response = await fetch(new URL('../assets/incident-report-template.pdf', import.meta.url))
  if (!response.ok) throw new Error('Could not load the Incident Report template.')
  return fillIncidentReportTemplate(await response.arrayBuffer(), schema, values)
}

export async function fillIncidentReportTemplate(
  template: Uint8Array | ArrayBuffer, schema: IncidentReportDraft, values: IncidentReportValues,
): Promise<Blob> {
  if (schema.schemaVersion !== 1) throw new Error('This incident report template is out of date. Reload the page.')
  const pdf = await PDFDocument.load(template)
  const page = pdf.getPage(0)
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const overflow: { label: string; text: string }[] = []

  for (const { fields } of schema.sections) {
    for (const field of fields) {
      const value = values[field.key]
      if (field.kind === 'checklist' && Array.isArray(value)) {
        for (const checked of value) {
          const position = CHECKBOXES[field.key]?.[checked]
          if (position) drawTick(page, ...position)
        }
        continue
      }
      if (typeof value !== 'string' || !value.trim()) continue
      if (field.key === 'other_action' && !values.actions?.includes('other')) continue
      if (field.key === 'other_attachment' && !values.attachments?.includes('other')) continue
      const slots = FIELDS[field.key]
      if (!slots) throw new Error(`The PDF has no space for ${field.label}.`)
      const [left, right, ...baselines] = slots
      const text = value.normalize('NFC').trim()
      try {
        const lines = wrap(text, font, 8, right - left - 3)
        if (lines.length > baselines.length) {
          overflow.push({ label: field.label, text })
          baselines.slice(0, -1).forEach((baseline, index) => {
            draw(page, font, lines[index], left + 1, baseline - 1, 8)
          })
          draw(page, font, 'See continuation', left + 1, baselines.at(-1)! - 1, 7)
        } else {
          lines.forEach((line, index) => draw(page, font, line, left + 1, baselines[index] - 1, 8))
        }
      } catch {
        throw new Error(`${field.label} contains characters the report font cannot display.`)
      }
    }
  }

  if (overflow.length) {
    addContinuation(pdf, page, font, bold, overflow)
  }
  pdf.setTitle('Incident Report')
  const bytes = await pdf.save()
  return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' })
}

function draw(page: PDFPage, font: PDFFont, text: string, x: number, baseline: number, size: number) {
  if (text) page.drawText(text, { x, y: page.getHeight() - baseline, size, font })
}

function drawTick(page: PDFPage, x: number, baseline: number) {
  const y = page.getHeight() - baseline
  const start = { x: x + 1.4, y: y + 3.5 }
  const middle = { x: x + 3, y: y + 1.8 }
  const end = { x: x + 6.4, y: y + 6.1 }
  page.drawLine({ start, end: middle, thickness: 0.9 })
  page.drawLine({ start: middle, end, thickness: 0.9 })
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const fits = (value: string) => font.widthOfTextAtSize(value, size) <= width
  return text.split(/\r\n?|\n|\u2028|\u2029/).flatMap((paragraph) => {
    const lines: string[] = []
    let line = ''
    for (const word of paragraph.trim().split(/\s+/)) {
      const combined = line ? `${line} ${word}` : word
      if (fits(combined)) {
        line = combined
        continue
      }
      if (line) lines.push(line)
      line = ''
      for (const character of word) {
        if (!fits(line + character)) {
          lines.push(line)
          line = ''
        }
        line += character
      }
    }
    lines.push(line)
    return lines
  })
}

function addContinuation(
  pdf: PDFDocument, template: PDFPage, font: PDFFont, bold: PDFFont, fields: { label: string; text: string }[],
) {
  const { width, height } = template.getSize()
  const margin = 47
  const firstLine = 80
  const bottom = height - margin
  const leading = 14
  let page = newPage()
  let baseline = firstLine

  function newPage() {
    const next = pdf.addPage([width, height])
    draw(next, bold, 'Incident Report - Continuation', margin, 55, 14)
    draw(next, font, `Page ${pdf.getPageCount()}`, margin, height - 23, 9)
    return next
  }

  for (const { label, text } of fields) {
    const lines = wrap(text, font, 10, width - margin * 2)
    if (baseline + leading > bottom) {
      page = newPage()
      baseline = firstLine
    }
    draw(page, bold, label, margin, baseline, 10)
    baseline += leading
    for (const line of lines) {
      if (baseline > bottom) {
        page = newPage()
        draw(page, bold, `${label} (continued)`, margin, firstLine, 10)
        baseline = firstLine + leading
      }
      draw(page, font, line, margin, baseline, 10)
      baseline += leading
    }
    baseline += leading
  }
}
