/**
 * BNotes 訂閱確認信（DOI 雙重確認）寄送（Resend）
 * 觸發：/api/subscribe 寫入 pending 後（waitUntil 背景執行，不阻塞回應）。
 * 內容：品牌口吻、單一 CTA 連結 /api/confirm?token=<confirm_token>，7 天有效。
 * 紀錄：confirmation_sent（含 resend_id）／confirmation_error 寫入 subscriber_events。
 * 本模組任何失敗都不得讓訂閱流程失敗——呼叫端以 waitUntil 包裹、內部亦全程 catch。
 */
import { WELCOME_FROM } from './welcome-send.js';

export const CONFIRM_TTL_DAYS = 7;

function confirmUrl(token) {
  return `https://bnotescoffee.com/api/confirm?token=${token}`;
}

function buildHtml(url) {
  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,'PingFang TC','Microsoft JhengHei',sans-serif;background:#faf6f1;margin:0;padding:2rem 1rem">
  <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e7ddd2;border-radius:12px;padding:2rem">
    <h1 style="font-size:1.3rem;margin:0 0 .75rem;color:#2b211b">就差一步，確認你的訂閱 ☕</h1>
    <p style="line-height:1.8;color:#5a4a3d;margin:0 0 1rem">謝謝你訂閱 BNotes 焙學·原豆誌。請點下方按鈕確認這是你的信箱，確認後我們會立刻把《手沖黃金參數速查表》寄給你，之後每週日再寄一封精選咖啡知識。</p>
    <p style="text-align:center;margin:1.5rem 0">
      <a href="${url}" style="display:inline-block;background:#6f4420;color:#fff;font-size:15px;font-weight:700;text-decoration:none;padding:12px 26px;border-radius:8px">✓ 確認訂閱</a>
    </p>
    <p style="line-height:1.7;color:#8a7a68;font-size:.85rem;margin:0">按鈕無法點時，請複製這條連結到瀏覽器：<br>${url}<br>連結 7 天內有效。如果這不是你本人的訂閱，忽略這封信即可，不會收到後續信件。</p>
  </div>
</body></html>`;
}

function buildText(url) {
  return [
    '就差一步，確認你的訂閱 ☕',
    '',
    '謝謝你訂閱 BNotes 焙學·原豆誌。請開啟下方連結確認這是你的信箱，確認後我們會立刻把《手沖黃金參數速查表》寄給你，之後每週日再寄一封精選咖啡知識。',
    '',
    url,
    '',
    '連結 7 天內有效。如果這不是你本人的訂閱，忽略這封信即可，不會收到後續信件。',
  ].join('\n');
}

async function recordEvent(env, subscriberId, eventType, metadata) {
  try {
    await env.DB.prepare(
      'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
    ).bind(crypto.randomUUID(), subscriberId, eventType, JSON.stringify(metadata || {}), new Date().toISOString()).run();
  } catch (err) {
    console.error('[confirm] event record failed', eventType, err);
  }
}

export async function sendConfirmationEmail(env, sub) {
  // sub: { id, email, confirm_token }
  if (!env.DB || !env.RESEND_API_KEY) {
    console.warn('[confirm] RESEND_API_KEY or DB missing — confirmation skipped for', sub.id);
    if (env.DB) await recordEvent(env, sub.id, 'confirmation_error', { reason: 'resend_key_not_configured' });
    return;
  }
  const url = confirmUrl(sub.confirm_token);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `confirm/${sub.id}/${sub.confirm_token}`,
      },
      body: JSON.stringify({
        from: WELCOME_FROM,
        to: [sub.email],
        subject: '請確認你的 BNotes 訂閱 — 點連結，速查表就來',
        html: buildHtml(url),
        text: buildText(url),
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.id) {
      await recordEvent(env, sub.id, 'confirmation_sent', { resend_id: body.id });
    } else {
      console.error('[confirm] Resend rejected', res.status, JSON.stringify(body).slice(0, 300));
      await recordEvent(env, sub.id, 'confirmation_error', { status: res.status });
    }
  } catch (err) {
    console.error('[confirm] send failed', err);
    await recordEvent(env, sub.id, 'confirmation_error', { error: String(err).slice(0, 200) });
  }
}
