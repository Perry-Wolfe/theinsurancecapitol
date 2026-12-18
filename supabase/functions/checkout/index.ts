// Signer pays for a notarized document through Stripe Checkout.
import { admin, APP_URL, caller, HttpError, json, serve, uuid } from '../_shared/common.ts';

serve(async (req, body) => {
  const user = await caller(req);
  const requestId = uuid(body.request_id);
  const db = admin();
  const { data: request } = await db.from('requests').select('*').eq('id', requestId).single();
  if (!request || request.signer_id !== user.id) throw new HttpError(404, 'Document not found.');
  if (request.status !== 'notarized') throw new HttpError(409, 'There is nothing to pay for this document.');
  const { data: payment } = await db.from('payments').select('*').eq('request_id', requestId).single();
  if (!payment || payment.status !== 'open') throw new HttpError(409, 'This document is already paid.');

  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) throw new HttpError(503, 'Payments are not set up yet. Please try again later.');
  const form = new URLSearchParams({
    mode: 'payment',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(payment.amount_cents),
    'line_items[0][price_data][product_data][name]': `Online notarization: ${request.title}`.slice(0, 250),
    success_url: `${APP_URL}#/request/${requestId}?paid=1`,
    cancel_url: `${APP_URL}#/request/${requestId}`,
    client_reference_id: requestId,
    'metadata[request_id]': requestId,
    'payment_intent_data[metadata][request_id]': requestId,
    customer_email: user.email ?? '',
  });
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': `checkout-${requestId}-${Date.now()}` },
    body: form,
  });
  const session = await res.json();
  if (!res.ok) {
    console.error(session);
    throw new HttpError(502, 'The payment page could not be opened. Please try again.');
  }
  await db.from('payments').update({ checkout_id: session.id }).eq('request_id', requestId);
  return json(req, { url: session.url });
});
