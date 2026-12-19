// Insurance Capitol & Notary app: routing and navigation.
import { supabase, loadProfile, clearProfile, hasRole } from './lib/supa.js';
import { h, mount, toast, errorText } from './lib/ui.js';
import { authView, resetView } from './views/auth.js';
import { accountView } from './views/account.js';
import { signerHome, startRequest, requestView, joinView } from './views/signer.js';
import { sessionView } from './views/session.js';
import { notaryApply, notaryHome } from './views/notary.js';
import { agentHome } from './views/agent.js';
import { adminHome } from './views/admin.js';

const routes = [
  [/^\/$/, home],
  [/^\/start$/, startRequest],
  [/^\/request\/([0-9a-f-]{36})$/, requestView],
  [/^\/join\/([0-9a-f-]{36})$/, joinView],
  [/^\/session\/([0-9a-f-]{36})$/, sessionView],
  [/^\/notary\/apply$/, notaryApply],
  [/^\/notary$/, notaryHome, 'notary'],
  [/^\/agent$/, agentHome, 'agent'],
  [/^\/admin$/, adminHome, 'admin'],
  [/^\/account$/, accountView],
  [/^\/reset$/, resetView, null, true],
];

let cleanup = null;

function currentPath() {
  return (location.hash.replace(/^#/, '') || '/').split('?')[0];
}

function renderNav(profile) {
  const nav = document.getElementById('app-nav');
  nav.replaceChildren();
  if (!profile) {
    nav.append(h('a', { href: '/notary' }, 'How it works'), h('a', { href: '/' }, 'Insurance'));
    return;
  }
  const path = currentPath();
  const link = (href, label) => h('a', { href: `#${href}`, 'aria-current': path === href ? 'page' : false }, label);
  nav.append(link('/', 'My documents'));
  if (hasRole('notary')) nav.append(link('/notary', 'Notary'));
  if (hasRole('agent')) nav.append(link('/agent', 'Insurance leads'));
  if (hasRole('admin')) nav.append(link('/admin', 'Admin'));
  nav.append(link('/account', 'Account'));
  nav.append(h('button', {
    type: 'button',
    onclick: async () => {
      await supabase.auth.signOut();
      clearProfile();
      location.hash = '#/';
    },
  }, 'Sign out'));
}

async function home() {
  return signerHome();
}

async function route() {
  if (cleanup) {
    try { cleanup(); } catch (_) { /* view already torn down */ }
    cleanup = null;
  }
  const path = currentPath();
  let profile = null;
  try {
    profile = await loadProfile(true);
  } catch (error) {
    toast(errorText(error), true);
  }
  renderNav(profile);
  const match = routes.find(([pattern]) => pattern.test(path));
  if (!match) {
    location.hash = '#/';
    return;
  }
  const [pattern, view, role, open] = match;
  if (!profile && !open) {
    mount(authView(path));
    return;
  }
  if (role && !hasRole(role)) {
    mount(h('div', { class: 'wrap' }, h('div', { class: 'panel panel-narrow' },
      h('h2', {}, 'Not available'), h('p', { class: 'muted' }, 'Your account does not have access to this page.'))));
    return;
  }
  try {
    const result = await view(...(path.match(pattern).slice(1)));
    if (typeof result === 'function') cleanup = result;
  } catch (error) {
    mount(h('div', { class: 'wrap' }, h('div', { class: 'panel panel-narrow' },
      h('h2', {}, 'Something went wrong'), h('p', { class: 'muted' }, errorText(error)),
      h('a', { class: 'btn btn-primary', href: '#/' }, 'Back to my documents'))));
  }
}

supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') {
    location.hash = '#/reset';
  } else if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
    clearProfile();
  }
});

window.addEventListener('hashchange', route);
route();
