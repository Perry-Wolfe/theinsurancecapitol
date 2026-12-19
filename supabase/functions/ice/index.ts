// Short-lived video relay (TURN) credentials from Cloudflare so calls connect on strict networks.
// Falls back to public discovery servers when the relay is not configured.
import { caller, json, serve } from '../_shared/common.ts';

const FALLBACK = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

serve(async (req) => {
  await caller(req);
  const keyId = Deno.env.get('CLOUDFLARE_TURN_KEY_ID');
  const token = Deno.env.get('CLOUDFLARE_TURN_API_TOKEN');
  if (!keyId || !token) return json(req, { iceServers: FALLBACK, relay: false });
  const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: 4 * 60 * 60 }),
  });
  if (!res.ok) {
    console.error('Cloudflare TURN', res.status, await res.text());
    return json(req, { iceServers: FALLBACK, relay: false });
  }
  const data = await res.json();
  return json(req, { iceServers: data.iceServers, relay: true });
});
