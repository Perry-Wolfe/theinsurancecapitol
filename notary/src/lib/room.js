// Live session link between the signers and the notary: audio and video over WebRTC, with signaling and
// document updates sent through a private realtime channel that only the session's participants can join.
import { supabase, config, callFunction } from './supa.js';

// Relay credentials come from the server; the built-in discovery servers are the fallback.
async function iceServers() {
  try {
    const result = await callFunction('ice', {});
    return result.iceServers && result.iceServers.length ? result.iceServers : config.iceServers;
  } catch (_) {
    return config.iceServers;
  }
}

// Each participant keeps one peer connection per other participant (a small mesh: the notary and up to
// four signers). Connection messages are addressed to one participant; document updates go to everyone.
export async function openRoom({ requestId, userId, name, onPeer, onPeerLeft, onMessage }) {
  const channel = supabase.channel(`session:${requestId}`, {
    config: { private: true, broadcast: { self: false, ack: true } },
  });
  const servers = await iceServers();
  const peers = new Map();
  let localStream = null;

  const send = (payload) => channel.send({ type: 'broadcast', event: 'msg', payload: { ...payload, from: userId } });

  function dropPeer(peerId) {
    const peer = peers.get(peerId);
    if (!peer) return;
    peer.pc.close();
    peers.delete(peerId);
    onPeerLeft(peerId);
  }

  function createPeer(peerId, peerName) {
    dropPeer(peerId);
    const pc = new RTCPeerConnection({ iceServers: servers });
    // Perfect negotiation: the participant with the higher id yields when both offer at once.
    const peer = { pc, name: peerName || '', polite: userId > peerId, makingOffer: false, ignoreOffer: false };
    peers.set(peerId, peer);
    pc.ontrack = ({ streams }) => onPeer(peerId, { stream: streams[0], name: peer.name });
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) send({ type: 'ice', to: peerId, candidate: candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      onPeer(peerId, { state: pc.connectionState, name: peer.name });
      if (pc.connectionState === 'failed') pc.restartIce();
    };
    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        await send({ type: 'sdp', to: peerId, description: pc.localDescription.toJSON() });
      } finally {
        peer.makingOffer = false;
      }
    };
    if (localStream) for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
    return peer;
  }

  channel.on('broadcast', { event: 'msg' }, async ({ payload }) => {
    const from = payload.from;
    if (from === userId) return;
    if (payload.to && payload.to !== userId) return;
    if (payload.type === 'hello') {
      // A participant joined or rejoined: start fresh with them and introduce ourselves.
      createPeer(from, payload.name);
      send({ type: 'hello-back', to: from, name });
    } else if (payload.type === 'hello-back') {
      // The other side started fresh with us, so we do the same.
      createPeer(from, payload.name);
    } else if (payload.type === 'bye') {
      dropPeer(from);
    } else if (payload.type === 'sdp') {
      const peer = peers.get(from) || createPeer(from, '');
      const { pc } = peer;
      const description = payload.description;
      const collision = description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
      peer.ignoreOffer = !peer.polite && collision;
      if (peer.ignoreOffer) return;
      await pc.setRemoteDescription(description);
      if (description.type === 'offer') {
        await pc.setLocalDescription();
        await send({ type: 'sdp', to: from, description: pc.localDescription.toJSON() });
      }
    } else if (payload.type === 'ice') {
      const peer = peers.get(from);
      if (!peer) return;
      try {
        await peer.pc.addIceCandidate(payload.candidate);
      } catch (error) {
        if (!peer.ignoreOffer) throw error;
      }
    } else {
      onMessage(payload);
    }
  });

  await supabase.realtime.setAuth();
  await new Promise((resolve, reject) => {
    channel.subscribe((status, error) => {
      if (status === 'SUBSCRIBED') resolve();
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(error || new Error('Could not join the session'));
    });
  });

  async function start() {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    // Everyone already here rebuilds their connection with us on hello, now carrying our camera.
    await send({ type: 'hello', name });
    return localStream;
  }

  function close() {
    send({ type: 'bye' }).catch(() => {});
    if (localStream) localStream.getTracks().forEach((t) => t.stop());
    for (const peer of peers.values()) peer.pc.close();
    peers.clear();
    supabase.removeChannel(channel);
  }

  return { start, send, close };
}

// Records the session in the notary's browser: every camera tiled in a grid, with all audio mixed.
// Participants who join after recording starts are added as they arrive.
export function recordSession(tiles) {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  let running = true;
  const draw = () => {
    if (!running) return;
    const videos = tiles().filter((v) => v.readyState >= 2);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const cols = Math.ceil(Math.sqrt(Math.max(videos.length, 1)));
    const rows = Math.ceil(Math.max(videos.length, 1) / cols);
    const w = canvas.width / cols;
    const hgt = canvas.height / rows;
    videos.forEach((video, i) => {
      const scale = Math.min(w / (video.videoWidth || w), hgt / (video.videoHeight || hgt));
      const vw = (video.videoWidth || w) * scale;
      const vh = (video.videoHeight || hgt) * scale;
      ctx.drawImage(video, (i % cols) * w + (w - vw) / 2, Math.floor(i / cols) * hgt + (hgt - vh) / 2, vw, vh);
    });
    ctx.fillStyle = '#fff';
    ctx.font = '16px sans-serif';
    ctx.fillText(new Date().toISOString(), 12, canvas.height - 12);
    requestAnimationFrame(draw);
  };
  draw();

  const audio = new AudioContext();
  const mix = audio.createMediaStreamDestination();
  const mixed = new Set();
  function addStream(stream) {
    if (!stream || mixed.has(stream.id) || !stream.getAudioTracks().length) return;
    mixed.add(stream.id);
    audio.createMediaStreamSource(stream).connect(mix);
  }
  const stream = new MediaStream([...canvas.captureStream(15).getVideoTracks(), ...mix.stream.getAudioTracks()]);
  const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    .find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 1200000 });
  const chunks = [];
  recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
  recorder.start(5000);

  return {
    type,
    addStream,
    stop: () => new Promise((resolve) => {
      recorder.onstop = () => {
        running = false;
        audio.close();
        resolve(new Blob(chunks, { type: type.split(';')[0] }));
      };
      recorder.stop();
    }),
  };
}
