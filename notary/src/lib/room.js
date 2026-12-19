// Live session link between signer and notary: audio and video over WebRTC, with signaling and
// document updates sent through a private realtime channel that only the two parties can join.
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

export async function openRoom({ requestId, userId, polite, onRemoteStream, onMessage, onState }) {
  const channel = supabase.channel(`session:${requestId}`, {
    config: { private: true, broadcast: { self: false, ack: true } },
  });
  const pc = new RTCPeerConnection({ iceServers: await iceServers() });
  let makingOffer = false;
  let ignoreOffer = false;
  let localStream = null;

  const send = (payload) => channel.send({ type: 'broadcast', event: 'msg', payload: { ...payload, from: userId } });

  pc.ontrack = ({ streams }) => onRemoteStream(streams[0]);
  pc.onicecandidate = ({ candidate }) => { if (candidate) send({ type: 'ice', candidate: candidate.toJSON() }); };
  pc.onconnectionstatechange = () => onState && onState(pc.connectionState);
  pc.onnegotiationneeded = async () => {
    try {
      makingOffer = true;
      await pc.setLocalDescription();
      await send({ type: 'sdp', description: pc.localDescription.toJSON() });
    } finally {
      makingOffer = false;
    }
  };

  channel.on('broadcast', { event: 'msg' }, async ({ payload }) => {
    if (payload.from === userId) return;
    if (payload.type === 'sdp') {
      const description = payload.description;
      const collision = description.type === 'offer' && (makingOffer || pc.signalingState !== 'stable');
      ignoreOffer = !polite && collision;
      if (ignoreOffer) return;
      await pc.setRemoteDescription(description);
      if (description.type === 'offer') {
        await pc.setLocalDescription();
        await send({ type: 'sdp', description: pc.localDescription.toJSON() });
      }
    } else if (payload.type === 'ice') {
      try {
        await pc.addIceCandidate(payload.candidate);
      } catch (error) {
        if (!ignoreOffer) throw error;
      }
    } else if (payload.type === 'hello') {
      // The other side joined (or rejoined); restart negotiation from the impolite side.
      if (!polite && localStream) pc.restartIce();
      if (polite) send({ type: 'hello-back' });
    } else if (payload.type === 'hello-back') {
      if (!polite) pc.restartIce();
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
    for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
    await send({ type: 'hello' });
    return localStream;
  }

  function close() {
    if (localStream) localStream.getTracks().forEach((t) => t.stop());
    pc.close();
    supabase.removeChannel(channel);
  }

  return { start, send, close, pc };
}

// Records both sides of the session (video tiles side by side, mixed audio) in the notary's browser.
export function recordSession(localVideo, remoteVideo, localStream, remoteStream) {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  let running = true;
  const draw = () => {
    if (!running) return;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(remoteVideo, 0, 0, 640, 480);
    ctx.drawImage(localVideo, 640, 0, 640, 480);
    ctx.fillStyle = '#fff';
    ctx.font = '16px sans-serif';
    ctx.fillText(new Date().toISOString(), 12, 470);
    requestAnimationFrame(draw);
  };
  draw();

  const audio = new AudioContext();
  const mix = audio.createMediaStreamDestination();
  for (const stream of [localStream, remoteStream]) {
    if (stream.getAudioTracks().length) audio.createMediaStreamSource(stream).connect(mix);
  }
  const stream = new MediaStream([...canvas.captureStream(15).getVideoTracks(), ...mix.stream.getAudioTracks()]);
  const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    .find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 900000 });
  const chunks = [];
  recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
  recorder.start(5000);

  return {
    type,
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
