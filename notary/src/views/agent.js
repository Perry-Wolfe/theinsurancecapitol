// Insurance sales: people who asked an agent to contact them about insurance or bonds.
import { supabase, must } from '../lib/supa.js';
import { h, mount, when } from '../lib/ui.js';

export async function agentHome() {
  const leads = await must(supabase.from('profiles').select('full_name,email,phone,created_at')
    .eq('insurance_interest', true).order('created_at', { ascending: false }));
  mount(h('div', { class: 'wrap' }, h('div', { class: 'panel' },
    h('h2', {}, 'Insurance and bond leads'),
    h('p', { class: 'muted' }, 'Notary customers who asked a licensed agent to contact them.'),
    leads.length
      ? h('div', { class: 'table-scroll' }, h('table', { class: 'data' },
        h('thead', {}, h('tr', {}, ['Name', 'Email', 'Phone', 'Joined'].map((t) => h('th', {}, t)))),
        h('tbody', {}, leads.map((l) => h('tr', {},
          h('td', {}, l.full_name || ''), h('td', {}, h('a', { href: `mailto:${l.email}` }, l.email)),
          h('td', {}, l.phone ? h('a', { href: `tel:${l.phone}` }, l.phone) : ''), h('td', {}, when(l.created_at)))))))
      : h('p', {}, 'No leads yet.'))));
}
