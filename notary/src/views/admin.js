// Admin: notary approvals, account roles, requests, payments and state settings.
import { supabase, must, rpc, callFunction } from '../lib/supa.js';
import { h, mount, busy, toast, badge, when, money, input } from '../lib/ui.js';

const ROLES = [['signer', 'Signer'], ['notary', 'Notary'], ['agent', 'Insurance sales'], ['admin', 'Admin']];

async function notariesTab() {
  const rows = await must(supabase.from('notaries').select('*, profiles!notaries_user_id_fkey(email,phone)').order('created_at', { ascending: false }));
  if (!rows.length) return h('p', { class: 'muted' }, 'No notary applications yet.');
  return h('div', { class: 'table-scroll' }, h('table', { class: 'data' },
    h('thead', {}, h('tr', {}, ['Notary', 'Commission', 'Status', 'Payout per notarization', 'Per additional seal', 'Per additional signer', ''].map((t) => h('th', {}, t)))),
    h('tbody', {}, rows.map((n) => {
      const share = input('payout', { type: 'number', min: 0, step: '0.01', value: (n.payout_cents ?? 1000) / 100, style: 'width:90px' });
      const extra = input('payout_additional', { type: 'number', min: 0, step: '0.01', value: (n.payout_additional_cents ?? 400) / 100, style: 'width:90px' });
      const perSigner = input('payout_signer', { type: 'number', min: 0, step: '0.01', value: (n.payout_signer_cents ?? 300) / 100, style: 'width:90px' });
      const act = (status) => (event) => busy(event.currentTarget, async () => {
        await rpc('review_notary', { p_user: n.user_id, p_status: status, p_payout_cents: Math.round(Number(share.value) * 100),
          p_payout_additional_cents: Math.round(Number(extra.value) * 100),
          p_payout_signer_cents: Math.round(Number(perSigner.value) * 100) });
        toast(`Notary ${status}.`);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      return h('tr', {},
        h('td', {}, h('strong', {}, n.legal_name), h('br'), n.profiles.email, h('br'), h('small', { class: 'muted' }, n.business_address)),
        h('td', {}, `${n.commission_state} ${n.commission_number}`, h('br'),
          n.online_commission_number ? `Online ${n.online_commission_number}` : 'No online number', h('br'),
          `Expires ${n.commission_expires}`, h('br'), `County: ${n.county}`, h('br'),
          `Seal ${n.seal_path ? 'on file' : 'missing'}, signature ${n.signature_path ? 'on file' : 'missing'}`),
        h('td', {}, badge(n.status)),
        h('td', {}, '$', share),
        h('td', {}, '$', extra),
        h('td', {}, '$', perSigner),
        h('td', {}, h('div', { class: 'row' },
          n.status !== 'approved' ? h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: act('approved') }, 'Approve') : null,
          n.status !== 'suspended' ? h('button', { type: 'button', class: 'btn btn-outline btn-sm', onclick: act('suspended') }, 'Suspend') : null,
          n.status === 'approved' ? h('button', { type: 'button', class: 'btn btn-outline btn-sm', onclick: act('approved') }, 'Save payout') : null)));
    }))));
}

async function usersTab() {
  const search = input('q', { type: 'search', placeholder: 'Search by email or name' });
  const results = h('div', {});
  async function load() {
    const q = search.value.trim();
    let query = supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(100);
    if (q) query = query.or(`email.ilike.%${q.replace(/[%,()]/g, '')}%,full_name.ilike.%${q.replace(/[%,()]/g, '')}%`);
    const people = await must(query);
    results.replaceChildren(h('div', { class: 'table-scroll' }, h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, ['Account', 'Access', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, people.map((p) => {
        const boxes = ROLES.map(([value, label]) => h('label', { class: 'row' },
          h('input', { type: 'checkbox', value, checked: p.roles.includes(value), disabled: value === 'notary' }), label));
        const save = h('button', { type: 'button', class: 'btn btn-outline btn-sm' }, 'Save');
        save.addEventListener('click', () => busy(save, async () => {
          const roles = boxes.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.value);
          await rpc('set_roles', { p_user: p.id, p_roles: roles });
          toast('Access updated.');
        }));
        return h('tr', {},
          h('td', {}, h('strong', {}, p.full_name || ''), h('br'), p.email, p.phone ? [h('br'), p.phone] : null),
          h('td', {}, h('div', { class: 'row' }, boxes), h('small', { class: 'muted' }, 'Notary access is granted by approving the application.')),
          h('td', {}, save));
      })))));
  }
  search.addEventListener('input', () => { clearTimeout(search.timer); search.timer = setTimeout(load, 300); });
  await load();
  return h('div', { class: 'stack' }, search, results);
}

async function requestsTab() {
  const rows = await must(supabase.from('requests')
    .select('id,title,status,state,fee_cents,created_at,notarized_at,signer:profiles!requests_signer_id_fkey(full_name,email)')
    .order('created_at', { ascending: false }).limit(200));
  return h('div', { class: 'table-scroll' }, h('table', { class: 'data' },
    h('thead', {}, h('tr', {}, ['Document', 'Signer', 'Status', 'State', 'Fee', 'Started', 'Notarized'].map((t) => h('th', {}, t)))),
    h('tbody', {}, rows.map((r) => h('tr', {},
      h('td', {}, r.title), h('td', {}, r.signer ? `${r.signer.full_name || ''} ${r.signer.email}` : ''),
      h('td', {}, badge(r.status)), h('td', {}, r.state || ''), h('td', {}, money(r.fee_cents)),
      h('td', {}, when(r.created_at)), h('td', {}, when(r.notarized_at)))))));
}

async function paymentsTab() {
  const rows = await must(supabase.from('payments').select('*, requests(title)').order('created_at', { ascending: false }).limit(200));
  const paid = rows.filter((p) => p.status === 'paid');
  const gross = paid.reduce((s, p) => s + p.amount_cents, 0);
  const share = paid.reduce((s, p) => s + p.notary_share_cents, 0);
  const unsent = paid.filter((p) => !p.transfer_id && p.notary_share_cents > 0);
  const settle = h('button', { type: 'button', class: 'btn' }, 'Send pending payouts');
  settle.addEventListener('click', () => busy(settle, async () => {
    const result = await callFunction('payouts', { action: 'settle' });
    toast(`Sent ${result.transferred}. Waiting on notary payout setup: ${result.waiting_for_notary}. Failed: ${result.failed}.`, result.failed > 0);
  }));
  const payout = (p) => {
    if (p.transfer_id) return `Sent ${when(p.transferred_at)}`;
    if (p.status !== 'paid' || p.notary_share_cents <= 0) return '';
    return p.transfer_error ? `Failed: ${p.transfer_error}` : 'Waiting';
  };
  return h('div', { class: 'stack' },
    h('div', { class: 'grid-cols' },
      h('div', { class: 'stat' }, h('strong', {}, money(gross)), h('span', {}, 'collected')),
      h('div', { class: 'stat' }, h('strong', {}, money(share)), h('span', {}, 'notary share')),
      h('div', { class: 'stat' }, h('strong', {}, money(gross - share)), h('span', {}, 'kept by the platform'))),
    unsent.length ? h('div', { class: 'row' }, h('span', { class: 'muted' }, `${unsent.length} notary payout${unsent.length === 1 ? '' : 's'} not sent yet.`), settle) : null,
    h('div', { class: 'table-scroll' }, h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, ['Document', 'Amount', 'Notary share', 'Status', 'Paid', 'Notary payout'].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.map((p) => h('tr', {},
        h('td', {}, p.requests ? p.requests.title : ''), h('td', {}, money(p.amount_cents)), h('td', {}, money(p.notary_share_cents)),
        h('td', {}, p.status), h('td', {}, when(p.paid_at)), h('td', {}, payout(p))))))));
}

async function statesTab() {
  const rows = await must(supabase.from('state_rules').select('*').order('name'));
  return h('div', { class: 'stack' },
    h('p', { class: 'muted' }, 'First seal is the price of one online notarization. Each additional seal and each additional signer on the same document add their price. Keep all three within each state\'s law, and above what notaries are paid for the same item.'),
    h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, ['State', 'Identity check', 'First seal', 'Each additional seal', 'Each additional signer', 'Keep records', 'Open', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.map((s) => {
        const fee = input('fee', { type: 'number', min: 0, step: '0.01', value: (s.fee_cap_cents || 0) / 100, style: 'width:90px' });
        const extra = input('additional', { type: 'number', min: 0, step: '0.01', value: (s.additional_seal_cents ?? 1000) / 100, style: 'width:90px' });
        const signer = input('additional_signer', { type: 'number', min: 0, step: '0.01', value: (s.additional_signer_cents ?? 1000) / 100, style: 'width:90px' });
        const open = h('input', { type: 'checkbox', checked: s.enabled });
        const save = h('button', { type: 'button', class: 'btn btn-outline btn-sm' }, 'Save');
        save.addEventListener('click', () => busy(save, async () => {
          await must(supabase.from('state_rules').update({ fee_cap_cents: Math.round(Number(fee.value) * 100),
            additional_seal_cents: Math.round(Number(extra.value) * 100),
            additional_signer_cents: Math.round(Number(signer.value) * 100), enabled: open.checked }).eq('state', s.state));
          toast('Saved.');
        }));
        return h('tr', {}, h('td', {}, s.name), h('td', {}, s.identity_method === 'quiz' ? 'Face match and identity quiz' : 'Face match'),
          h('td', {}, '$', fee), h('td', {}, '$', extra), h('td', {}, '$', signer), h('td', {}, `${s.retention_years} years`), h('td', {}, open), h('td', {}, save));
      }))));
}

export async function adminHome() {
  const tabs = [['notaries', 'Notaries', notariesTab], ['users', 'Accounts', usersTab], ['requests', 'Notarizations', requestsTab],
    ['payments', 'Payments', paymentsTab], ['states', 'States', statesTab]];
  const bar = h('div', { class: 'tabs', role: 'tablist' });
  const content = h('div', {});
  async function show(key) {
    for (const button of bar.children) button.setAttribute('aria-selected', String(button.dataset.tab === key));
    content.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
    const [, , render] = tabs.find(([k]) => k === key);
    try {
      content.replaceChildren(await render());
    } catch (error) {
      content.replaceChildren(h('p', {}, error.message));
    }
  }
  for (const [key, label] of tabs) bar.append(h('button', { type: 'button', role: 'tab', dataset: { tab: key }, onclick: () => show(key) }, label));
  mount(h('div', { class: 'wrap' }, h('div', { class: 'panel' }, h('h2', {}, 'Admin'), bar, content)));
  await show('notaries');
}
