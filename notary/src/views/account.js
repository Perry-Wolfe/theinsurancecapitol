// Account details.
import { supabase, loadProfile, must } from '../lib/supa.js';
import { h, mount, field, input, busy, toast } from '../lib/ui.js';

export async function accountView() {
  const profile = await loadProfile(true);
  const form = h('form', { class: 'stack' },
    field('Full legal name', input('full_name', { value: profile.full_name || '', required: true })),
    field('Email', input('email', { value: profile.email, disabled: true })),
    field('Mobile phone', input('phone', { type: 'tel', value: profile.phone || '' })),
    h('label', { class: 'row' },
      h('input', { type: 'checkbox', name: 'insurance_interest', checked: profile.insurance_interest }),
      'Have a licensed agent contact me about insurance or bonds'),
    h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    busy(form.querySelector('button'), async () => {
      await must(supabase.from('profiles').update({
        full_name: form.elements.full_name.value.trim(),
        phone: form.elements.phone.value.trim(),
        insurance_interest: form.elements.insurance_interest.checked,
      }).eq('id', profile.id));
      await loadProfile(true);
      toast('Saved.');
    });
  });
  mount(h('div', { class: 'wrap' }, h('div', { class: 'panel panel-narrow stack' },
    h('h2', {}, 'Your account'),
    h('p', { class: 'muted' }, `Access: ${profile.roles.map((r) => ({ signer: 'Signer', notary: 'Notary', agent: 'Insurance sales', admin: 'Admin' })[r]).join(', ')}`),
    form)));
}
