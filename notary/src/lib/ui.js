// Small DOM helpers shared by every view.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'html') el.innerHTML = value;
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, value);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function mount(...children) {
  const view = document.getElementById('view');
  view.replaceChildren();
  append(view, children);
  view.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

let toastTimer;
export function toast(message, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, isError ? 7000 : 4000);
}

export function errorText(error) {
  if (!error) return 'Something went wrong. Please try again.';
  return error.message || String(error);
}

// Runs an async action from a button, disabling it until the action finishes.
export async function busy(button, action) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Working…';
  try {
    return await action();
  } catch (error) {
    toast(errorText(error), true);
    return undefined;
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

export function field(label, input, hint) {
  const id = input.id || `f-${Math.random().toString(36).slice(2, 9)}`;
  input.id = id;
  return h('div', { class: 'field' },
    h('label', { for: id }, label, hint ? h('span', { class: 'hint' }, ` (${hint})`) : null),
    input);
}

export function input(name, attrs = {}) {
  return h('input', { name, ...attrs });
}

export function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

export function money(cents) {
  if (cents === null || cents === undefined) return '';
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export function when(value) {
  if (!value) return '';
  return new Date(value).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

const STATUS = {
  draft: ['Not started', ''],
  verifying: ['Verify your identity', 'badge-warn'],
  queued: ['Waiting for a notary', 'badge-warn'],
  in_session: ['In session', 'badge-warn'],
  notarized: ['Notarized, payment due', 'badge-warn'],
  completed: ['Complete', 'badge-good'],
  cancelled: ['Cancelled', ''],
  rejected: ['Not notarized', 'badge-bad'],
  pending: ['Pending review', 'badge-warn'],
  approved: ['Approved', 'badge-good'],
  suspended: ['Suspended', 'badge-bad'],
};

export function badge(status) {
  const [label, cls] = STATUS[status] || [status, ''];
  return h('span', { class: `badge ${cls}` }, label);
}

export function steps(names, current) {
  return h('ol', { class: 'progress' }, names.map((name, i) =>
    h('li', { class: i < current ? 'done' : '', 'aria-current': i === current ? 'step' : false }, name)));
}

export async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
