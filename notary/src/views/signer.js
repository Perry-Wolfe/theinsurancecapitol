// Signer: start a notarization, verify identity, wait for a notary, pay and download.
import { PDFDocument } from 'pdf-lib';
import { supabase, loadProfile, must, rpc, upload, callFunction } from '../lib/supa.js';
import { h, mount, field, input, busy, toast, badge, when, money, steps, sha256Hex, errorText } from '../lib/ui.js';

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_CO_SIGNERS = 3;

function priceList(rules) {
  return {
    first: Math.max(0, ...rules.map((r) => r.fee_cap_cents || 0)),
    seal: Math.max(0, ...rules.map((r) => r.additional_seal_cents || 0)),
    signer: Math.max(0, ...rules.map((r) => r.additional_signer_cents || 0)),
  };
}

function priceText(prices, seals, coSigners) {
  const total = prices.first + (seals - 1) * prices.seal + coSigners * prices.signer;
  const parts = [`${money(prices.first)} for the first seal`];
  if (seals > 1) parts.push(`${money(prices.seal)} for each of ${seals - 1} more seal${seals > 2 ? 's' : ''}`);
  if (coSigners) parts.push(`${money(prices.signer)} for each of ${coSigners} more signer${coSigners > 1 ? 's' : ''}`);
  return parts.length > 1
    ? `${money(total)} total: ${parts.join(', ')}. You pay after the notarization.`
    : `${money(total)}. Each additional seal on the same document is ${money(prices.seal)}. You pay after the notarization.`;
}

function inviteLink(token) {
  return `${location.origin}${location.pathname}#/join/${token}`;
}

// Everyone signing the document and how far along each one is. The first signer also gets each
// invitation link to send, and can add or remove signers until the notary session.
async function signersPanel(request, profile) {
  const first = request.signer_id === profile.id;
  const people = await rpc('request_signers', { p_request: request.id });
  const open = ['draft', 'verifying'].includes(request.status);
  const { certificateForm } = await import('../lib/certificates.js');
  const canAdd = first && open && certificateForm(request.certificate_form).multi && people.length - 1 < MAX_CO_SIGNERS;
  if (people.length < 2 && !canAdd) return null;
  const invites = first ? await must(supabase.from('co_signers').select('id,invite_token,email').eq('request_id', request.id)) : [];
  const panel = h('div', { class: 'panel panel-narrow stack' });
  const refresh = async () => panel.replaceWith((await signersPanel(request, profile)) || h('div'));
  const status = (p) => {
    if (!p.joined) return 'Invitation not accepted yet';
    if (p.photo_check === 'passed' && p.quiz === 'passed') return 'Identity verified';
    if (p.photo_check === 'failed' || p.quiz === 'failed') return 'Identity check not passed yet';
    return 'Verifying identity';
  };
  const rows = people.map((p) => {
    const invite = invites.find((i) => i.id === p.co_signer_id);
    const actions = [];
    if (invite && !p.joined) {
      const link = inviteLink(invite.invite_token);
      const message = `Please sign "${request.title}" with me in front of an online notary. Open this link to verify your identity and join: ${link}`;
      actions.push(
        h('button', { type: 'button', class: 'btn btn-outline btn-sm', onclick: async () => {
          try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch (_) { window.prompt('Copy this link', link); }
        } }, 'Copy link'),
        h('a', { class: 'btn btn-outline btn-sm', href: `mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent(`Sign ${request.title} with me`)}&body=${encodeURIComponent(message)}` }, 'Email'),
        h('a', { class: 'btn btn-outline btn-sm', href: `sms:?&body=${encodeURIComponent(message)}` }, 'Text'));
    }
    if (invite && open) {
      actions.push(h('button', { type: 'button', class: 'text-link', onclick: (event) => busy(event.currentTarget, async () => {
        if (!window.confirm(`Remove ${p.full_name} from this document?`)) return;
        await rpc('remove_co_signer', { p_co_signer: p.co_signer_id });
        await refresh();
      }) }, 'Remove'));
    }
    return h('li', { class: 'stack' },
      h('div', {}, h('strong', {}, p.is_me ? `${p.full_name} (you)` : p.full_name), ' · ', h('span', { class: 'muted' }, status(p))),
      actions.length ? h('div', { class: 'row' }, ...actions) : null);
  });
  panel.append(h('h3', {}, 'Signers'), h('ul', { class: 'signer-list' }, ...rows));

  if (canAdd) {
    const name = input('co_name', { required: true, maxlength: 120, placeholder: 'Full name as on their ID', autocomplete: 'off' });
    const email = input('co_email', { type: 'email', required: true, maxlength: 254, placeholder: 'Their email', autocomplete: 'off' });
    const add = h('form', { class: 'co-signer-row' }, name, email, h('button', { class: 'btn btn-outline btn-sm', type: 'submit' }, 'Add signer'));
    add.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!add.reportValidity()) return;
      busy(add.querySelector('button'), async () => {
        await rpc('add_co_signer', { p_request: request.id, p_name: name.value.trim(), p_email: email.value.trim() });
        await refresh();
      });
    });
    panel.append(h('p', { class: 'muted' }, 'Need another signer? Each one adds to the price shown before you pay.'), add);
  }
  return panel;
}

// Accepting an invitation to sign: link the signed-in account to the document, then open it.
export async function joinView(token) {
  const requestId = await rpc('accept_co_signer', { p_token: token });
  location.hash = `#/request/${requestId}`;
}

export async function signerHome() {
  const profile = await loadProfile();
  const columns = 'id,title,status,created_at,fee_cents';
  const [own, invited] = await Promise.all([
    must(supabase.from('requests').select(columns).eq('signer_id', profile.id)),
    must(supabase.from('co_signers').select('request_id').eq('user_id', profile.id)),
  ]);
  const shared = invited.length
    ? await must(supabase.from('requests').select(columns).in('id', invited.map((c) => c.request_id)))
    : [];
  const requests = [...own, ...shared].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const list = requests.length
    ? h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Document'), h('th', {}, 'Status'), h('th', {}, 'Started'), h('th', {}, ''))),
      h('tbody', {}, requests.map((r) => h('tr', {},
        h('td', {}, r.title), h('td', {}, badge(r.status)), h('td', {}, when(r.created_at)),
        h('td', {}, ['cancelled'].includes(r.status) ? '' : h('a', { href: `#/request/${r.id}` }, 'Open'))))))
    : h('p', { class: 'muted' }, 'No documents yet.');
  mount(h('div', { class: 'wrap' },
    h('div', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('div', {}, h('h2', {}, `Welcome${profile.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}`),
          h('p', { class: 'muted' }, 'Your notarizations, bonds and insurance in one place.')),
        h('a', { class: 'btn btn-accent', href: '#/start' }, 'Notarize a document')),
      list),
    profile.insurance_interest ? null : h('div', { class: 'panel' },
      h('h2', {}, 'Need insurance or a bond?'),
      h('p', { class: 'muted' }, 'A licensed agent can quote auto, home, business, trucking coverage and surety bonds for you.'),
      h('button', {
        class: 'btn btn-outline', type: 'button',
        onclick: (event) => busy(event.currentTarget, async () => {
          await must(supabase.from('profiles').update({ insurance_interest: true }).eq('id', profile.id));
          toast('An agent will reach out shortly.');
          event.target.closest('.panel').remove();
        }),
      }, 'Have an agent contact me'))));
}

async function imagesToPdf(files) {
  const pdf = await PDFDocument.create();
  for (const file of files) {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpg = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    const image = await pdf.embedJpg(await jpg.arrayBuffer());
    const width = 612;
    const height = width * (image.height / image.width);
    pdf.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
  }
  return pdf.save();
}

export async function startRequest() {
  const profile = await loadProfile();
  const files = h('input', { type: 'file', name: 'file', accept: 'application/pdf,image/*', multiple: true, required: true });
  const { CERTIFICATE_FORMS, certificateForm } = await import('../lib/certificates.js');
  const certSelect = h('select', { name: 'certificate_form', required: true },
    CERTIFICATE_FORMS.map((f) => h('option', { value: f.id }, f.label)));
  const detailBox = h('div', { class: 'stack' });
  // Show the highest price among open states so the signer never pays more than quoted here.
  const prices = priceList(await must(supabase.from('state_rules')
    .select('fee_cap_cents,additional_seal_cents,additional_signer_cents').eq('enabled', true)));
  const sealSelect = h('select', { name: 'seal_count', required: true },
    Array.from({ length: 10 }, (_, i) => h('option', { value: String(i + 1) }, String(i + 1))));
  const priceLine = h('p', { class: 'note-box' });
  const signerRows = h('div', { class: 'stack' });
  const addSigner = h('button', { type: 'button', class: 'btn btn-outline btn-sm' }, 'Add a signer');
  const signerSection = h('div', { class: 'stack' },
    h('strong', {}, 'Is anyone else signing this document?'),
    h('p', { class: 'muted' }, `Each additional signer is ${money(prices.signer)}. You get a link to send them; they verify their own identity and join the same video session with the notary.`),
    signerRows, h('div', {}, addSigner));
  const renderPrice = () => {
    priceLine.textContent = priceText(prices, Number(sealSelect.value), signerRows.children.length);
  };
  addSigner.addEventListener('click', () => {
    if (signerRows.children.length >= MAX_CO_SIGNERS) return;
    const row = h('div', { class: 'co-signer-row' },
      input('co_name', { required: true, maxlength: 120, placeholder: 'Full name as on their ID', autocomplete: 'off' }),
      input('co_email', { type: 'email', required: true, maxlength: 254, placeholder: 'Their email', autocomplete: 'off' }),
      h('button', { type: 'button', class: 'text-link', onclick: () => { row.remove(); renderSigners(); } }, 'Remove'));
    signerRows.append(row);
    renderSigners();
  });
  function renderSigners() {
    addSigner.hidden = signerRows.children.length >= MAX_CO_SIGNERS;
    renderPrice();
  }
  const renderDetails = () => {
    const chosen = certificateForm(certSelect.value);
    detailBox.replaceChildren(...chosen.fields.map((f) =>
      field(f.label, input(`detail_${f.key}`, { required: true, maxlength: 120 }))));
    signerSection.hidden = !chosen.multi;
    if (!chosen.multi) signerRows.replaceChildren();
    renderSigners();
  };
  certSelect.addEventListener('change', renderDetails);
  sealSelect.addEventListener('change', renderPrice);
  renderDetails();
  const form = h('form', { class: 'stack' },
    field('What are you getting notarized?', input('title', { required: true, maxlength: 160, placeholder: 'Example: Vehicle power of attorney' })),
    field('Notarial certificate', certSelect,
      'if your document has notary wording, pick the one that matches it'),
    h('p', { class: 'muted' }, 'The notary cannot choose this for you. Compare the ',
      h('a', { href: '/notary/certificates', target: '_blank', rel: 'noopener' }, 'Texas sample certificates'),
      ', or ask whoever requested the document or an attorney.'),
    detailBox,
    field('How many notary seals does the document need?', sealSelect,
      'count each place with notary wording, such as one per signature page'),
    signerSection,
    priceLine,
    field('Document', files, 'one PDF, or photos of each page in order'),
    h('p', { class: 'muted' }, 'Do not sign the document yet. You sign it on video in front of the notary.'),
    h('button', { class: 'btn btn-accent', type: 'submit' }, 'Continue'));

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    busy(form.querySelector('button'), async () => {
      const chosen = [...files.files];
      const pdfs = chosen.filter((f) => f.type === 'application/pdf');
      if (pdfs.length > 1 || (pdfs.length && chosen.length > 1)) throw new Error('Choose one PDF, or photos only.');
      const bytes = pdfs.length ? new Uint8Array(await pdfs[0].arrayBuffer()) : await imagesToPdf(chosen);
      if (bytes.byteLength > MAX_BYTES) throw new Error('The document is larger than 25 MB.');
      const { pageCount } = await import('../lib/pdfview.js');
      const pages = await pageCount(bytes).catch(() => { throw new Error('That PDF could not be opened. Try another copy.'); });
      const emails = [...signerRows.children].map((row) => row.querySelector('[name=co_email]').value.trim().toLowerCase());
      if (emails.includes((profile.email || '').toLowerCase()) || new Set(emails).size !== emails.length) {
        throw new Error('Each signer needs their own email address.');
      }
      if (!pages) throw new Error('The document has no pages.');
      const request = await must(supabase.from('requests').insert({
        signer_id: profile.id,
        title: form.elements.title.value.trim(),
        act_type: certificateForm(certSelect.value).act,
        certificate_form: certSelect.value,
        seal_count: Number(sealSelect.value),
        certificate_details: Object.fromEntries(certificateForm(certSelect.value).fields
          .map((f) => [f.key, form.elements[`detail_${f.key}`].value.trim()])),
      }).select('id').single());
      const path = `${profile.id}/${request.id}/original.pdf`;
      await upload('documents', path, new Blob([bytes], { type: 'application/pdf' }), 'application/pdf');
      await must(supabase.from('requests').update({
        document_path: path, document_sha256: await sha256Hex(bytes), status: 'verifying',
      }).eq('id', request.id));
      for (const row of signerRows.children) {
        await rpc('add_co_signer', {
          p_request: request.id,
          p_name: row.querySelector('[name=co_name]').value.trim(),
          p_email: row.querySelector('[name=co_email]').value.trim(),
        });
      }
      location.hash = `#/request/${request.id}`;
    });
  });

  mount(h('div', { class: 'wrap' },
    steps(['Upload', 'Verify identity', 'Meet the notary', 'Pay & download'], 0),
    h('div', { class: 'panel panel-narrow stack' }, h('h2', {}, 'Upload your document'), form)));
}

export async function requestView(id) {
  const profile = await loadProfile();
  const request = await must(supabase.from('requests').select('*').eq('id', id).single());
  const first = request.signer_id === profile.id;
  switch (request.status) {
    case 'draft':
      return first ? verifyView(request, profile) : othersView(request, profile);
    case 'verifying': {
      const { data: check } = await supabase.from('identity_checks').select('result,quiz_status,quiz_reference')
        .eq('request_id', id).eq('signer_id', profile.id).maybeSingle();
      if (check && check.result === 'passed' && check.quiz_status === 'passed') return othersView(request, profile);
      return check && check.result === 'passed' ? quizView(request, check, profile) : verifyView(request, profile);
    }
    case 'queued':
      return queueView(request);
    case 'in_session':
      location.hash = `#/session/${id}`;
      return undefined;
    case 'notarized':
      return first ? payView(request) : awaitingPaymentView(request);
    case 'completed':
      return doneView(request);
    default:
      mount(h('div', { class: 'wrap' }, h('div', { class: 'panel panel-narrow stack' },
        h('h2', {}, request.title), badge(request.status),
        request.rejection_reason ? h('p', {}, request.rejection_reason) : null,
        h('a', { class: 'btn btn-primary', href: '#/' }, 'Back'))));
      return undefined;
  }
}

async function verifyView(request, profile) {
  const { readIdBack } = await import('../lib/idcard.js');
  const { loadFaceModels, idPhotoEmbedding, liveCheck, similarity, snapshot } = await import('../lib/face.js');
  const state = { front: null, back: null, idData: null, idEmbedding: null, consent: false };
  const body = h('div', { class: 'panel stack' });
  let stream = null;

  const stopCamera = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };

  function photoSlot(label, help, onFile) {
    const picker = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
    const preview = h('div', {});
    const status = h('p', { class: 'muted', role: 'status' }, help);
    const slot = h('div', { class: 'capture-slot' }, preview, h('strong', {}, label), status,
      h('button', { type: 'button', class: 'btn btn-outline btn-sm', onclick: () => picker.click() }, 'Take or choose photo'), picker);
    picker.addEventListener('change', async () => {
      const file = picker.files[0];
      if (!file) return;
      preview.replaceChildren(h('img', { src: URL.createObjectURL(file), alt: label }));
      status.textContent = 'Checking…';
      slot.classList.remove('ok');
      try {
        status.textContent = await onFile(file);
        slot.classList.add('ok');
      } catch (error) {
        status.textContent = errorText(error);
      }
      renderNext();
    });
    return slot;
  }

  const next = h('button', { type: 'button', class: 'btn btn-accent', disabled: true }, 'Continue to selfie');
  function renderNext() {
    next.disabled = !(state.front && state.back && state.idEmbedding && state.idData && state.consent);
  }

  const consent = h('input', { type: 'checkbox', id: 'consent' });
  consent.addEventListener('change', () => { state.consent = consent.checked; renderNext(); });

  const whereInput = h('input', { name: 'location', required: true, placeholder: 'City, state, country', autocomplete: 'address-level2' });

  body.append(
    h('h2', {}, 'Verify your identity'),
    h('p', { class: 'muted' }, 'Use a valid US driver license or state ID. Take clear, flat photos with all four corners showing.'),
    h('div', { class: 'capture' },
      photoSlot('Front of ID', 'Photo side', async (file) => {
        state.front = null;
        state.idEmbedding = null;
        await loadFaceModels();
        const embedding = await idPhotoEmbedding(file);
        if (!embedding) throw new Error('We could not find the photo on the ID. Retake it closer, without glare.');
        state.front = file;
        state.idEmbedding = embedding;
        return 'Looks good';
      }),
      photoSlot('Back of ID', 'Barcode side', async (file) => {
        state.back = null;
        state.idData = null;
        const data = await readIdBack(file);
        if (!data) throw new Error('We could not read the barcode. Retake it flat, in good light, filling the frame.');
        if (!data.expires || data.expires < new Date().toISOString().slice(0, 10)) throw new Error('This ID is expired.');
        state.back = file;
        state.idData = data;
        return `Read: ${data.full_name}, expires ${data.expires}`;
      })),
    field('Where are you right now?', whereInput, 'needed for the notary journal'),
    h('label', { class: 'row', for: 'consent' }, consent,
      h('span', {}, 'I agree that my ID photos and a short video selfie are used to confirm my identity for this notarization. Face data is used only for this check and deleted within 30 days. The notary keeps a journal entry and session recording as the law requires. '), h('a', { href: '/notary/terms', target: '_blank', rel: 'noopener' }, 'Terms'), ' · ', h('a', { href: '/notary/privacy', target: '_blank', rel: 'noopener' }, 'Privacy')),
    h('div', { class: 'row' }, next, h('a', { class: 'text-link', href: '#/' }, 'Finish later')));

  next.addEventListener('click', () => {
    if (!whereInput.value.trim()) {
      whereInput.reportValidity();
      return;
    }
    selfieStep(whereInput.value.trim());
  });

  async function selfieStep(where) {
    const video = h('video', { autoplay: true, muted: true, playsinline: true });
    const prompt = h('div', { class: 'camera-prompt' }, 'Starting camera…');
    body.replaceChildren(h('h2', {}, 'Live selfie'),
      h('p', { class: 'muted' }, 'Follow the prompts. This confirms you are a live person and the same person as on the ID.'),
      h('div', { class: 'camera' }, video, prompt));
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false });
      video.srcObject = stream;
      await video.play();
      const check = await liveCheck(video, (text) => { prompt.textContent = text; });
      const selfie = await snapshot(video);
      stopCamera();
      const score = check.embedding ? similarity(state.idEmbedding, check.embedding) : 0;
      prompt.textContent = 'Saving…';
      const uid = profile.id;
      const base = `${uid}/${request.id}`;
      const [front, back, selfiePath] = await Promise.all([
        upload('identity', `${base}/id-front.jpg`, state.front, state.front.type || 'image/jpeg'),
        upload('identity', `${base}/id-back.jpg`, state.back, state.back.type || 'image/jpeg'),
        upload('identity', `${base}/selfie.jpg`, selfie, 'image/jpeg'),
      ]);
      const result = await rpc('submit_identity', {
        p_request: request.id, p_front: front, p_back: back, p_selfie: selfiePath, p_id_data: state.idData,
        p_face_distance: 1 - score, p_liveness: check.passed, p_location: where,
      });
      if (result === 'quiz') {
        location.hash = `#/request/${request.id}`;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        return;
      }
      body.replaceChildren(h('h2', {}, 'We could not verify you'),
        h('p', {}, check.passed ? 'Your selfie did not match the photo on the ID.' : 'The live check did not complete.'),
        h('p', { class: 'muted' }, 'Make sure your face is well lit, remove hats or glasses, and use the same ID you are holding.'),
        h('button', { type: 'button', class: 'btn btn-accent', onclick: () => verifyView(request, profile) }, 'Try again'));
    } catch (error) {
      stopCamera();
      body.replaceChildren(h('h2', {}, 'Camera needed'),
        h('p', {}, error.name === 'NotAllowedError'
          ? 'Allow camera access in your browser settings, then try again.'
          : errorText(error)),
        h('button', { type: 'button', class: 'btn btn-accent', onclick: () => verifyView(request, profile) }, 'Try again'));
    }
  }

  mount(h('div', { class: 'wrap' }, steps(['Upload', 'Verify identity', 'Meet the notary', 'Pay & download'], 1), body,
    await signersPanel(request, profile)));
  loadFaceModels().catch(() => {});
  return stopCamera;
}

// Identity quiz: questions from public records, answered on BoldSign's secure page.
async function quizView(request, check, profile) {
  const body = h('div', { class: 'panel panel-narrow stack' });
  mount(h('div', { class: 'wrap' }, steps(['Upload', 'Verify identity', 'Meet the notary', 'Pay & download'], 1), body,
    await signersPanel(request, profile)));
  const reroute = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

  if (check.quiz_status === 'failed') {
    body.replaceChildren(h('h2', {}, 'Identity quiz not passed'),
      h('p', {}, 'State law requires the identity quiz for an online notarization, so this document cannot be notarized online. You have not been charged.'),
      h('p', { class: 'muted' }, 'A notary who knows you personally, or an in-person notary, can still help.'),
      h('a', { class: 'btn btn-primary', href: '#/' }, 'Back to my documents'));
    return undefined;
  }

  const start = h('button', { type: 'button', class: 'btn btn-accent' }, check.quiz_reference ? 'Continue the identity quiz' : 'Start the identity quiz');
  start.addEventListener('click', () => busy(start, async () => {
    const { url } = await callFunction('identity-quiz', { request_id: request.id, action: 'start' });
    location.assign(url);
  }));
  const intro = [
    h('h2', {}, 'One last identity step'),
    h('p', {}, 'Your photo ID and selfie matched. State law also requires a short quiz with questions drawn from public records, such as past addresses. It takes about two minutes.'),
    h('ul', { class: 'checklist' },
      h('li', {}, '✓ You will enter your name, address and the last four digits of your Social Security number on our verification partner\'s secure page. We never see or store them.'),
      h('li', {}, '✓ Answer each question within the time shown, then sign the one-page identity confirmation.'),
      h('li', {}, '✓ You come straight back here. Once every signer is verified, the document joins the line for a notary.')),
    h('div', { class: 'row' }, start, h('a', { class: 'text-link', href: '#/' }, 'Finish later')),
  ];

  if (!check.quiz_reference) {
    body.replaceChildren(...intro);
    return undefined;
  }
  body.replaceChildren(h('h2', {}, 'Checking your quiz…'));
  try {
    const { status } = await callFunction('identity-quiz', { request_id: request.id, action: 'check' });
    if (status === 'passed' || status === 'failed') { reroute(); return undefined; }
    body.replaceChildren(...intro);
    if (status === 'retry') toast('The quiz was not passed. You have one more attempt.', true);
  } catch (error) {
    body.replaceChildren(...intro);
    toast(errorText(error), true);
  }
  return undefined;
}

// Waiting for the other signers to accept their invitation and verify their identity.
async function othersView(request, profile) {
  const holder = h('div', {});
  const render = async () => holder.replaceChildren((await signersPanel(request, profile)) || h('div'));
  mount(h('div', { class: 'wrap' },
    steps(['Upload', 'Verify identity', 'Meet the notary', 'Pay & download'], 1),
    h('div', { class: 'panel panel-narrow stack' },
      h('h2', {}, request.status === 'draft' ? 'Almost ready' : 'You are verified'),
      h('p', { class: 'lead' }, request.status === 'draft'
        ? 'The first signer is still uploading the document. This page updates on its own.'
        : 'The document joins the line for a notary as soon as every signer has verified their identity. This page updates on its own; you can also close it and come back.')),
    holder));
  await render();
  const poll = setInterval(async () => {
    const { data } = await supabase.from('requests').select('status').eq('id', request.id).single();
    if (data && data.status !== request.status) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else render().catch(() => {});
  }, 10000);
  return () => clearInterval(poll);
}

function awaitingPaymentView(request) {
  mount(h('div', { class: 'wrap' },
    steps(['Upload', 'Verify identity', 'Meet the notary', 'Pay & download'], 3),
    h('div', { class: 'panel panel-narrow stack' },
      h('h2', {}, 'Your document is notarized'),
      h('p', { class: 'muted' }, `${request.title}, notarized ${when(request.notarized_at)}.`),
      h('p', {}, 'The signer who started this request pays for it. Once they do, you can download the notarized copy here.'))));
}

async function queueView(request) {
  const online = await rpc('notaries_online').catch(() => 0);
  const status = h('p', { class: 'lead' }, online
    ? 'You are verified and in line. A notary will join shortly. Keep this page open.'
    : 'You are verified and in line. No notary is online at this moment; keep this page open, or come back to it later. Your place in line is saved.');
  const channel = supabase.channel(`request-${request.id}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'requests', filter: `id=eq.${request.id}` }, (payload) => {
      if (payload.new.status === 'in_session') location.hash = `#/session/${request.id}`;
    })
    .subscribe();
  const poll = setInterval(async () => {
    const { data } = await supabase.from('requests').select('status').eq('id', request.id).single();
    if (data && data.status === 'in_session') location.hash = `#/session/${request.id}`;
  }, 10000);
  mount(h('div', { class: 'wrap' },
    steps(['Upload', 'Verify identity', 'Meet the notary', 'Pay & download'], 2),
    h('div', { class: 'panel panel-narrow stack' },
      h('h2', {}, 'Waiting for a notary'), status,
      h('ul', { class: 'checklist' },
        h('li', {}, '✓ Have your ID in hand; the notary will ask to see it.'),
        h('li', {}, '✓ Use a quiet, well-lit room and allow camera and microphone.'),
        h('li', {}, '✓ Do not sign anything until the notary asks you to.')))));
  return () => { clearInterval(poll); supabase.removeChannel(channel); };
}

function payView(request) {
  const pay = h('button', { type: 'button', class: 'btn btn-accent' }, `Pay ${money(request.fee_cents)} and download`);
  pay.addEventListener('click', () => busy(pay, async () => {
    const { url } = await callFunction('checkout', { request_id: request.id });
    window.location.assign(url);
  }));
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  mount(h('div', { class: 'wrap' },
    steps(['Upload', 'Verify identity', 'Meet the notary', 'Pay & download'], 3),
    h('div', { class: 'panel panel-narrow stack' },
      h('h2', {}, 'Your document is notarized'),
      params.get('paid') ? h('p', {}, 'Payment received. Your download unlocks in a moment; refresh if it does not.') : null,
      h('p', { class: 'muted' }, `${request.title}, notarized ${when(request.notarized_at)}.`),
      pay)));
  if (params.get('paid')) setTimeout(() => window.dispatchEvent(new HashChangeEvent('hashchange')), 4000);
}

function doneView(request) {
  const get = h('button', { type: 'button', class: 'btn btn-accent' }, 'Download notarized PDF');
  get.addEventListener('click', () => busy(get, async () => {
    const { url } = await callFunction('download', { request_id: request.id });
    window.location.assign(url);
  }));
  mount(h('div', { class: 'wrap' },
    h('div', { class: 'panel panel-narrow stack' },
      h('h2', {}, request.title), badge('completed'),
      h('p', { class: 'muted' }, `Notarized ${when(request.notarized_at)}.`),
      get,
      h('a', { class: 'text-link', href: '#/start' }, 'Notarize another document'))));
}
