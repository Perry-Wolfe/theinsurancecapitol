// Notarial certificate forms. Texas wording follows the Secretary of State samples; Virginia wording
// follows the Secretary of the Commonwealth's handbook. Each form lists the extra details the signer
// supplies so the wording can be completed.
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

function ordinal(n) {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  return `${n}${suffix}`;
}

// "this 19th day of December, 2026", the Virginia handbook's date form.
export function dayPhrase(date) {
  const month = date.toLocaleDateString('en-US', { month: 'long' });
  return `this ${ordinal(date.getDate())} day of ${month}, ${date.getFullYear()}`;
}

function virginiaBody(formId, d, signerName, date) {
  const on = dayPhrase(date);
  switch (formId) {
    case 'ack_attorney_in_fact':
      return `The foregoing instrument was acknowledged before me ${on} by ${signerName} as attorney-in-fact on behalf of ${d.principal}.`;
    case 'ack_corporation':
      return `The foregoing instrument was acknowledged before me ${on} by ${signerName}, ${d.title} of ${d.entity}, a ${d.entity_state} corporation, on behalf of the corporation.`;
    case 'ack_llc':
      return `The foregoing instrument was acknowledged before me ${on} by ${signerName}, ${d.role} of ${d.entity}, a limited liability company, on behalf of the company.`;
    case 'ack_partnership':
      return `The foregoing instrument was acknowledged before me ${on} by ${signerName}, ${d.role} of ${d.entity}, a partnership, on behalf of the partnership.`;
    case 'ack_representative':
      return `The foregoing instrument was acknowledged before me ${on} by ${signerName} as ${d.title} of ${d.entity}.`;
    case 'jurat':
    case 'verification':
      return `The foregoing instrument was subscribed and sworn to before me ${on} by ${signerName}.`;
    default:
      return `The foregoing instrument was acknowledged before me ${on} by ${signerName}.`;
  }
}

// Body of the certificate for the chosen form, completed with the signer's details. Forms that allow
// more than one signer take the joined names and the plural wording.
export function certificateBody(formId, details, signerName, date, plural = false, state = 'TX') {
  const d = details || {};
  if (state === 'VA') return virginiaBody(formId, d, signerName, date);
  const when = date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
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
