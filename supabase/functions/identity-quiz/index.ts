// Identity quiz (knowledge-based authentication) through BoldSign. The signer answers questions drawn from
// public records on BoldSign's page, then signs a one-page identity confirmation. A completed signature
// means the quiz was passed. Once every signer on the document has passed, it joins the notary queue.
import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';
import type { User } from 'npm:@supabase/supabase-js@2.49.4';
import { admin, APP_URL, caller, HttpError, json, serve, uuid } from '../_shared/common.ts';

const API = 'https://api.boldsign.com/v1';
const MAX_ATTEMPTS = 2;

function apiKey(): string {
  const key = Deno.env.get('BOLDSIGN_API_KEY');
  if (!key) throw new HttpError(503, 'The identity quiz is not available yet. Please try again later.');
  return key;
}

class BoldSignError extends HttpError {
  constructor(public upstreamStatus: number, public detail: string) {
    super(502, `The identity quiz could not be opened (${upstreamStatus}). Please try again.`);
  }
}

async function boldsign(path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}/${path}`, { ...init, headers: { 'X-API-KEY': apiKey(), ...(init.headers ?? {}) } });
  const text = await res.text();
  if (!res.ok) {
    console.error('BoldSign', res.status, text);
    throw new BoldSignError(res.status, text.slice(0, 400));
  }
  return text ? JSON.parse(text) : {};
}

// A newly sent document takes a moment to become available, so the signing link is retried briefly.
async function signLink(params: URLSearchParams): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const link = await boldsign(`document/getEmbeddedSignLink?${params}`);
      return link.signLink as string;
    } catch (error) {
      const retryable = error instanceof BoldSignError && (error.upstreamStatus === 403 || error.upstreamStatus === 404);
      if (!retryable || attempt >= 8) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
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

// Sends a one-off identity confirmation to an admin's own email so the quiz can be checked end to end.
async function adminTest(user: User): Promise<string> {
  const name = String(user.user_metadata?.full_name ?? '') || 'Account Holder';
  const documentId = await sendConfirmation(name, 'Identity quiz check', user.email ?? '');
  return await signLink(new URLSearchParams({ documentId, signerEmail: user.email ?? '', redirectUrl: `${APP_URL}#/admin` }));
}

async function sendConfirmation(name: string, title: string, email: string): Promise<string> {
  const form = new FormData();
  form.append('Title', 'Identity confirmation');
  form.append('DisableEmails', 'true');
  form.append('Files', new Blob([await confirmationPdf(name, title)], { type: 'application/pdf' }), 'identity-confirmation.pdf');
  form.append('Signers', JSON.stringify({
    name,
    emailAddress: email,
    signerType: 'Signer',
    authenticationType: 'KBA',
    kbaSettings: { type: 'OncePerDocument', maximumRetryCount: 1, nameMatcher: 'Moderate' },
    formFields: [{
      id: 'signature', name: 'signature', fieldType: 'Signature', pageNumber: 1, isRequired: true,
      bounds: { x: 72, y: 270, width: 258, height: 40 },
    }],
  }));
  const sent = await boldsign('document/send', { method: 'POST', body: form });
  return sent.documentId as string;
}

serve(async (req, body) => {
  const user = await caller(req);
  const action = String(body.action ?? '');
  const db = admin();

  if (action === 'admin-test') {
    const { data: profile } = await db.from('profiles').select('roles').eq('id', user.id).single();
    if (!profile?.roles?.includes('admin')) throw new HttpError(403, 'Admins only.');
    try {
      return json(req, { url: await adminTest(user) });
    } catch (error) {
      if (error instanceof BoldSignError) throw new HttpError(502, `BoldSign ${error.upstreamStatus}: ${error.detail}`);
      throw error;
    }
  }

  const requestId = uuid(body.request_id);

  const { data: request } = await db.from('requests').select('id, signer_id, status, title').eq('id', requestId).single();
  if (!request) throw new HttpError(404, 'Document not found.');
  if (request.signer_id !== user.id) {
    const { data: coSigner } = await db.from('co_signers').select('id').eq('request_id', requestId).eq('user_id', user.id).maybeSingle();
    if (!coSigner) throw new HttpError(404, 'Document not found.');
  }
  const { data: check } = await db.from('identity_checks').select('*').eq('request_id', requestId).eq('signer_id', user.id).maybeSingle();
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
      const { error: queueError } = await db.rpc('queue_if_ready', { p_request: requestId });
      if (queueError) throw queueError;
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
      documentId = await sendConfirmation(name, request.title, user.email);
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
    return json(req, { url: await signLink(params) });
  }

  throw new HttpError(400, 'Unknown action.');
});
