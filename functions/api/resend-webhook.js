/**
 * POST /api/resend-webhook  (NEW FILE — deploy as functions/api/resend-webhook.js)
 *
 * Resend (Svix) webhook receiver: automatic suppression wiring.
 *   email.bounced    (hard bounce)  → subscribers.status = 'suppressed'
 *   email.complained (spam report)  → subscribers.status = 'suppressed'
 *   email.suppressed / delivery delayed etc. → logged only
 *
 * Effect: welcome-send / subscribe flows only act on status='active'
 * (see functions/api/subscribe.js status checks), so a 'suppressed'
 * subscriber is never mailed again by our own sequence, on top of
 * Resend's platform-level suppression.
 *
 * Security: Svix signature verification is MANDATORY.
 *   Env: RESEND_WEBHOOK_SECRET = the whsec_... secret issued when the
 *   webhook endpoint is registered in Resend (store ONLY as a
 *   Cloudflare Pages secret; never in code or repo).
 *
 * Rollback: delete this file + remove the webhook endpoint in Resend;
 * subscribers rows keep status history in subscriber_events.
 */

const TOLERANCE_SEC = 300; // Svix recommended 5-minute tolerance

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function verifySvix(secret, id, timestamp, signatureHeader, rawBody) {
  if (!secret || !id || !timestamp || !signatureHeader) return false;
  const ts = parseInt(timestamp, 10);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Date.now() / 1000 - ts) > TOLERANCE_SEC) return false;

  const keyBytes = b64ToBytes(secret.replace(/^whsec_/, ''));
  const key = await crypto.subtle.importKey(
    'raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`);
  const sig = await crypto.subtle.sign('HMAC', key, signed);
  const expected = btoa(String.fromCharCode(...new Uint8Array(sig)));

  // Header format: "v1,<base64sig> v1,<base64sig2> ..."
  return signatureHeader.split(' ').some((part) => {
    const [version, value] = part.split(',');
    return version === 'v1' && value === expected;
  });
}

async function recordEvent(env, subscriberId, eventType, metadata) {
  try {
    await env.DB.prepare(
      'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)',
    ).bind(
      crypto.randomUUID(), subscriberId, eventType,
      JSON.stringify(metadata || {}), new Date().toISOString(),
    ).run();
  } catch (e) {
    console.error('[resend-webhook] event insert failed', e);
  }
}

export async function onRequestPost({ request, env }) {
  const rawBody = await request.text();

  const ok = await verifySvix(
    env.RESEND_WEBHOOK_SECRET,
    request.headers.get('svix-id'),
    request.headers.get('svix-timestamp'),
    request.headers.get('svix-signature'),
    rawBody,
  );
  if (!ok) return new Response('invalid signature', { status: 401 });

  let payload;
  try { payload = JSON.parse(rawBody); } catch {
    return new Response('invalid json', { status: 400 });
  }

  const type = payload.type || '';
  const to = payload.data?.to;
  const email = Array.isArray(to) ? to[0] : to;
  if (!email) return new Response('no recipient', { status: 200 });

  if (type === 'email.bounced' || type === 'email.complained') {
    const sub = await env.DB.prepare(
      'SELECT id, status FROM subscribers WHERE email = ?',
    ).bind(String(email).trim().toLowerCase()).first();

    if (sub && sub.status !== 'suppressed' && sub.status !== 'unsubscribed') {
      await env.DB.prepare(
        'UPDATE subscribers SET status = ?, updated_at = ? WHERE id = ?',
      ).bind('suppressed', new Date().toISOString(), sub.id).run();
      await recordEvent(env, sub.id,
        type === 'email.bounced' ? 'resend_bounced_suppressed' : 'resend_complained_suppressed',
        { resend_email_id: payload.data?.email_id || null, type });
    }
  }

  // Acknowledge everything else (delivered/opened/etc.) without action.
  return new Response('ok', { status: 200 });
}
