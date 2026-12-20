// The live notarization room, shared by the signer and the notary.
import { supabase, loadProfile, must, rpc, upload, download, callFunction } from '../lib/supa.js';
import { h, mount, busy, toast, errorText, field, input } from '../lib/ui.js';
import { signaturePad } from '../lib/sigpad.js';
import { openRoom, recordSession } from '../lib/room.js';
import { jurisdiction } from '../lib/jurisdictions.js';

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function sessionView(id) {
  const { renderDocument } = await import('../lib/pdfview.js');
  const profile = await loadProfile();
  const request = await must(supabase.from('requests').select('*').eq('id', id).single());
  if (request.status !== 'in_session') {
    location.hash = `#/request/${id}`;
    return undefined;
  }
  const isNotary = request.notary_id === profile.id;
  const original = new Uint8Array(await (await download('documents', request.document_path)).arrayBuffer());
  let marks = Array.isArray(request.marks) ? request.marks : [];
  let pendingMark = null;

  const notary = await must(supabase.from('notaries').select('*').eq('user_id', request.notary_id).single());
  const rules = await must(supabase.from('state_rules').select('*').eq('state', request.state).single());
  const coSigners = await must(supabase.from('co_signers').select('full_name,user_id').eq('request_id', id));
  const signerIds = [request.signer_id, ...coSigners.map((c) => c.user_id).filter(Boolean)];

  const localVideo = h('video', { class: 'self', autoplay: true, muted: true, playsinline: true });
  const remoteGrid = h('div', { class: 'remote-grid', 'data-count': '0' });
  const connection = h('span', { class: 'label' }, 'Waiting for the others to join…');
  const side = h('div', { class: 'room-side' },
    h('div', { class: 'room-video' }, remoteGrid, localVideo, connection));
  // One tile per other participant, keyed by account id.
  const tiles = new Map();
  function tileFor(peerId) {
    let tile = tiles.get(peerId);
    if (!tile) {
      const video = h('video', { autoplay: true, playsinline: true });
      const label = h('span', { class: 'label' }, 'Connecting…');
      tile = { el: h('div', { class: 'room-tile' }, video, label), video, label, name: '', stream: null };
      tiles.set(peerId, tile);
      remoteGrid.append(tile.el);
      remoteGrid.dataset.count = String(tiles.size);
      connection.hidden = true;
    }
    return tile;
  }
  function removeTile(peerId) {
    const tile = tiles.get(peerId);
    if (!tile) return;
    tile.el.remove();
    tiles.delete(peerId);
    remoteGrid.dataset.count = String(tiles.size);
    connection.hidden = tiles.size > 0;
  }

  const viewer = await renderDocument(original, (page, x, y, aspect) => {
    if (!pendingMark) return;
    const w = pendingMark.w;
    const hgt = (w / pendingMark.ratio) * aspect;
    const mark = { id: crypto.randomUUID(), page, x: Math.min(x, 1 - w), y: Math.min(y, 1 - hgt), w, h: hgt,
      image: pendingMark.image, by: profile.id, kind: pendingMark.kind };
    pendingMark = null;
    viewer.setPlacing(false);
    setMarks([...marks, mark], true);
  });
  const docPane = h('div', { class: 'room-doc' }, viewer.el);

  let room;
  let localStream = null;
  let recorder = null;

  // The notary's browser records the whole session once the notary and at least one signer are live.
  function maybeRecord() {
    if (!isNotary || !localStream) return;
    const streams = [...tiles.values()].map((t) => t.stream).filter(Boolean);
    if (!recorder && streams.length) {
      recorder = recordSession(() => [...[...tiles.values()].map((t) => t.video), localVideo]);
      recorder.addStream(localStream);
    }
    if (recorder) streams.forEach((stream) => recorder.addStream(stream));
  }

  async function setMarks(next, share) {
    marks = next;
    viewer.setMarks(marks);
    if (share) {
      try {
        await rpc('save_marks', { p_request: id, p_marks: marks });
        await room.send({ type: 'marks', marks });
      } catch (error) {
        toast(errorText(error), true);
      }
    }
  }
  viewer.setMarks(marks);

  function placeSignature(kind) {
    const pad = signaturePad();
    const dialog = h('div', { class: 'panel stack' },
      h('h3', {}, kind === 'notary_signature' ? 'Your notary signature' : 'Draw your signature'),
      pad.el,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-accent btn-sm', onclick: () => {
          const sig = pad.toDataUrl();
          if (!sig) { toast('Draw your signature first.', true); return; }
          pendingMark = { image: sig.url, ratio: sig.ratio, w: 0.28, kind };
          viewer.setPlacing(true);
          dialog.remove();
          toast('Now click the spot on the document where it goes.');
        } }, 'Use this signature'),
        h('button', { type: 'button', class: 'btn btn-outline btn-sm', onclick: () => pad.reset() }, 'Clear'),
        h('button', { type: 'button', class: 'text-link', onclick: () => dialog.remove() }, 'Cancel')));
    controls.prepend(dialog);
  }

  function undoMine() {
    const mine = marks.filter((m) => m.by === profile.id);
    if (!mine.length) return;
    const last = mine[mine.length - 1];
    setMarks(marks.filter((m) => m.id !== last.id), true);
  }

  const controls = h('div', { class: 'panel stack' });

  if (isNotary) {
    const checks = await must(supabase.from('identity_checks').select('*').eq('request_id', id));
    const profiles = await must(supabase.from('profiles').select('id,full_name,email').in('id', signerIds));
    const signers = await Promise.all(signerIds.map(async (signerId) => {
      const check = checks.find((c) => c.signer_id === signerId);
      if (!check) throw new Error('A signer on this document has no identity check.');
      const images = await Promise.all([check.id_front_path, check.id_back_path, check.selfie_path].filter(Boolean)
        .map(async (p) => URL.createObjectURL(await download('identity', p))));
      return { id: signerId, check, images, profile: profiles.find((p) => p.id === signerId) || {} };
    }));
    const confirmed = new Set(signers.filter((s) => s.check.notary_confirmed_at).map((s) => s.id));
    const signerNames = signers.map((s) => s.check.id_data.full_name);
    const finishBtn = h('button', { type: 'button', class: 'btn btn-accent', disabled: confirmed.size < signers.length }, 'Seal and finish');
    const p12 = h('input', { type: 'file', accept: '.p12,.pfx,application/x-pkcs12' });
    const pass = input('passphrase', { type: 'password', autocomplete: 'off' });
    const instrumentDate = input('instrument_date', { type: 'date', required: true });
    const granteeName = input('grantee_name', { autocomplete: 'off' });
    const granteeAddress = input('grantee_address', { autocomplete: 'off' });
    const landCounty = input('land_county', { autocomplete: 'off' });

    const signerCards = signers.map((signer, index) => {
      const { check } = signer;
      const box = h('input', { type: 'checkbox', id: `confirm-${signer.id}`, checked: confirmed.has(signer.id), disabled: confirmed.has(signer.id) });
      box.addEventListener('change', async () => {
        if (!box.checked) return;
        try {
          await rpc('confirm_signer', { p_request: id, p_signer: signer.id });
          box.disabled = true;
          confirmed.add(signer.id);
          finishBtn.disabled = confirmed.size < signers.length;
          room.send({ type: 'notice', to: signer.id, text: 'The notary confirmed your identity.' });
        } catch (error) {
          box.checked = false;
          toast(errorText(error), true);
        }
      });
      return h('div', { class: 'signer-card stack' },
        h('h3', {}, signers.length > 1 ? `Signer ${index + 1} of ${signers.length}` : 'Signer'),
        h('p', {}, h('strong', {}, check.id_data.full_name), h('br'),
          `${check.id_data.id_type}, ${check.id_data.issuer}, ending ${check.id_data.id_last4}, expires ${check.id_data.expires} (do not write the ID number in your journal)`, h('br'),
          `Born ${check.id_data.birth_date || 'not on barcode'}`, h('br'),
          `Located: ${check.signer_location || (index === 0 ? request.signer_location : '')}`, h('br'), signer.profile.email || ''),
        h('div', { class: 'grid-cols' }, signer.images.map((src) => h('img', { class: 'id-preview', src, alt: 'Identity photo' }))),
        h('p', { class: 'muted' }, `Automatic face match: ${Math.round((1 - check.face_distance) * 100)}%. Live check ${check.liveness_passed ? 'passed' : 'not passed'}. Identity quiz ${check.quiz_status === 'passed' ? 'passed' : 'not taken'}.`),
        h('label', { class: 'row', for: `confirm-${signer.id}` }, box,
          'I compared this signer on video with the ID, and they told me they understand the document and sign it willingly.'),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn btn-outline btn-sm', onclick: () => room.send({ type: 'ask-sign', to: signer.id }) }, 'Ask to sign')));
    });

    finishBtn.addEventListener('click', () => busy(finishBtn, async () => {
      const unsigned = signers.filter((signer) => !marks.some((m) => m.by === signer.id));
      if (unsigned.length) throw new Error(`Still waiting for a signature from ${unsigned.map((u) => u.check.id_data.full_name).join(' and ')}.`);
      if (!instrumentDate.value) throw new Error('Enter the date written on the document for the journal.');
      if (granteeName.value.trim() && !granteeAddress.value.trim()) throw new Error('Enter the other party\'s address for the journal.');
      if (!p12.files[0]) throw new Error('Choose your digital certificate file.');
      if (!notary.seal_path || !notary.signature_path) throw new Error('Add your seal and signature in your notary profile first.');
      const [seal, signature] = await Promise.all([
        download('notary-files', notary.seal_path).then(blobToDataUrl),
        download('notary-files', notary.signature_path).then(blobToDataUrl),
      ]);
      const { composeNotarized, certificateText, signWithCertificate } = await import('../lib/compose.js');
      const now = new Date();
      const pdf = await composeNotarized({
        original,
        marks,
        certificate: certificateText({
          form: request.certificate_form, details: request.certificate_details, state: rules.state, stateName: rules.name, signerNames,
          notaryName: notary.legal_name, date: now, county: notary.county,
        }),
        seal,
        notarySignature: signature,
        notary: { ...notary, state: rules.state, state_name: rules.name, request_id: id },
        count: request.seal_count,
      });
      const signed = await signWithCertificate(pdf, new Uint8Array(await p12.files[0].arrayBuffer()), pass.value,
        { name: notary.legal_name, location: jurisdiction(rules.state, rules.name).place(notary.county) });
      let recordingPath = null;
      if (recorder) {
        const video = await recorder.stop();
        recorder = null;
        const ext = video.type.includes('mp4') ? 'mp4' : 'webm';
        recordingPath = await upload('recordings', `${profile.id}/${id}.${ext}`, video, video.type);
      }
      const notarizedPath = await upload('notary-files', `${profile.id}/outgoing/${id}.pdf`,
        new Blob([signed], { type: 'application/pdf' }), 'application/pdf');
      await callFunction('finalize', {
        request_id: id,
        staged_path: notarizedPath,
        recording_path: recordingPath,
        journal: {
          instrument_date: instrumentDate.value,
          grantee_name: granteeName.value.trim(),
          grantee_address: granteeAddress.value.trim(),
          land_county: landCounty.value.trim(),
        },
      });
      await room.send({ type: 'done' });
      toast('Notarized. The signer who started the request can now pay, and every signer can then download it.');
      location.hash = '#/notary';
    }));

    const reject = h('button', { type: 'button', class: 'btn btn-outline btn-sm' }, 'End without notarizing');
    reject.addEventListener('click', () => {
      const reason = window.prompt('Reason (shown to the signer). Leave empty to send them back to the line.');
      if (reason === null) return;
      busy(reject, async () => {
        if (recorder) await recorder.stop();
        await rpc('end_without_notarizing', { p_request: id, p_reason: reason, p_requeue: !reason.trim() });
        await room.send({ type: 'ended', reason });
        location.hash = '#/notary';
      });
    });

    const sealCount = request.seal_count || 1;
    controls.append(
      h('p', { class: 'note-box' }, [
        signers.length > 1 ? `${signers.length} signers on this document.` : 'One signer on this document.',
        sealCount > 1
          ? `The signer asked for ${sealCount} notarial certificates. Each one is added as its own certificate page with your seal.`
          : 'One notarial certificate.',
      ].join(' ')),
      ...signerCards,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-outline btn-sm', onclick: undoMine }, 'Undo my last mark')),
      h('h3', {}, 'Journal details'),
      field('Date on the document', instrumentDate, 'the date the document itself is dated'),
      field('Other party to the document', granteeName, 'grantee or recipient, if there is one'),
      field('Other party\'s address', granteeAddress),
      field('County where the land is', landCounty, 'real estate documents only'),
      field('Digital certificate file', p12, 'stays on this computer'),
      field('Certificate passphrase', pass),
      finishBtn,
      reject);
  } else {
    controls.append(
      h('h3', {}, 'Your notary'),
      h('p', {}, `${notary.legal_name}, Notary Public, State of ${rules.name}`),
      signerIds.length > 1 ? h('p', { class: 'muted' }, `${signerIds.length} signers on this document. Each of you signs in your own spot when the notary asks.`) : null,
      h('p', { class: 'muted' }, 'Show your ID to the camera when asked. Sign only when the notary asks you to.'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-accent btn-sm', onclick: () => placeSignature('signer_signature') }, 'Sign the document'),
        h('button', { type: 'button', class: 'btn btn-outline btn-sm', onclick: undoMine }, 'Undo my signature')));
  }
  side.append(controls);

  mount(h('div', { class: 'wrap' }, h('div', { class: 'room' }, docPane, side)));

  room = await openRoom({
    requestId: id,
    userId: profile.id,
    name: isNotary ? `${notary.legal_name} (notary)` : (profile.full_name || 'Signer'),
    onPeer: (peerId, update) => {
      const tile = tileFor(peerId);
      if (update.name) tile.name = update.name;
      if (update.stream && tile.stream !== update.stream) {
        tile.stream = update.stream;
        tile.video.srcObject = update.stream;
        maybeRecord();
      }
      const state = update.state || (tile.stream ? 'connected' : 'connecting');
      tile.label.textContent = { connected: tile.name || 'Connected', connecting: 'Connecting…', new: 'Connecting…',
        disconnected: 'Reconnecting…', failed: 'Connection lost' }[state] || tile.name;
    },
    onPeerLeft: removeTile,
    onMessage: (msg) => {
      if (msg.type === 'marks') setMarks(msg.marks, false);
      else if (msg.type === 'ask-sign') toast('The notary is ready for your signature. Choose Sign the document.');
      else if (msg.type === 'notice') toast(msg.text);
      else if (msg.type === 'done') { location.hash = `#/request/${id}`; }
      else if (msg.type === 'ended') { location.hash = `#/request/${id}`; }
    },
  });
  try {
    localStream = await room.start();
    localVideo.srcObject = localStream;
    maybeRecord();
  } catch (error) {
    toast(error.name === 'NotAllowedError' ? 'Allow camera and microphone to continue.' : errorText(error), true);
  }

  const statusWatch = supabase.channel(`room-status-${id}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'requests', filter: `id=eq.${id}` }, (payload) => {
      if (!isNotary && payload.new.status !== 'in_session') location.hash = `#/request/${id}`;
    })
    .subscribe();

  return () => {
    if (recorder) recorder.stop();
    room.close();
    viewer.destroy();
    supabase.removeChannel(statusWatch);
  };
}
