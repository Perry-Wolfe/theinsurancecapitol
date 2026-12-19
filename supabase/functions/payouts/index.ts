// Notary payout setup through Stripe Connect Express, plus an admin action to send any pending payouts.
import { admin, APP_URL, caller, HttpError, json, serve } from '../_shared/common.ts';
import { settlePending, stripe, StripeError } from '../_shared/stripe.ts';

serve(async (req, body) => {
  try {
    return await handle(req, body);
  } catch (error) {
    if (error instanceof StripeError) {
      console.error('Stripe', error.status, error.message);
      throw new HttpError(502, `Stripe: ${error.message}`);
    }
    throw error;
  }
});

async function handle(req: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await caller(req);
  const db = admin();
  const action = String(body.action ?? '');

  if (action === 'settle') {
    const { data: profile } = await db.from('profiles').select('roles').eq('id', user.id).single();
    if (!profile?.roles?.includes('admin')) throw new HttpError(403, 'Only an admin can send payouts.');
    return json(req, await settlePending(db));
  }

  const { data: notary } = await db.from('notaries').select('*').eq('user_id', user.id).maybeSingle();
  if (!notary) throw new HttpError(403, 'Apply as a notary first.');
  if (notary.status === 'suspended') throw new HttpError(403, 'Your notary account is suspended.');

  if (action === 'onboard') {
    let accountId = notary.stripe_account_id as string | null;
    if (!accountId) {
      const account = await stripe('POST', 'accounts', {
        type: 'express',
        country: 'US',
        email: user.email,
        business_type: 'individual',
        'capabilities[transfers][requested]': true,
        'business_profile[product_description]': 'Online notarizations performed through Insurance Capitol & Notary',
        'metadata[user_id]': user.id,
      }, `account-${user.id}`);
      accountId = account.id as string;
      await db.from('notaries').update({ stripe_account_id: accountId }).eq('user_id', user.id);
    }
    const link = await stripe('POST', 'account_links', {
      account: accountId,
      type: 'account_onboarding',
      refresh_url: `${APP_URL}#/notary?payouts=retry`,
      return_url: `${APP_URL}#/notary?payouts=done`,
    });
    return json(req, { url: link.url });
  }

  if (action === 'refresh') {
    if (!notary.stripe_account_id) return json(req, { payouts_enabled: false, transferred: 0 });
    const account = await stripe('GET', `accounts/${notary.stripe_account_id}`);
    const enabled = Boolean(account.payouts_enabled && account.capabilities?.transfers === 'active');
    if (enabled !== notary.payouts_enabled) {
      await db.from('notaries').update({ payouts_enabled: enabled }).eq('user_id', user.id);
    }
    const totals = enabled ? await settlePending(db, user.id) : null;
    return json(req, {
      payouts_enabled: enabled,
      details_submitted: Boolean(account.details_submitted),
      transferred: totals?.transferred ?? 0,
    });
  }

  if (action === 'dashboard') {
    if (!notary.stripe_account_id) throw new HttpError(409, 'Set up payouts first.');
    const link = await stripe('POST', `accounts/${notary.stripe_account_id}/login_links`);
    return json(req, { url: link.url });
  }

  throw new HttpError(400, 'Unknown action.');
}
