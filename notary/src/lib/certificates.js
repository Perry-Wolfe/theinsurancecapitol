// Texas Secretary of State sample notarial certificates, worded as the state publishes them.
// Each form lists the extra details the signer supplies so the wording can be completed.
export const CERTIFICATE_FORMS = [
  { id: 'ack_individual', multi: true, act: 'acknowledgment', label: 'Acknowledgment: signing for yourself', fields: [] },
  { id: 'ack_attorney_in_fact', act: 'acknowledgment', label: 'Acknowledgment: signing as attorney-in-fact for someone',
    fields: [{ key: 'principal', label: 'Name of the person you are signing for' }] },
  { id: 'ack_corporation', act: 'acknowledgment', label: 'Acknowledgment: signing for a corporation',
    fields: [{ key: 'title', label: 'Your title' }, { key: 'entity', label: 'Corporation name' },
      { key: 'entity_state', label: 'State where it is incorporated' }] },
  { id: 'ack_llc', act: 'acknowledgment', label: 'Acknowledgment: signing for a limited liability company',
    fields: [{ key: 'role', label: 'Your role (member, manager, authorized officer or agent)' }, { key: 'entity', label: 'Company name' }] },
  { id: 'ack_partnership', act: 'acknowledgment', label: 'Acknowledgment: signing for a partnership',
    fields: [{ key: 'role', label: 'Your role (partner, authorized officer or agent)' }, { key: 'entity', label: 'Partnership name' }] },
  { id: 'ack_representative', act: 'acknowledgment', label: 'Acknowledgment: signing as trustee, executor, guardian or other representative',
    fields: [{ key: 'title', label: 'Your title (for example trustee or executor)' }, { key: 'entity', label: 'Name of the trust, estate or person represented' }] },
  { id: 'jurat', multi: true, act: 'jurat', label: 'Jurat: swearing the document is true', fields: [] },
  { id: 'verification', multi: true, act: 'jurat', label: 'Verification: swearing the statements in the document are true and correct', fields: [] },
];

export function certificateForm(id) {
  return CERTIFICATE_FORMS.find((form) => form.id === id) || CERTIFICATE_FORMS[0];
}

// Body of the certificate for the chosen form, completed with the signer's details. Forms that allow
// more than one signer take the joined names and the plural wording.
export function certificateBody(formId, details, signerName, when, plural = false) {
  const d = details || {};
  switch (formId) {
    case 'ack_attorney_in_fact':
      return `This instrument was acknowledged before me on ${when} by ${signerName} as attorney-in-fact on behalf of ${d.principal}.`;
    case 'ack_corporation':
      return `This instrument was acknowledged before me on ${when} by ${signerName}, ${d.title} of ${d.entity}, a ${d.entity_state} corporation, on behalf of said corporation.`;
    case 'ack_llc':
      return `This instrument was acknowledged before me on ${when} by ${signerName}, a ${d.role} of ${d.entity}, a limited liability company.`;
    case 'ack_partnership':
      return `This instrument was acknowledged before me on ${when} by ${signerName}, ${d.role} on behalf of ${d.entity}, a partnership.`;
    case 'ack_representative':
      return `This instrument was acknowledged before me on ${when} by ${signerName} as ${d.title} of ${d.entity}.`;
    case 'jurat':
      return `Sworn to and subscribed before me on ${when}, by ${signerName}.`;
    case 'verification':
      return `Before me, a notary public, on this day personally appeared ${signerName}, known to me (or proved to me through satisfactory evidence of identity) to be the ${plural ? 'persons whose names are' : 'person whose name is'} subscribed to the foregoing document and, being by me first duly sworn, declared that the statements therein contained are true and correct.`;
    default:
      return `This instrument was acknowledged before me on ${when} by ${signerName}.`;
  }
}
