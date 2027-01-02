/**
 * POST /api/subscribe — BNotes 電子報訂閱（Cloudflare Pages Function）
 * 後端：BNotes 專屬 Cloudflare D1（binding: DB，database "bnotes"）
 *
 * 【2027-01-01 改版：collect-only 即時下載模式（Stanley 核准，比照知橄 2026-12-25 模式）】
 * 背景：DOI 流程的鉛磁鐵交付點在確認頁，寄送暫停期間（send-gate.js
 * SENDING_PAUSED = true）新訂閱者收不到確認信 → 到不了確認頁 → 拿不到
 * 《手沖黃金參數速查表》；且名單只停在 pending，未落袋。本版改為：
 *   - 送出 → 直接寫入 status='active' 落袋，並寫入 subscriber_events
 *     'collected' 事件，metadata 帶 confirmed_via='collect_only' 標記；
 *     不產生 confirm_token、不呼叫任何寄信函式（confirm-send／歡迎序列皆不觸發）。
 *   - 回應帶 download_url，前端成功態當場渲染下載按鈕（價值當場交付、零寄信）。
 *   - TTL 清理（cleanupExpiredPending）只刪 status='pending' 的過期列，
 *     'active'（含 collect-only 落袋列）永遠不在刪除範圍——名單不再流失。
 *   - 重複訂閱冪等：已在名單（含 DOI 時代 active 與舊 pending 轉換）→ 回成功
 *     且仍給 download_url；舊 pending 列於再次提交時直接轉為落袋（清 token）。
 *   - 已退訂者重新提交 → 重新落袋（active＋collected 事件標記 resubscribed）。
 *   - quarantined（污染隔離）→ 回與一般成功相同的回應形狀，不寫入、不洩漏狀態。
 *
 * 【名單治理紅線】collect-only 名單未經 DOI 驗證。依「永不寄未驗證名單」
 * （2026-12-15 污染教訓），此批名單在 Brevo 開通後不得直接寄送：寄送前
 * 必須先補 DOI 確認，或依 'collected' 事件／confirmed_via='collect_only'
 * 標記隔離。標記即為此設，不得省略。
 *
 * 防污染設計（沿用 2026-12-14 修復，背景：12-13 起機器／名單污染灌入 108+ 筆）：
 *   - Honeypot：body.website 有值 → 回假成功，不寫入
 *   - Cloudflare Turnstile：env.TURNSTILE_SECRET_KEY 有設定時強制伺服端驗證
 *     （siteverify）；未設定時為過渡模式，並 console.warn 提醒。
 *     前端 sitekey 由 /api/subscribe-config 依 env.TURNSTILE_SITE_KEY 供應。
 *   - 伺服器端 email 格式驗證；每筆狀態變化寫入 subscriber_events
 *   - Rate limit：3 次 / 10 分鐘 / IP（in-memory）
 * Env: DB (D1 binding，見 wrangler.toml [[d1_databases]])、
 *      TURNSTILE_SECRET_KEY / TURNSTILE_SITE_KEY（選配，見上）
 */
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
const DOWNLOAD_URL = '/downloads/pour-over-cheat-sheet.pdf';
const COLLECTED_MSG = '訂閱成功！《手沖黃金參數速查表》不用等信，現在就下載 👇';
const ALREADY_MSG = '你已經是 BNotes 讀者了 🎉 《手沖黃金參數速查表》在這裡，直接下載 👇';

function collectedResp(message, status, hdrs) {
  return jsonResp({ ok: true, message, download_url: DOWNLOAD_URL }, status, hdrs);
}

/** Turnstile 伺服端驗證。secret 未設定 → 過渡模式回 { enforced:false, ok:true }。 */
async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET_KEY) {
    console.warn('[subscribe] TURNSTILE_SECRET_KEY not set — running transition mode (no Turnstile enforcement)');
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

/** 順手清除過期未確認的 pending（僅 DOI 時代遺留列）。best-effort，失敗不影響主流程。
 *  刪除條件寫死 status='pending'：collect-only 落袋列為 status='active'，
 *  永遠不被此清理觸及——這是「名單不因 TTL 流失」的結構保證。
 *  寄送暫停期間停用刪除（遺留 pending 無法完成 DOI，刪了即資料流失）；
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

function collectedEvent(env, subscriberId, metadata, nowIso) {
  return env.DB.prepare(
    'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
  ).bind(crypto.randomUUID(), subscriberId, 'collected', JSON.stringify(metadata), nowIso);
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
  const nowIso = new Date().toISOString();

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
      // Idempotent: already on the list → success, no duplicate write, download still served.
      return collectedResp(ALREADY_MSG, 200, hdrs);
    }

    if (existing && existing.status === 'quarantined') {
      // 污染隔離名單：回與一般成功相同的回應形狀，不寫入、不寄信、不洩漏狀態。
      return collectedResp(COLLECTED_MSG, 200, hdrs);
    }

    if (existing && existing.status === 'pending') {
      // DOI 時代遺留的 pending：再次提交即轉為 collect-only 落袋，清掉 token，
      // 不寄確認信（寄送暫停期間本就無信可寄），下載當場給。
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE subscribers SET status = 'active', confirm_token = NULL, confirm_expires_at = NULL, source = ?, updated_at = ? WHERE id = ?"
        ).bind(source, nowIso, existing.id),
        collectedEvent(env, existing.id, { confirmed_via: 'collect_only', source, converted_from: 'pending' }, nowIso),
      ]);
      return collectedResp(COLLECTED_MSG, 200, hdrs);
    }

    if (existing && existing.status === 'unsubscribed') {
      // 重新訂閱：直接落袋（active），事件標記 resubscribed；不走 DOI、不寄信。
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE subscribers SET status = 'active', confirm_token = NULL, confirm_expires_at = NULL, source = ?, updated_at = ? WHERE id = ?"
        ).bind(source, nowIso, existing.id),
        collectedEvent(env, existing.id, { confirmed_via: 'collect_only', source, resubscribed: true }, nowIso),
      ]);
      return collectedResp(COLLECTED_MSG, 200, hdrs);
    }

    if (existing) {
      // 其他狀態（如 suppressed）：不寫入，回一般成功形狀，不洩漏狀態。
      return collectedResp(COLLECTED_MSG, 200, hdrs);
    }

    const id = crypto.randomUUID();
    const unsubToken = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO subscribers (id, email, status, source, unsubscribe_token, confirm_token, confirm_expires_at, ip_country, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)'
      ).bind(id, email, 'active', source, unsubToken, country, nowIso, nowIso),
      collectedEvent(env, id, { confirmed_via: 'collect_only', source }, nowIso),
    ]);
    return collectedResp(COLLECTED_MSG, 201, hdrs);
  } catch (err) {
    console.error('[subscribe] D1 error', err);
    return jsonResp({ ok: false, error: '伺服器錯誤，請稍後再試' }, 500, hdrs);
  }
}
