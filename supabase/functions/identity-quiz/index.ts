// Identity quiz (knowledge-based authentication) through BoldSign. The signer answers questions drawn from
// public records on BoldSign's page, then signs a one-page identity confirmation. A completed signature
// means the quiz was passed; the request then joins the notary queue.
import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';
import { admin, APP_URL, caller, HttpError, json, serve, uuid } from '../_shared/common.ts';

const API = 'https://api.boldsign.com/v1';
const MAX_ATTEMPTS = 2;

function apiKey(): string {
  const key = Deno.env.get('BOLDSIGN_API_KEY');
  if (!key) throw new HttpError(503, 'The identity quiz is not available yet. Please try again later.');
  return key;
}

async function boldsign(path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}/${path}`, { ...init, headers: { 'X-API-KEY': apiKey(), ...(init.headers ?? {}) } });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    console.error('BoldSign', res.status, text);
    throw new HttpError(502, 'The identity quiz could not be opened. Please try again.');
  }
  return data;
}

function titleCase(name: string): string {
  return name.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase()).trim();
}

async function confirmationPdf(name: string, title: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([612, 792]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.12, 0.16);
  page.drawText('Insurance Capitol & Notary', { x: 72, y: 720, size: 11, font: bold, color: ink });
  page.drawText('Identity confirmation for online notarization', { x: 72, y: 690, size: 16, font: bold, color: ink });
  const lines = [
    `Signer: ${name}`,
    `Document to be notarized: ${title.slice(0, 70)}`,
    '',
    'By signing below I confirm that I am the person named above, that I answered the identity',
    'questions myself, and that I am requesting an online notarization of my own free will.',
  ];
  lines.forEach((line, i) => page.drawText(line, { x: 72, y: 650 - i * 18, size: 11, font, color: ink }));
  page.drawText('Signature', { x: 72, y: 470, size: 9, font, color: ink });
  page.drawLine({ start: { x: 72, y: 482 }, end: { x: 330, y: 482 }, thickness: 0.6, color: ink });
  return await pdf.save();
}

serve(async (req, body) => {
  const user = await caller(req);
  const requestId = uuid(body.request_id);
  const action = String(body.action ?? '');
  const db = admin();

  const { data: request } = await db.from('requests').select('id, signer_id, status, title').eq('id', requestId).single();
  if (!request || request.signer_id !== user.id) throw new HttpError(404, 'Document not found.');
  const { data: check } = await db.from('identity_checks').select('*').eq('request_id', requestId).single();
  if (!check || check.result !== 'passed') throw new HttpError(409, 'Finish the photo and selfie check first.');
  if (check.quiz_status === 'passed') return json(req, { status: 'passed' });
  if (request.status !== 'verifying') throw new HttpError(409, 'This document is past identity verification.');

  if (action === 'check') {
    if (!check.quiz_reference) return json(req, { status: 'not_started' });
    const doc = await boldsign(`document/properties?documentId=${encodeURIComponent(check.quiz_reference)}`);
    const signer = (doc.signerDetails ?? [])[0] ?? {};
    if (signer.status === 'Completed' || doc.status === 'Completed') {
      const now = new Date().toISOString();
      await db.from('identity_checks').update({ quiz_status: 'passed', decided_at: now }).eq('id', check.id);
      await db.from('requests').update({ status: 'queued', queued_at: now }).eq('id', requestId).eq('status', 'verifying');
      return json(req, { status: 'passed' });
    }
    if (signer.isAuthenticationFailed) {
      const final = check.quiz_attempts >= MAX_ATTEMPTS;
      await db.from('identity_checks').update({
        quiz_status: final ? 'failed' : 'not_taken',
        quiz_reference: final ? check.quiz_reference : null,
        failure_reason: final ? 'Identity quiz not passed' : null,
      }).eq('id', check.id);
      return json(req, { status: final ? 'failed' : 'retry' });
    }
    return json(req, { status: 'in_progress' });
  }

  if (action === 'start') {
    if (check.quiz_status === 'failed') throw new HttpError(409, 'The identity quiz was not passed, so this document cannot be notarized online.');
    let documentId = check.quiz_reference as string | null;
    if (!documentId) {
      if (check.quiz_attempts >= MAX_ATTEMPTS) throw new HttpError(409, 'No quiz attempts remain for this document.');
      const name = titleCase(String(check.id_data?.full_name ?? '')) || String(user.user_metadata?.full_name ?? '');
      if (!name || !user.email) throw new HttpError(409, 'Your name and email are needed for the identity quiz.');
      const form = new FormData();
      form.append('Title', 'Identity confirmation');
      form.append('DisableEmails', 'true');
      form.append('Files', new Blob([await confirmationPdf(name, request.title)], { type: 'application/pdf' }), 'identity-confirmation.pdf');
      form.append('Signers', JSON.stringify({
        name,
        emailAddress: user.email,
        signerType: 'Signer',
        authenticationType: 'KBA',
        kbaSettings: { type: 'OncePerDocument', maximumRetryCount: 1, nameMatcher: 'Moderate' },
        formFields: [{
          id: 'signature', name: 'signature', fieldType: 'Signature', pageNumber: 1, isRequired: true,
          bounds: { x: 72, y: 270, width: 258, height: 40 },
        }],
      }));
      const sent = await boldsign('document/send', { method: 'POST', body: form });
      documentId = sent.documentId as string;
      await db.from('identity_checks').update({
        quiz_reference: documentId,
        quiz_attempts: check.quiz_attempts + 1,
      }).eq('id', check.id);
    }
    const validTill = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const params = new URLSearchParams({
      documentId,
      signerEmail: user.email ?? '',
      signLinkValidTill: validTill,
      redirectUrl: `${APP_URL}#/request/${requestId}?quiz=done`,
    });
    const link = await boldsign(`document/getEmbeddedSignLink?${params}`);
    return json(req, { url: link.signLink });
  }

  throw new HttpError(400, 'Unknown action.');
});
