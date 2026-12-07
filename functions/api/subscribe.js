/**
 * POST /api/subscribe — BNotes 電子報訂閱（Cloudflare Pages Function）
 * 後端：BNotes 專屬 Cloudflare D1（binding: DB，database "bnotes"）
 * 行為標準（比照知橄 /api/subscribe，兩站名單完全分開）：
 *   - Honeypot：body.website 有值 → 回假成功，不寫入
 *   - 伺服器端 email 格式驗證
 *   - 冪等：已訂閱（active）→ 回成功不重複寫入；已退訂 → 恢復 active 並記 resubscribed 事件
 *   - 每筆狀態變化寫入 subscriber_events
 *   - Rate limit：3 次 / 10 分鐘 / IP（in-memory）
 * Env: DB (D1 binding，見 wrangler.toml [[d1_databases]])
 * 歡迎信序列：新增訂閱成功後以 waitUntil 背景觸發（見 _lib/welcome-send.js）；
 *   第 0 封即時寄出、第 1–3 封以 Resend scheduled_at 預約。寄信失敗不影響訂閱結果。
 */
import { runWelcomeSequence } from '../_lib/welcome-send.js';

const _subRateMap = new Map();

function checkSubRate(ip, limit = 3, windowSec = 600) {
  const now = Date.now();
  const windowMs = windowSec * 1000;
  const entry = _subRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    _subRateMap.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count++;
  return true;
}

const CORS_ORIGIN = 'https://bnotescoffee.com';

function corsHeaders(origin) {
  const allowed = (origin === CORS_ORIGIN || origin === 'http://localhost:8788')
    ? origin : CORS_ORIGIN;
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache',
  };
}

function jsonResp(data, status, hdrs) {
  return new Response(JSON.stringify(data), { status, headers: hdrs });
}

const ALLOWED_SOURCES = new Set(['homepage_footer', 'footer', 'article', 'test']);

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: corsHeaders(request.headers.get('Origin') || '') });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const hdrs = corsHeaders(request.headers.get('Origin') || '');

  const clientIp = request.headers.get('CF-Connecting-IP')
    || request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim()
    || 'unknown';
  if (!checkSubRate(clientIp, 3, 600)) {
    return jsonResp({ ok: false, error: '訂閱太頻繁，請 10 分鐘後再試' }, 429, { ...hdrs, 'Retry-After': '600' });
  }

  let body;
  try { body = await request.json(); } catch {
    return jsonResp({ ok: false, error: 'Invalid JSON' }, 400, hdrs);
  }

  // Honeypot: hidden field "website" must stay empty. Bots fill it → fake success, no write.
  if (body.website) {
    return jsonResp({ ok: true, message: '訂閱成功！每週日見 ☕' }, 200, hdrs);
  }

  const email = (body.email || '').trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return jsonResp({ ok: false, error: '請輸入有效的電子郵件' }, 422, hdrs);
  }

  const source = ALLOWED_SOURCES.has(body.source) ? body.source : 'footer';
  const country = request.cf?.country || null;
  const now = new Date().toISOString();

  if (!env.DB) {
    console.error('[subscribe] D1 binding DB not configured');
    return jsonResp({ ok: false, error: '伺服器錯誤，請稍後再試' }, 500, hdrs);
  }

  try {
    const existing = await env.DB
      .prepare('SELECT id, status FROM subscribers WHERE email = ?')
      .bind(email)
      .first();

    if (existing && existing.status === 'active') {
      // Idempotent: already subscribed → success, no duplicate write, no event.
      return jsonResp({ ok: true, message: '你已經是 BNotes 讀者了 🎉' }, 200, hdrs);
    }

    if (existing && existing.status === 'unsubscribed') {
      const token = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare(
          'UPDATE subscribers SET status = ?, unsubscribe_token = ?, source = ?, updated_at = ? WHERE id = ?'
        ).bind('active', token, source, now, existing.id),
        env.DB.prepare(
          'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(crypto.randomUUID(), existing.id, 'resubscribed', JSON.stringify({ source }), now),
      ]);
      return jsonResp({ ok: true, message: '歡迎回來！訂閱已恢復，每週日見 ☕' }, 200, hdrs);
    }

    const id = crypto.randomUUID();
    const token = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO subscribers (id, email, status, source, unsubscribe_token, ip_country, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(id, email, 'active', source, token, country, now, now),
      env.DB.prepare(
        'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(crypto.randomUUID(), id, 'subscribed', JSON.stringify({ source }), now),
    ]);
    // 歡迎信序列（新訂閱才觸發；重複訂閱／恢復訂閱不重寄）。背景執行，不阻塞回應。
    const seq = runWelcomeSequence(env, { id, email, unsubscribe_token: token }).catch((err) =>
      console.error('[subscribe] welcome sequence failed', err)
    );
    if (typeof waitUntil === 'function') waitUntil(seq);
    return jsonResp({ ok: true, message: '訂閱成功！每週日見 ☕' }, 201, hdrs);
  } catch (err) {
    console.error('[subscribe] D1 error', err);
    return jsonResp({ ok: false, error: '伺服器錯誤，請稍後再試' }, 500, hdrs);
  }
}
