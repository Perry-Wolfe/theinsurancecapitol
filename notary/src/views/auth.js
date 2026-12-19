// Sign in, create account and password reset.
import { supabase, clearProfile } from '../lib/supa.js';
import { h, field, input, formValues, busy, toast, mount } from '../lib/ui.js';

const APP_URL = `${location.origin}/notary/app/`;

export function authView(returnPath) {
  const invited = returnPath.startsWith('/join/');
  let mode = returnPath === '/notary/apply' || invited ? 'signup' : 'signin';
  const container = h('div', { class: 'wrap' });

  function render() {
    const signup = mode === 'signup';
    const form = h('form', { class: 'stack', novalidate: true },
      signup ? field('Full legal name', input('full_name', { required: true, autocomplete: 'name' })) : null,
      field('Email', input('email', { type: 'email', required: true, autocomplete: 'email' })),
      signup ? field('Mobile phone', input('phone', { type: 'tel', autocomplete: 'tel' })) : null,
      field('Password', input('password', {
        type: 'password', required: true, minlength: 10,
        autocomplete: signup ? 'new-password' : 'current-password',
      }), signup ? 'at least 10 characters' : null),
      signup ? h('p', { class: 'muted' }, 'By creating an account you agree to the ',
        h('a', { href: '/notary/terms', target: '_blank', rel: 'noopener' }, 'terms of service'), ' and ',
        h('a', { href: '/notary/privacy', target: '_blank', rel: 'noopener' }, 'privacy policy'), '.') : null,
      h('button', { class: 'btn btn-accent btn-block', type: 'submit' }, signup ? 'Create account' : 'Sign in'));

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const v = formValues(form);
      busy(form.querySelector('button[type=submit]'), async () => {
        if (signup) {
          const { data, error } = await supabase.auth.signUp({
            email: v.email.trim(),
            password: v.password,
            options: { data: { full_name: v.full_name.trim(), phone: v.phone.trim() }, emailRedirectTo: `${APP_URL}#${returnPath}` },
          });
          if (error) throw error;
          if (!data.session) {
            container.replaceChildren(h('div', { class: 'panel panel-narrow' },
              h('h2', {}, 'Check your email'),
              h('p', { class: 'muted' }, `We sent a confirmation link to ${v.email.trim()}. Open it on this device to finish creating your account.`)));
            return;
          }
        } else {
          const { error } = await supabase.auth.signInWithPassword({ email: v.email.trim(), password: v.password });
          if (error) throw error;
        }
        clearProfile();
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
    });

    const forgot = h('button', {
      type: 'button', class: 'text-link',
      onclick: () => {
        const email = form.elements.email.value.trim();
        if (!email) {
          toast('Enter your email first, then choose Forgot password.', true);
          return;
        }
        busy(forgot, async () => {
          const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${APP_URL}#/reset` });
          if (error) throw error;
          toast('If that email has an account, a reset link is on its way.');
        });
      },
    }, 'Forgot password?');

    container.replaceChildren(h('div', { class: 'panel panel-narrow stack' },
      h('h2', {}, signup ? 'Create your account' : 'Sign in'),
      invited ? h('p', { class: 'note-box' }, 'You were invited to sign a document in front of an online notary. Create an account, or sign in if you already have one, to verify your identity and join.') : null,
      h('p', { class: 'muted' }, signup
        ? 'One account for notarizations, bonds and insurance. Notaries, agents and staff use the same sign-in.'
        : 'Signers, notaries, agents and staff all sign in here.'),
      form,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'text-link', onclick: () => { mode = signup ? 'signin' : 'signup'; render(); } },
          signup ? 'Already have an account? Sign in' : 'New here? Create an account'),
        signup ? null : forgot)));
  }

  render();
  return container;
}

export function resetView() {
  const form = h('form', { class: 'stack' },
    field('New password', input('password', { type: 'password', required: true, minlength: 10, autocomplete: 'new-password' })),
    h('button', { class: 'btn btn-accent btn-block', type: 'submit' }, 'Save new password'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    busy(form.querySelector('button'), async () => {
      const { error } = await supabase.auth.updateUser({ password: form.elements.password.value });
      if (error) throw error;
      toast('Password updated.');
      location.hash = '#/';
    });
  });
  mount(h('div', { class: 'wrap' }, h('div', { class: 'panel panel-narrow stack' }, h('h2', {}, 'Choose a new password'), form)));
}
