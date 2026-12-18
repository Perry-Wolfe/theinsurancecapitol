// Face detection, live-person check and face match, all run on the signer's device.
import { Human } from '@vladmandic/human';

const human = new Human({
  modelBasePath: '/notary/app/vendor/models/',
  backend: 'webgl',
  debug: false,
  cacheSensitivity: 0,
  face: {
    enabled: true,
    detector: { enabled: true, rotation: true, maxDetected: 2, minConfidence: 0.4, return: false },
    mesh: { enabled: true },
    iris: { enabled: false },
    description: { enabled: true },
    emotion: { enabled: false },
    antispoof: { enabled: true },
    liveness: { enabled: true },
  },
  body: { enabled: false },
  hand: { enabled: false },
  object: { enabled: false },
  gesture: { enabled: false },
  segmentation: { enabled: false },
});

let ready;
export function loadFaceModels() {
  if (!ready) ready = human.load().then(() => human.warmup());
  return ready;
}

async function toImage(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// Returns the face embedding from the photo on the front of the ID.
export async function idPhotoEmbedding(file) {
  await loadFaceModels();
  const result = await human.detect(await toImage(file));
  const faces = result.face.filter((f) => f.embedding && f.embedding.length);
  if (!faces.length) return null;
  faces.sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]);
  return faces[0].embedding;
}

export function similarity(a, b) {
  return human.match.similarity(a, b);
}

const CHALLENGES = [
  { prompt: 'Look straight at the camera', test: (yaw) => Math.abs(yaw) < 0.12 },
  { prompt: 'Slowly turn your head to the left', test: (yaw) => yaw > 0.3 },
  { prompt: 'Now turn your head to the right', test: (yaw) => yaw < -0.3 },
  { prompt: 'Look straight at the camera again', test: (yaw) => Math.abs(yaw) < 0.12 },
];

// Runs the live check on a playing <video>. Resolves with the best frontal frame, its embedding
// and the live-person scores. Calls onPrompt with each instruction.
export async function liveCheck(video, onPrompt, timeoutMs = 60000) {
  await loadFaceModels();
  const started = Date.now();
  let step = 0;
  let best = null;
  const real = [];
  const live = [];
  onPrompt(CHALLENGES[0].prompt);
  while (Date.now() - started < timeoutMs) {
    const result = await human.detect(video);
    const faces = result.face;
    if (faces.length > 1) {
      onPrompt('Only one person should be in view');
    } else if (faces.length === 1) {
      const face = faces[0];
      const yaw = face.rotation ? face.rotation.angle.yaw : 0;
      if (typeof face.real === 'number') real.push(face.real);
      if (typeof face.live === 'number') live.push(face.live);
      if (Math.abs(yaw) < 0.12 && face.embedding && face.embedding.length
          && (!best || face.faceScore > best.score)) {
        best = { score: face.faceScore, embedding: face.embedding };
      }
      if (CHALLENGES[step].test(yaw)) {
        step += 1;
        if (step === CHALLENGES.length) break;
        onPrompt(CHALLENGES[step].prompt);
      }
    } else {
      onPrompt('Center your face in the frame');
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  const passed = step === CHALLENGES.length && best !== null && avg(real) >= 0.5 && avg(live) >= 0.5;
  return { passed, embedding: best ? best.embedding : null, real: avg(real), live: avg(live) };
}

export function snapshot(video) {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
}
