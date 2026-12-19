// Stripe calls this when a Checkout payment completes; the document then unlocks for download.
import { admin } from '../_shared/common.ts';
import { payNotary, stripe } from '../_shared/stripe.ts';

async function validSignature(payload: string, header: string, secret: string): Promise<boolean> {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  const signatures = header.split(',').filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  const timestamp = Number(parts.t);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300 || !signatures.length) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${payload}`));
  const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return signatures.some((sig) => sig.length === expected.length
    && [...sig].reduce((diff, c, i) => diff | (c.charCodeAt(0) ^ expected.charCodeAt(i)), 0) === 0);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
  const payload = await req.text();
  if (!secret || !(await validSignature(payload, req.headers.get('stripe-signature') ?? '', secret))) {
    return new Response('Invalid signature', { status: 400 });
  }
  const event = JSON.parse(payload);
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object;
    if (session.payment_status === 'paid') {
      const db = admin();
      const requestId = session.metadata?.request_id;
      const { data: payment } = await db.from('payments').select('*').eq('checkout_id', session.id).maybeSingle();
      if (payment && payment.request_id === requestId && payment.status !== 'paid') {
        if (session.amount_total !== payment.amount_cents) {
          console.error('Amount mismatch', session.id);
          return new Response('Amount mismatch', { status: 400 });
        }
        const now = new Date().toISOString();
        let chargeId: string | null = null;
        if (session.payment_intent) {
          try {
            const intent = await stripe('GET', `payment_intents/${session.payment_intent}`);
            chargeId = typeof intent.latest_charge === 'string' ? intent.latest_charge : intent.latest_charge?.id ?? null;
          } catch (error) {
            console.error('Could not read the payment intent', session.payment_intent, error);
          }
        }
        await db.from('payments').update({ status: 'paid', paid_at: now, charge_id: chargeId }).eq('id', payment.id);
        await db.from('requests').update({ status: 'completed', completed_at: now }).eq('id', requestId).eq('status', 'notarized');
        // The notary's share goes out now if their payout account is ready, otherwise when they finish setting it up.
        await payNotary(db, payment.id);
      }
    }
  }
  return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } });
});
