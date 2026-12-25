/**
 * BNotes 歡迎信序列寄送（Resend）
 * 觸發：/api/subscribe 新增訂閱成功後（waitUntil 背景執行，不阻塞訂閱回應）。
 * 機制：第 0 封即時寄出；第 1–3 封以 Resend scheduled_at 預約
 *       （訂閱當下 +3／+6／+10 天，Resend 支援最長 30 天前預約）。
 * 紀錄：每封結果寫入 subscriber_events：
 *       welcome_0_sent / welcome_1_scheduled / welcome_2_scheduled /
 *       welcome_3_scheduled（metadata 含 resend_id、scheduled_at），
 *       失敗寫 welcome_error（metadata 含 letter、status）。
 * 退訂連動：/api/unsubscribe 會以 resend_id 取消尚未寄出的預約信
 *       （cancelPendingWelcome），並寫 welcome_cancelled 事件。
 * 本模組任何失敗都不得讓訂閱流程失敗——呼叫端以 waitUntil 包裹、
 * 本模組內部亦全程 catch。
 */
import { WELCOME_LETTERS, WELCOME_DOWNLOAD_URL } from './welcome-letters.js';
import { SENDING_PAUSED, SENDING_PAUSED_REASON } from './send-gate.js';

export const WELCOME_FROM = 'BNotes 焙學·原豆誌 <newsletter@bnotescoffee.com>';

async function recordEvent(env, subscriberId, eventType, metadata) {
  try {
    await env.DB.prepare(
      'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
    ).bind(crypto.randomUUID(), subscriberId, eventType, JSON.stringify(metadata || {}), new Date().toISOString()).run();
  } catch (err) {
    console.error('[welcome] event record failed', eventType, err);
  }
}

async function resendSend(env, payload, idempotencyKey) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok && !!body.id, status: res.status, id: body.id || null, body };
}

export async function runWelcomeSequence(env, sub) {
  // sub: { id, email, unsubscribe_token }
  // 寄送暫停閘門（2026-12-25 定版）：整條序列（含 Resend 預約信）不建立，只留痕。
  // 既有已預約未寄出的信另以 Resend cancel 處理，不在此函式範圍。
  if (SENDING_PAUSED) {
    console.warn('[welcome] sending paused — sequence suppressed for', sub.id);
    if (env.DB) await recordEvent(env, sub.id, 'welcome_suppressed', { reason: SENDING_PAUSED_REASON });
    return;
  }
  if (!env.DB || !env.RESEND_API_KEY) {
    console.warn('[welcome] RESEND_API_KEY or DB missing — sequence skipped for', sub.id);
    if (env.DB) await recordEvent(env, sub.id, 'welcome_skipped', { reason: 'resend_key_not_configured' });
    return;
  }

  const unsubUrl = `https://bnotescoffee.com/api/unsubscribe?token=${sub.unsubscribe_token}`;
  const fill = (s) => s
    .split('{{UNSUBSCRIBE_URL}}').join(unsubUrl)
    .split('{{DOWNLOAD_URL}}').join(WELCOME_DOWNLOAD_URL);
  const base = Date.now();

  for (const letter of WELCOME_LETTERS) {
    const scheduledAt = letter.dayOffset === 0
      ? null
      : new Date(base + letter.dayOffset * 86400000).toISOString();
    const payload = {
      from: WELCOME_FROM,
      to: [sub.email],
      subject: letter.subject,
      html: fill(letter.html),
      text: fill(letter.text),
      headers: {
        'List-Unsubscribe': `<${unsubUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    };
    if (scheduledAt) payload.scheduled_at = scheduledAt;

    try {
      const r = await resendSend(env, payload, `${letter.key}/${sub.id}`);
      if (r.ok) {
        await recordEvent(env, sub.id, scheduledAt ? `${letter.key}_scheduled` : `${letter.key}_sent`, {
          resend_id: r.id,
          ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
        });
      } else {
        console.error('[welcome] Resend rejected', letter.key, r.status, JSON.stringify(r.body).slice(0, 300));
        await recordEvent(env, sub.id, 'welcome_error', { letter: letter.key, status: r.status });
      }
    } catch (err) {
      console.error('[welcome] send failed', letter.key, err);
      await recordEvent(env, sub.id, 'welcome_error', { letter: letter.key, error: String(err).slice(0, 200) });
    }
  }
}

/**
 * 退訂時取消尚未寄出的預約歡迎信（第 1–3 封）。best-effort，失敗不影響退訂。
 */
export async function cancelPendingWelcome(env, subscriberId) {
  if (!env.DB || !env.RESEND_API_KEY) return;
  try {
    const { results } = await env.DB.prepare(
      "SELECT metadata FROM subscriber_events WHERE subscriber_id = ? AND event_type IN ('welcome_1_scheduled','welcome_2_scheduled','welcome_3_scheduled')"
    ).bind(subscriberId).all();

    const cancelled = new Set();
    const { results: cancelRows } = await env.DB.prepare(
      "SELECT metadata FROM subscriber_events WHERE subscriber_id = ? AND event_type = 'welcome_cancelled'"
    ).bind(subscriberId).all();
    for (const row of cancelRows || []) {
      try { const m = JSON.parse(row.metadata || '{}'); if (m.resend_id) cancelled.add(m.resend_id); } catch {}
    }

    for (const row of results || []) {
      let meta;
      try { meta = JSON.parse(row.metadata || '{}'); } catch { continue; }
      const resendId = meta.resend_id;
      if (!resendId || cancelled.has(resendId)) continue;
      if (meta.scheduled_at && new Date(meta.scheduled_at).getTime() <= Date.now()) continue;
      try {
        const res = await fetch(`https://api.resend.com/emails/${resendId}/cancel`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${env.RESEND_API_KEY}` },
        });
        if (res.ok) {
          await recordEvent(env, subscriberId, 'welcome_cancelled', { resend_id: resendId });
        } else {
          console.warn('[welcome] cancel rejected', resendId, res.status);
        }
      } catch (err) {
        console.warn('[welcome] cancel failed', resendId, err);
      }
    }
  } catch (err) {
    console.error('[welcome] cancelPendingWelcome error', err);
  }
}
