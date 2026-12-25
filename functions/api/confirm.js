/**
 * GET /api/confirm?token=<confirm_token> — BNotes 電子報 DOI 確認
 * 後端：BNotes 專屬 Cloudflare D1（binding: DB，database "bnotes"）
 * 行為：token 有效且 pending 未過期（TTL 見 CONFIRM_TTL_DAYS）→ status 轉 'active'、清 confirm_token、
 *       記 confirmed 事件；若該筆先前為退訂恢復（有 resubscribe_pending 事件）
 *       另記 resubscribed 且不重寄歡迎序列；新訂閱則觸發歡迎序列（第 0 封含速查表下載）。
 *       token 無效／已用 → 404 說明頁；已過期 → 過期頁（該 pending 之後由 cleanup 清除）。
 * 冪等：confirm_token 轉 active 後即清空，重複點舊連結只會得到「連結無效」頁，不重複觸發。
 */
import { runWelcomeSequence } from '../_lib/welcome-send.js';
import { CONFIRM_TTL_DAYS } from '../_lib/confirm-send.js';
import { WELCOME_DOWNLOAD_URL } from '../_lib/welcome-letters.js';

function htmlPage(title, heading, text, status = 200, extra = '') {
  const html = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}｜BNotes 焙學·原豆誌</title>
<style>
  body{font-family:-apple-system,"PingFang TC","Microsoft JhengHei",sans-serif;background:#faf6f1;color:#2b211b;margin:0;padding:3rem 1.25rem}
  .box{max-width:520px;margin:0 auto;background:#fff;border:1px solid #e7ddd2;border-radius:12px;padding:2rem;text-align:center}
  h1{font-size:1.35rem;margin:0 0 .75rem}
  p{line-height:1.7;color:#5a4a3d}
  a{color:#8a5a2b}
  .dl{display:inline-block;background:#6f4420;color:#fff;font-weight:700;text-decoration:none;padding:12px 26px;border-radius:8px;margin-top:.5rem}
</style>
</head>
<body>
  <div class="box">
    <h1>${heading}</h1>
    <p>${text}</p>
    ${extra}
    <p><a href="https://bnotescoffee.com/">← 回 BNotes 繼續看咖啡文章</a></p>
  </div>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const token = (url.searchParams.get('token') || '').trim();

  if (!token || !env.DB) {
    return htmlPage('連結無效', '這個確認連結無法使用', '連結可能不完整或已被使用過。如果還沒訂閱成功，請回 BNotes 頁尾重新填寫訂閱，我們會再寄一封確認信給你。', 404);
  }

  try {
    const row = await env.DB
      .prepare('SELECT id, email, status, unsubscribe_token, confirm_expires_at FROM subscribers WHERE confirm_token = ?')
      .bind(token)
      .first();

    if (!row) {
      return htmlPage('連結無效', '找不到這筆待確認的訂閱', '這個連結可能已經被使用過（訂閱已完成），或已被更新的確認信取代。如果還沒收到速查表，請回 BNotes 頁尾重新訂閱，我們會再寄一封確認信。', 404);
    }

    if (row.status !== 'pending') {
      return htmlPage('連結無效', '這個確認連結無法使用', '這筆訂閱目前不是待確認狀態。如果想調整訂閱，請回覆任一封 BNotes 電子報，我們會協助處理。', 404);
    }

    if (row.confirm_expires_at && new Date(row.confirm_expires_at).getTime() < Date.now()) {
      return htmlPage('連結已過期', '這個確認連結已經過期', `確認連結的有效期限是 ${CONFIRM_TTL_DAYS} 天。請回 BNotes 頁尾重新填寫訂閱，我們會立刻再寄一封新的確認信給你。`, 410);
    }

    const now = new Date().toISOString();
    const stmts = [
      env.DB.prepare(
        "UPDATE subscribers SET status = 'active', confirm_token = NULL, confirm_expires_at = NULL, updated_at = ? WHERE id = ?"
      ).bind(now, row.id),
      env.DB.prepare(
        'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(crypto.randomUUID(), row.id, 'confirmed', JSON.stringify({ via: 'confirm_link' }), now),
    ];

    // 先前是否為「退訂後恢復」流程（有 resubscribe_pending 事件）
    const prior = await env.DB
      .prepare("SELECT id FROM subscriber_events WHERE subscriber_id = ? AND event_type = 'resubscribe_pending' LIMIT 1")
      .bind(row.id)
      .first();
    const isResubscribe = !!prior;
    if (isResubscribe) {
      stmts.push(
        env.DB.prepare(
          'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(crypto.randomUUID(), row.id, 'resubscribed', JSON.stringify({ via: 'confirm_link' }), now)
      );
    }
    await env.DB.batch(stmts);

    if (!isResubscribe) {
      // 新訂閱才觸發歡迎序列（第 0 封即時寄出，含速查表下載連結）。背景執行。
      const seq = runWelcomeSequence(env, { id: row.id, email: row.email, unsubscribe_token: row.unsubscribe_token })
        .catch((err) => console.error('[confirm] welcome sequence failed', err));
      if (typeof waitUntil === 'function') waitUntil(seq);
    }

    const dl = `<p><a class="dl" href="${WELCOME_DOWNLOAD_URL}">📥 下載《手沖黃金參數速查表》（PDF）</a></p>`;
    return htmlPage(
      '訂閱完成',
      '訂閱完成，歡迎加入 ☕',
      '你的信箱已確認。BNotes 電子報目前暫停寄送，《手沖黃金參數速查表》可直接在下方下載；恢復寄送後，每週日會有一封精選咖啡知識。先沖一杯再說。',
      200,
      dl
    );
  } catch (err) {
    console.error('[confirm] D1 error', err);
    return htmlPage('伺服器錯誤', '暫時無法完成確認', '系統忙碌中，請稍後再點一次確認連結；若持續失敗，請回覆確認信告訴我們。', 500);
  }
}
