// Notary: apply, profile with seal and signature, availability, queue, journal and earnings.
import { supabase, loadProfile, must, rpc, upload, callFunction } from '../lib/supa.js';
import { h, mount, field, input, busy, toast, badge, when, money } from '../lib/ui.js';
import { signaturePad } from '../lib/sigpad.js';
import { placeHelp } from '../lib/jurisdictions.js';

function dataUrlToBlob(url) {
  const [meta, data] = url.split(',');
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: meta.split(':')[1].split(';')[0] });
}

async function profileForm(profile, existing, states) {
  const pad = signaturePad();
  const seal = h('input', { type: 'file', name: 'seal', accept: 'image/png,image/jpeg', required: !existing });
  const stateSelect = existing ? null : h('select', { name: 'commission_state', required: true },
    states.map((s) => h('option', { value: s.state }, s.name)));
  const countyField = field(placeHelp(existing ? existing.commission_state : states[0]?.state),
    input('county', { required: true, value: existing ? existing.county : '' }));
  if (stateSelect) {
    stateSelect.addEventListener('change', () => {
      countyField.querySelector('label, span').firstChild.textContent = placeHelp(stateSelect.value);
    });
  }
  const form = h('form', { class: 'stack' },
    field('Legal name exactly as commissioned', input('legal_name', { required: true, value: existing ? existing.legal_name : profile.full_name || '' })),
    existing ? null : field('Commission state', stateSelect),
    field('Commission number', input('commission_number', { required: true, value: existing ? existing.commission_number : '' })),
    field('Online notary commission or registration number', input('online_commission_number', { value: existing ? existing.online_commission_number || '' : '' }), 'if your state issues one'),
    field('Commission expires', input('commission_expires', { type: 'date', required: true, value: existing ? existing.commission_expires : '' })),
    countyField,
    field('Business address', input('business_address', { required: true, value: existing ? existing.business_address : '' })),
    field('Digital certificate expires', input('certificate_expires', { type: 'date', value: existing ? existing.certificate_expires || '' : '' })),
    field('Electronic seal image', seal, existing && existing.seal_path ? 'on file; choose a file only to replace it' : 'PNG or JPG of your official seal'),
    h('div', { class: 'field' }, h('label', {}, 'Your signature',
      h('span', { class: 'hint' }, existing && existing.signature_path ? ' (on file; draw only to replace it)' : '')), pad.el,
    h('button', { type: 'button', class: 'text-link', onclick: () => pad.reset() }, 'Clear signature')),
    h('button', { class: 'btn btn-accent', type: 'submit' }, existing ? 'Save notary profile' : 'Submit application'));

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    busy(form.querySelector('button[type=submit]'), async () => {
      const sig = pad.toDataUrl();
      if (!existing && !sig) throw new Error('Draw your signature.');
      const v = Object.fromEntries(new FormData(form).entries());
      const row = {
        legal_name: v.legal_name.trim(),
        commission_number: v.commission_number.trim(),
        online_commission_number: v.online_commission_number.trim() || null,
        commission_expires: v.commission_expires,
        county: v.county.trim(),
        business_address: v.business_address.trim(),
        certificate_expires: v.certificate_expires || null,
      };
      if (seal.files[0]) {
        if (seal.files[0].size > 2 * 1024 * 1024) throw new Error('The seal image must be under 2 MB.');
        row.seal_path = await upload('notary-files', `${profile.id}/seal`, seal.files[0], seal.files[0].type);
      }
      if (sig) row.signature_path = await upload('notary-files', `${profile.id}/signature.png`, dataUrlToBlob(sig.url), 'image/png');
      if (existing) {
        await must(supabase.from('notaries').update(row).eq('user_id', profile.id));
        toast('Saved.');
      } else {
        await must(supabase.from('notaries').insert({ ...row, user_id: profile.id, commission_state: v.commission_state }));
        toast('Application received. We review it and email you when you are approved.');
        location.hash = '#/notary/apply';
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
    });
  });
  return form;
}

export async function notaryApply() {
  const profile = await loadProfile();
  const existing = await must(supabase.from('notaries').select('*').eq('user_id', profile.id).maybeSingle());
  if (existing && existing.status === 'approved') {
    location.hash = '#/notary';
    return;
  }
  if (existing) {
    mount(h('div', { class: 'wrap' }, h('div', { class: 'panel panel-narrow stack' },
      h('h2', {}, 'Your notary application'), badge(existing.status),
      h('p', { class: 'muted' }, existing.status === 'pending'
        ? 'We are reviewing your commission. You will be able to take sessions once approved.'
        : 'Your notary access is suspended. Contact us for details.'))));
    return;
  }
  const states = await must(supabase.from('state_rules').select('*').eq('enabled', true).order('name'));
  mount(h('div', { class: 'wrap' }, h('div', { class: 'panel panel-narrow stack' },
    h('h2', {}, 'Notarize with us'),
    h('p', { class: 'muted' }, `Open to notaries commissioned for online notarization in ${states.map((s) => s.name).join(', ')}. You will need your commission details, your electronic seal and an X.509 digital certificate for signing.`),
    await profileForm(profile, null, states))));
}

// Payout account status with buttons to set it up, finish it, or open the payout dashboard.
function payoutPanel(notary) {
  const box = h('div', { class: 'panel stack' });
  const rate = h('p', {}, `You earn ${money(notary.payout_cents ?? 1000)} per notarization, plus ${money(notary.payout_additional_cents ?? 400)} for each additional seal and ${money(notary.payout_signer_cents ?? 300)} for each additional signer on the same document.`);
  const redirect = (action) => async (event) => {
    await busy(event.currentTarget, async () => {
      const { url } = await callFunction('payouts', { action });
      location.assign(url);
    });
  };
  function render(enabled, started) {
    if (enabled) {
      box.replaceChildren(
        h('h3', {}, 'Payouts are on'), rate,
        h('p', { class: 'muted' }, 'Your share of each paid notarization is sent to your bank account through Stripe.'),
        h('div', {}, h('button', { type: 'button', class: 'btn', onclick: redirect('dashboard') }, 'View payouts and bank details')));
    } else {
      box.replaceChildren(
        h('h3', {}, started ? 'Finish setting up payouts' : 'Set up payouts'), rate,
        h('p', { class: 'muted' }, 'We pay your share of each notarization to your bank account through Stripe. Stripe asks for your identity and bank details; we never see them.'),
        h('div', {}, h('button', { type: 'button', class: 'btn btn-accent', onclick: redirect('onboard') }, started ? 'Continue with Stripe' : 'Set up payouts with Stripe')));
    }
  }
  render(notary.payouts_enabled, Boolean(notary.stripe_account_id));
  const returning = new URLSearchParams(location.hash.split('?')[1] || '').get('payouts');
  if (notary.stripe_account_id && (returning || !notary.payouts_enabled)) {
    callFunction('payouts', { action: 'refresh' }).then((result) => {
      render(result.payouts_enabled, true);
      if (result.transferred) toast(`${result.transferred} pending payout${result.transferred === 1 ? '' : 's'} sent.`);
      else if (returning === 'done' && !result.payouts_enabled) toast('Stripe still needs a few details before payouts can start.');
    }).catch((error) => toast(error.message, true));
  }
  return box;
}

export async function notaryHome() {
  const profile = await loadProfile();
  const notary = await must(supabase.from('notaries').select('*').eq('user_id', profile.id).single());
  const rule = await must(supabase.from('state_rules').select('*').eq('state', notary.commission_state).single());
  const active = await must(supabase.from('requests').select('id,title').eq('notary_id', profile.id).eq('status', 'in_session'));
  const journal = await must(supabase.from('journal_entries').select('*').eq('notary_id', profile.id).order('performed_at', { ascending: false }).limit(200));
  const payments = await must(supabase.from('payments').select('notary_share_cents,status,paid_at,transfer_id,request_id,requests!inner(notary_id)')
    .eq('requests.notary_id', profile.id));
  const sum = (rows) => rows.reduce((total, p) => total + p.notary_share_cents, 0);
  const earned = sum(payments.filter((p) => p.transfer_id));
  const pending = sum(payments.filter((p) => p.status === 'paid' && !p.transfer_id));
  const owed = sum(payments.filter((p) => p.status === 'open'));

  const queueCount = h('strong', {}, '…');
  const refresh = async () => { queueCount.textContent = String(await rpc('queue_size').catch(() => 0)); };
  refresh();
  const timer = setInterval(refresh, 10000);

  const availability = h('input', { type: 'checkbox', checked: notary.available });
  availability.addEventListener('change', async () => {
    const { error } = await supabase.from('notaries').update({ available: availability.checked }).eq('user_id', profile.id);
    if (error) { availability.checked = !availability.checked; toast(error.message, true); }
  });

  const take = h('button', { type: 'button', class: 'btn btn-accent' }, 'Take the next signer');
  take.addEventListener('click', () => busy(take, async () => {
    const id = await rpc('claim_next_request');
    if (!id) { toast('No one is waiting right now.'); return; }
    location.hash = `#/session/${id}`;
  }));

  const quizNote = rule.identity_method === 'quiz'
    ? h('p', { class: 'muted' }, `${rule.name} requires signers to pass an identity quiz before an online notarization. Only signers who passed it are routed to you.`)
    : null;

  const tabs = { queue: null, journal: null, profile: null };
  const content = h('div', {});
  const tabBar = h('div', { class: 'tabs', role: 'tablist' });
  function show(name) {
    for (const button of tabBar.children) button.setAttribute('aria-selected', String(button.dataset.tab === name));
    content.replaceChildren(tabs[name]);
  }
  for (const [key, label] of [['queue', 'Sessions'], ['journal', 'Journal'], ['profile', 'Notary profile']]) {
    tabBar.append(h('button', { type: 'button', role: 'tab', dataset: { tab: key }, onclick: () => show(key) }, label));
  }

  tabs.queue = h('div', { class: 'stack' },
    h('div', { class: 'grid-cols' },
      h('div', { class: 'stat' }, queueCount, h('span', {}, 'signers waiting for you')),
      h('div', { class: 'stat' }, h('strong', {}, money(earned)), h('span', {}, 'paid out to you')),
      h('div', { class: 'stat' }, h('strong', {}, money(pending)), h('span', {}, 'ready to pay out')),
      h('div', { class: 'stat' }, h('strong', {}, money(owed)), h('span', {}, 'awaiting signer payment'))),
    payoutPanel(notary),
    h('label', { class: 'row' }, availability, 'Available for sessions'),
    quizNote,
    active.length ? h('p', {}, 'Open session: ', active.map((r) => h('a', { href: `#/session/${r.id}` }, r.title))) : take);

  tabs.journal = journal.length
    ? h('div', { class: 'table-scroll' }, h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, ['Date', 'Act', 'Document', 'Signer', 'Other party', 'Identified by', 'Location', 'Fee'].map((t) => h('th', {}, t)))),
      h('tbody', {}, journal.map((j) => h('tr', {},
        h('td', {}, when(j.performed_at)), h('td', {}, j.act_type, (j.seal_count || 1) > 1 ? h('br') : null,
          (j.seal_count || 1) > 1 ? h('small', { class: 'muted' }, `${j.seal_count} certificates`) : null),
        h('td', {}, j.document_title, h('br'), h('small', { class: 'muted' }, [j.instrument_date ? `Dated ${j.instrument_date}` : '', j.land_county ? `Land in ${j.land_county} County` : ''].filter(Boolean).join('; '))),
        h('td', {}, j.signer_name, h('br'), h('small', { class: 'muted' }, j.signer_address || '')),
        h('td', {}, j.grantee_name || '', h('br'), h('small', { class: 'muted' }, j.grantee_address || '')),
        h('td', {}, `${j.identity_method}; ${j.id_type || ''} ${j.id_issuer || ''}`),
        h('td', {}, j.signer_location || ''), h('td', {}, money(j.fee_cents)))))))
    : h('p', { class: 'muted' }, 'No notarizations yet.');

  tabs.profile = await profileForm(profile, notary, []);

  mount(h('div', { class: 'wrap' }, h('div', { class: 'panel' },
    h('div', { class: 'panel-head' },
      h('div', {}, h('h2', {}, notary.legal_name),
        h('p', { class: 'muted' }, `Notary Public, ${rule.name}. Commission ${notary.commission_number}, expires ${notary.commission_expires}.`)),
      badge(notary.status)),
    tabBar, content)));
  show('queue');
  return () => clearInterval(timer);
}
