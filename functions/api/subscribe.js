/**
 * POST /api/subscribe — BNotes 電子報訂閱（Cloudflare Pages Function）
 * 後端：BNotes 專屬 Cloudflare D1（binding: DB，database "bnotes"）
 * 防污染設計（2026-12-14 修復，背景：12-13 起機器／名單污染灌入 108+ 筆）：
 *   - Honeypot：body.website 有值 → 回假成功，不寫入
 *   - Cloudflare Turnstile：env.TURNSTILE_SECRET_KEY 有設定時強制伺服端驗證
 *     （siteverify）；未設定時為過渡模式（僅 DOI 防線），並 console.warn 提醒。
 *     前端 sitekey 由 /api/subscribe-config 依 env.TURNSTILE_SITE_KEY 供應，
 *     widget 建立後只需在 Pages 後台補兩個 env 變數即全量啟用，不必改版。
 *   - DOI 雙重確認：送出 → status='pending' + 寄確認信（_lib/confirm-send.js）；
 *     點確認連結（/api/confirm）才轉 'active' 並觸發歡迎序列。
 *     pending 過期（confirm_expires_at，TTL 見 CONFIRM_TTL_DAYS：正常 7 天）
 *     由 subscribe 每次呼叫順手清除（opportunistic cleanup）；排程化清理（cron）待實作。
 *     寄送暫停期間（SENDING_PAUSED）：cleanup 停用刪除、新 pending TTL 拉長至
 *     180 天——暫停期新訂閱無法完成 DOI，不得因 TTL 到期流失（2026-12-25 工單）。
 *   - 冪等：已 active → 回成功不重複寫入；已 pending → 換新 token 重寄確認信；
 *     已退訂 → 轉 pending 待確認（確認後記 resubscribed 並轉 active，不重寄歡迎序列）；
 *     quarantined（污染隔離）→ 回與 pending 相同的成功訊息，不寫入、不寄信（不洩漏狀態）。
 *   - 伺服器端 email 格式驗證；每筆狀態變化寫入 subscriber_events
 *   - Rate limit：3 次 / 10 分鐘 / IP（in-memory）
 * Env: DB (D1 binding，見 wrangler.toml [[d1_databases]])、
 *      RESEND_API_KEY（寄確認信）、TURNSTILE_SECRET_KEY / TURNSTILE_SITE_KEY（選配，見上）
 */
import { sendConfirmationEmail, CONFIRM_TTL_DAYS } from '../_lib/confirm-send.js';
import { SENDING_PAUSED } from '../_lib/send-gate.js';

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
const PENDING_MSG = '已收到你的訂閱申請 📩 BNotes 電子報目前暫停寄送，你的訂閱資料已保留；恢復寄送後會再寄確認信給你完成訂閱，速查表屆時一併送上。';

/** Turnstile 伺服端驗證。secret 未設定 → 過渡模式回 { enforced:false, ok:true }。 */
async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET_KEY) {
    console.warn('[subscribe] TURNSTILE_SECRET_KEY not set — running DOI-only transition mode');
    return { enforced: false, ok: true };
  }
  if (!token) return { enforced: true, ok: false };
  try {
    const form = new URLSearchParams();
    form.set('secret', env.TURNSTILE_SECRET_KEY);
    form.set('response', token);
    if (ip && ip !== 'unknown') form.set('remoteip', ip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const data = await res.json().catch(() => ({}));
    return { enforced: true, ok: data.success === true };
  } catch (err) {
    console.error('[subscribe] turnstile siteverify failed', err);
    return { enforced: true, ok: false };
  }
}

/** 順手清除過期未確認的 pending。best-effort，失敗不影響主流程。
 *  寄送暫停期間停用刪除：暫停期 pending 無法完成 DOI（無信可點），刪了即資料流失；
 *  Brevo 重啟（SENDING_PAUSED=false）後自動恢復清除。 */
async function cleanupExpiredPending(env) {
  if (SENDING_PAUSED) return;
  try {
    await env.DB
      .prepare("DELETE FROM subscribers WHERE status = 'pending' AND confirm_expires_at IS NOT NULL AND confirm_expires_at < ?")
      .bind(new Date().toISOString())
      .run();
  } catch (err) {
    console.warn('[subscribe] pending cleanup failed', err);
  }
}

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

  // Turnstile（secret 有設定才強制）
  const ts = await verifyTurnstile(env, body.turnstile_token || body['cf-turnstile-response'] || '', clientIp);
  if (ts.enforced && !ts.ok) {
    return jsonResp({ ok: false, error: '人機驗證未通過，請重新整理頁面再試' }, 403, hdrs);
  }

  const source = ALLOWED_SOURCES.has(body.source) ? body.source : 'footer';
  const country = request.cf?.country || null;
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresIso = new Date(now.getTime() + CONFIRM_TTL_DAYS * 86400000).toISOString();

  if (!env.DB) {
    console.error('[subscribe] D1 binding DB not configured');
    return jsonResp({ ok: false, error: '伺服器錯誤，請稍後再試' }, 500, hdrs);
  }

  const bg = (p) => { if (typeof waitUntil === 'function') waitUntil(Promise.resolve(p).catch((e) => console.error('[subscribe] bg failed', e))); };

  try {
    bg(cleanupExpiredPending(env));

    const existing = await env.DB
      .prepare('SELECT id, status, unsubscribe_token FROM subscribers WHERE email = ?')
      .bind(email)
      .first();

    if (existing && existing.status === 'active') {
      // Idempotent: already subscribed → success, no duplicate write, no event.
      return jsonResp({ ok: true, message: '你已經是 BNotes 讀者了 🎉' }, 200, hdrs);
    }

    if (existing && existing.status === 'quarantined') {
      // 污染隔離名單：回與 pending 相同的成功訊息，不寫入、不寄信、不洩漏狀態。
      return jsonResp({ ok: true, message: PENDING_MSG }, 200, hdrs);
    }

    const confirmToken = crypto.randomUUID();

    if (existing && existing.status === 'pending') {
      // 換新 token（舊連結即失效）並重寄確認信。
      await env.DB.batch([
        env.DB.prepare(
          'UPDATE subscribers SET confirm_token = ?, confirm_expires_at = ?, source = ?, updated_at = ? WHERE id = ?'
        ).bind(confirmToken, expiresIso, source, nowIso, existing.id),
        env.DB.prepare(
          'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(crypto.randomUUID(), existing.id, 'confirmation_resent', JSON.stringify({ source }), nowIso),
      ]);
      bg(sendConfirmationEmail(env, { id: existing.id, email, confirm_token: confirmToken, unsubscribe_token: existing.unsubscribe_token }));
      return jsonResp({ ok: true, message: PENDING_MSG }, 200, hdrs);
    }

    if (existing && existing.status === 'unsubscribed') {
      // 恢復訂閱改走 DOI：先 pending，確認後才 active（confirm 端記 resubscribed）。
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE subscribers SET status = 'pending', confirm_token = ?, confirm_expires_at = ?, source = ?, updated_at = ? WHERE id = ?"
        ).bind(confirmToken, expiresIso, source, nowIso, existing.id),
        env.DB.prepare(
          'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(crypto.randomUUID(), existing.id, 'resubscribe_pending', JSON.stringify({ source }), nowIso),
      ]);
      bg(sendConfirmationEmail(env, { id: existing.id, email, confirm_token: confirmToken, unsubscribe_token: existing.unsubscribe_token }));
      return jsonResp({ ok: true, message: PENDING_MSG }, 200, hdrs);
    }

    const id = crypto.randomUUID();
    const unsubToken = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO subscribers (id, email, status, source, unsubscribe_token, confirm_token, confirm_expires_at, ip_country, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(id, email, 'pending', source, unsubToken, confirmToken, expiresIso, country, nowIso, nowIso),
      env.DB.prepare(
        'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(crypto.randomUUID(), id, 'pending_confirmation', JSON.stringify({ source }), nowIso),
    ]);
    bg(sendConfirmationEmail(env, { id, email, confirm_token: confirmToken, unsubscribe_token: unsubToken }));
    return jsonResp({ ok: true, message: PENDING_MSG }, 201, hdrs);
  } catch (err) {
    console.error('[subscribe] D1 error', err);
    return jsonResp({ ok: false, error: '伺服器錯誤，請稍後再試' }, 500, hdrs);
  }
}
