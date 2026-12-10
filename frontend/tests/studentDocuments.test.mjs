import assert from 'node:assert/strict'
import test from 'node:test'
import { organizeStudentDocuments } from '../src/lib/studentDocuments.ts'

function document(id, doc_type, extension = 'pdf') {
  return { id, doc_type, storage_path: `${id}.${extension}`, title: id }
}

test('keeps form attachments in their own sections and prioritizes generated reports in Files', () => {
  const uploadedPhoto = document('photo', 'other', 'png')
  const linkedSlip = document('linked-slip', 'call_slip')
  const legacyWaiver = document('linked-waiver', 'other')
  const looseSlip = document('uploaded-slip', 'call_slip')
  const looseWaiver = document('uploaded-waiver', 'waiver')
  const incident = document('incident', 'incident_report')
  const goodMoral = document('good-moral', 'good_moral_certificate')
  const caseFile = document('case-file', 'case_file')
  const documents = [uploadedPhoto, linkedSlip, legacyWaiver, looseSlip, caseFile, looseWaiver, incident, goodMoral]
  const slip = { id: 'slip', document_id: linkedSlip.id, document: linkedSlip }
  const waiver = { id: 'waiver', document_id: null, document: legacyWaiver }

  const grouped = organizeStudentDocuments({ documents, callSlips: [slip], waivers: [waiver] })

  assert.deepEqual(grouped.slips, [{ form: slip, attachment: linkedSlip }])
  assert.deepEqual(grouped.consentForms, [{ form: waiver, attachment: legacyWaiver }])
  assert.deepEqual(grouped.looseSlips, [looseSlip])
  assert.deepEqual(grouped.looseWaivers, [looseWaiver])
  assert.deepEqual(grouped.files, [goodMoral, incident, uploadedPhoto, caseFile])
  assert.equal(documents[0], uploadedPhoto)
})

test('keeps forms visible without a matching full document record', () => {
  const unattachedSlip = { id: 'unattached', document_id: null, document: null }
  const waiver = { id: 'waiver', document_id: 'signed-later', document: { storage_path: 'linked.pdf', title: 'Linked PDF' } }
  const grouped = organizeStudentDocuments({ documents: [], callSlips: [unattachedSlip], waivers: [waiver] })

  assert.deepEqual(grouped.slips, [{ form: unattachedSlip, attachment: undefined }])
  assert.deepEqual(grouped.consentForms, [{ form: waiver, attachment: undefined }])
  assert.deepEqual(grouped.files, [])
})
