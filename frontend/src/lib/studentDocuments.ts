import type { GuidanceDocument, StudentDetail } from './types.ts'

function filePriority(document: GuidanceDocument): number {
  if (document.doc_type === 'good_moral_certificate') return 0
  if (document.doc_type === 'incident_report') return 1
  return 2
}

export function organizeStudentDocuments({ documents, callSlips, waivers }: Pick<StudentDetail, 'documents' | 'callSlips' | 'waivers'>) {
  const documentsById = new Map(documents.map((document) => [document.id, document]))
  const documentsByPath = new Map(documents.map((document) => [document.storage_path, document]))
  const attachedIds = new Set<string>()

  function withAttachment<Form extends StudentDetail['callSlips'][number] | StudentDetail['waivers'][number]>(form: Form) {
    const attachment = (form.document_id ? documentsById.get(form.document_id) : undefined)
      ?? (form.document ? documentsByPath.get(form.document.storage_path) : undefined)
    if (attachment) attachedIds.add(attachment.id)
    return { form, attachment }
  }

  const slips = callSlips.map(withAttachment)
  const consentForms = waivers.map(withAttachment)
  const standalone = documents.filter((document) => !attachedIds.has(document.id))

  return {
    slips,
    consentForms,
    looseSlips: standalone.filter((document) => document.doc_type === 'call_slip'),
    looseWaivers: standalone.filter((document) => document.doc_type === 'waiver'),
    files: standalone
      .filter((document) => document.doc_type !== 'call_slip' && document.doc_type !== 'waiver')
      .sort((left, right) => filePriority(left) - filePriority(right)),
  }
}
