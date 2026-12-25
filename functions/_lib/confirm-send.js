/**
 * BNotes 訂閱確認信（DOI 雙重確認）寄送（Resend）
 * 觸發：/api/subscribe 寫入 pending 後（waitUntil 背景執行，不阻塞回應）。
 * 內容：品牌口吻、單一 CTA 連結 /api/confirm?token=<confirm_token>，有效天數見 CONFIRM_TTL_DAYS（正常 7 天／寄送暫停期間 180 天）。
 * 紀錄：confirmation_sent（含 resend_id）／confirmation_error 寫入 subscriber_events。
 * 全域速率上限（保險絲，2026-12-15 定版架構 L3）：寄送前以 subscriber_events 實算——
 *   UTC 當日 confirmation_sent ≥ 30 或最近 1 小時 ≥ 10 → 不呼叫 Resend、改記
 *   confirmation_capped；pending 列與 token 保留（TTL 與 opportunistic 清理規則見 CONFIRM_TTL_DAYS 與 subscribe.js）。
 *   三條寄送路徑（新訂閱／pending 重寄／退訂恢復）全經本函式，一處設限即全數涵蓋。
 * 寄達率標頭（2026-12-15 補）：sub 帶 unsubscribe_token 時加 List-Unsubscribe＋
 *   List-Unsubscribe-Post（RFC 8058 one-click，與歡迎信一致）——收信端在確認前
 *   就能一鍵退出，減少被標垃圾信的機會；/api/unsubscribe 的 POST 端點承接。
 * 本模組任何失敗都不得讓訂閱流程失敗——呼叫端以 waitUntil 包裹、內部亦全程 catch。
 */
import { WELCOME_FROM } from './welcome-send.js';
import { SENDING_PAUSED, SENDING_PAUSED_REASON } from './send-gate.js';

export const CONFIRM_TTL_DAYS_NORMAL = 7;
export const CONFIRM_TTL_DAYS_PAUSED = 180;
// 寄送暫停期間（SENDING_PAUSED，2026-12-25 定版）：新 pending 收不到確認信、
// 無法完成 DOI，TTL 拉長至 180 天作為第二道防線（主防線為 subscribe.js 的
// cleanup 於暫停期間停用刪除）。Brevo 重啟將 SENDING_PAUSED 改為 false 後，
// 新建立的 pending 自動回到 7 天；暫停期間已建立者維持其 180 天到期日。
export const CONFIRM_TTL_DAYS = SENDING_PAUSED ? CONFIRM_TTL_DAYS_PAUSED : CONFIRM_TTL_DAYS_NORMAL;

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
    <p style="line-height:1.7;color:#8a7a68;font-size:.85rem;margin:0">按鈕無法點時，請複製這條連結到瀏覽器：<br>${url}<br>連結 ${CONFIRM_TTL_DAYS} 天內有效。如果這不是你本人的訂閱，忽略這封信即可，不會收到後續信件。</p>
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
    `連結 ${CONFIRM_TTL_DAYS} 天內有效。如果這不是你本人的訂閱，忽略這封信即可，不會收到後續信件。`,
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

const CONFIRM_CAP_DAILY = 30; // UTC 當日上限（Resend 免費額度 100/日的 30%）
const CONFIRM_CAP_HOURLY = 10; // 最近 1 小時上限

async function confirmationCapHit(env) {
  const now = new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const hourStart = new Date(now.getTime() - 3600 * 1000).toISOString();
  const row = await env.DB.prepare(
    "SELECT SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS day_count, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS hour_count FROM subscriber_events WHERE event_type = 'confirmation_sent'",
  ).bind(dayStart, hourStart).first();
  const dayCount = (row && row.day_count) || 0;
  const hourCount = (row && row.hour_count) || 0;
  return { hit: dayCount >= CONFIRM_CAP_DAILY || hourCount >= CONFIRM_CAP_HOURLY, dayCount, hourCount };
}

export async function sendConfirmationEmail(env, sub) {
  // sub: { id, email, confirm_token, unsubscribe_token? }
  // 寄送暫停閘門（2026-12-25 定版）：不呼叫 Resend，只留痕；pending 列與 token 保留，
  // 訂閱收集不受影響。Brevo 開通重啟時將 send-gate.js 的 SENDING_PAUSED 改為 false。
  if (SENDING_PAUSED) {
    console.warn('[confirm] sending paused — confirmation suppressed for', sub.id);
    if (env.DB) await recordEvent(env, sub.id, 'confirmation_suppressed', { reason: SENDING_PAUSED_REASON });
    return;
  }
  if (!env.DB || !env.RESEND_API_KEY) {
    console.warn('[confirm] RESEND_API_KEY or DB missing — confirmation skipped for', sub.id);
    if (env.DB) await recordEvent(env, sub.id, 'confirmation_error', { reason: 'resend_key_not_configured' });
    return;
  }
  // 全域速率上限（保險絲）：達上限即不寄、記 confirmation_capped，pending/token 保留。
  // 計數查詢失敗時放行（fail-open）並留 console 錯誤，避免計數層故障堵死真人確認。
  try {
    const cap = await confirmationCapHit(env);
    if (cap.hit) {
      console.warn('[confirm] global rate cap hit — skipped for', sub.id, 'day', cap.dayCount, 'hour', cap.hourCount);
      await recordEvent(env, sub.id, 'confirmation_capped', {
        day_count: cap.dayCount, hour_count: cap.hourCount,
        cap_daily: CONFIRM_CAP_DAILY, cap_hourly: CONFIRM_CAP_HOURLY,
      });
      return;
    }
  } catch (err) {
    console.error('[confirm] rate cap check failed — proceeding to send', err);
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
        ...(sub.unsubscribe_token ? {
          headers: {
            'List-Unsubscribe': `<https://bnotescoffee.com/api/unsubscribe?token=${sub.unsubscribe_token}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        } : {}),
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
