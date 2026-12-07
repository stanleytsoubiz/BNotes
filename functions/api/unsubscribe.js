/**
 * GET /api/unsubscribe?token=<unsubscribe_token> — BNotes 電子報退訂
 * 後端：BNotes 專屬 Cloudflare D1（binding: DB，database "bnotes"）
 * 行為：token 有效 → subscribers.status 改為 'unsubscribed'、寫入 unsubscribed 事件、
 *       回一頁繁體中文確認頁（冪等：已退訂再點也回確認頁）。
 *       token 無效 → 404 說明頁。
 * 退訂連動：同步取消尚未寄出的預約歡迎信（_lib/welcome-send.js），best-effort。
 */
import { cancelPendingWelcome } from '../_lib/welcome-send.js';

function htmlPage(title, heading, text, status = 200) {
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
</style>
</head>
<body>
  <div class="box">
    <h1>${heading}</h1>
    <p>${text}</p>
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
    return htmlPage('連結無效', '這個退訂連結無法使用', '連結可能不完整。如果想退訂，請回覆任一封 BNotes 電子報，我們會協助處理。', 404);
  }

  try {
    const row = await env.DB
      .prepare('SELECT id, status FROM subscribers WHERE unsubscribe_token = ?')
      .bind(token)
      .first();

    if (!row) {
      return htmlPage('連結無效', '找不到這筆訂閱', '這個退訂連結可能已經失效。如果想退訂，請回覆任一封 BNotes 電子報，我們會協助處理。', 404);
    }

    if (row.status !== 'unsubscribed') {
      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare('UPDATE subscribers SET status = ?, updated_at = ? WHERE id = ?')
          .bind('unsubscribed', now, row.id),
        env.DB.prepare(
          'INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(crypto.randomUUID(), row.id, 'unsubscribed', JSON.stringify({ via: 'link' }), now),
      ]);
      const cancel = cancelPendingWelcome(env, row.id).catch((err) =>
        console.error('[unsubscribe] welcome cancel failed', err)
      );
      if (typeof waitUntil === 'function') waitUntil(cancel);
    }

    return htmlPage('已退訂', '你已退訂 BNotes 電子報', '我們不會再寄信給你。站上的文章一樣永久免費，隨時歡迎回來看。');
  } catch (err) {
    console.error('[unsubscribe] D1 error', err);
    return htmlPage('系統忙碌', '退訂暫時沒有完成', '請稍後再點一次連結，或回覆任一封 BNotes 電子報，我們會協助處理。', 500);
  }
}
