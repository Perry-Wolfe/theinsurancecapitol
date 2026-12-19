// Minimal Stripe REST client and the notary payout transfer shared by the webhook and payout functions.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.4';
import { HttpError } from './common.ts';

type Params = Record<string, string | number | boolean | undefined | null>;

export async function stripe(method: 'GET' | 'POST', path: string, params: Params = {}, idempotencyKey?: string) {
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) throw new HttpError(503, 'Payments are not set up yet. Please try again later.');
  const form = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') form.append(name, String(value));
  }
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  let url = `https://api.stripe.com/v1/${path}`;
  let body: string | undefined;
  if (method === 'GET') {
    if ([...form].length) url += `?${form}`;
  } else {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = form.toString();
  }
  const res = await fetch(url, { method, headers, body });
  const data = await res.json();
  if (!res.ok) {
    const message = data?.error?.message ?? `Stripe request failed (${res.status})`;
    throw new StripeError(message, res.status);
  }
  return data;
}

export class StripeError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export type PayoutResult = 'transferred' | 'waiting_for_notary' | 'skipped' | 'failed';

// Sends the notary's share of one paid notarization to their connected account. Safe to call repeatedly.
export async function payNotary(db: SupabaseClient, paymentId: string): Promise<PayoutResult> {
  const { data: payment } = await db.from('payments')
    .select('id, request_id, status, notary_share_cents, charge_id, transfer_id, requests!inner(notary_id)')
    .eq('id', paymentId).single();
  if (!payment || payment.status !== 'paid' || payment.transfer_id || payment.notary_share_cents <= 0) return 'skipped';
  // deno-lint-ignore no-explicit-any
  const notaryId = (payment.requests as any).notary_id as string | null;
  if (!notaryId) return 'skipped';
  const { data: notary } = await db.from('notaries').select('stripe_account_id, payouts_enabled').eq('user_id', notaryId).single();
  if (!notary?.stripe_account_id || !notary.payouts_enabled) return 'waiting_for_notary';

  try {
    const transfer = await stripe('POST', 'transfers', {
      amount: payment.notary_share_cents,
      currency: 'usd',
      destination: notary.stripe_account_id,
      source_transaction: payment.charge_id,
      transfer_group: payment.request_id,
      'metadata[request_id]': payment.request_id,
      'metadata[payment_id]': payment.id,
      description: 'Online notarization fee share',
    }, `transfer-${payment.id}`);
    await db.from('payments').update({
      transfer_id: transfer.id,
      transferred_at: new Date().toISOString(),
      transfer_error: null,
    }).eq('id', payment.id);
    return 'transferred';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Transfer failed', payment.id, message);
    await db.from('payments').update({ transfer_error: message.slice(0, 500) }).eq('id', payment.id);
    return 'failed';
  }
}

// Pays every paid notarization that has not yet been transferred, optionally for one notary.
export async function settlePending(db: SupabaseClient, notaryId?: string) {
  let query = db.from('payments').select('id, requests!inner(notary_id)').eq('status', 'paid').is('transfer_id', null).gt('notary_share_cents', 0);
  if (notaryId) query = query.eq('requests.notary_id', notaryId);
  const { data } = await query;
  const totals: Record<PayoutResult, number> = { transferred: 0, waiting_for_notary: 0, skipped: 0, failed: 0 };
  for (const row of data ?? []) totals[await payNotary(db, row.id)] += 1;
  return totals;
}
