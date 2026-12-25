/**
 * POST|GET /api/newsletter/test-send?id=<subscriber_id> — BNotes 電子報測試寄送
 * 後端：BNotes 專屬 Cloudflare D1（binding: DB）＋ Resend（env.RESEND_API_KEY，Pages secret）
 * 嚴格限用（比照知橄 test-send 模式，兩站名單與金鑰完全分開）：
 *   - 收件人只能是 subscribers 中 source='test' 且 status='active' 的列
 *   - 以訂閱列 id 作 capability 參數（比照退訂 token 模式）
 *   - 已寄過（subscriber_events 有 test_sent）→ 回 409，不重寄
 *   - 內容＝電子報 Vol.1 凍結版（functions/_lib/issue-vol1.js），退訂連結逐人替換為真實連結
 * 正式寄送（真實名單）不在本端點授權範圍：寄送逐次經 Stanley 核准。
 */
import { ISSUE_VOL1_HTML } from '../../_lib/issue-vol1.js';
import { SENDING_PAUSED } from '../../_lib/send-gate.js';

const FROM = 'BNotes 焙學·原豆誌 <newsletter@bnotescoffee.com>';
const SUBJECT = 'BNotes 週日電子報 Vol. 1';
const ISSUE = 'vol1';

function jsonResp(data, status) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function handle({ request, env }) {
  // 寄送暫停閘門（2026-12-25 定版）：test-send 全面停用，Brevo 開通重啟前一律 503。
  if (SENDING_PAUSED) return jsonResp({ ok: false, error: 'sending_paused' }, 503);
  const url = new URL(request.url);
  const id = (url.searchParams.get('id') || '').trim();
  if (!id) return jsonResp({ ok: false, error: 'missing_id' }, 400);
  if (!env.DB) return jsonResp({ ok: false, error: 'db_not_configured' }, 500);
  if (!env.RESEND_API_KEY) return jsonResp({ ok: false, error: 'resend_key_not_configured' }, 500);

  const row = await env.DB
    .prepare('SELECT id, email, status, source, unsubscribe_token FROM subscribers WHERE id = ?')
    .bind(id)
    .first();
  if (!row) return jsonResp({ ok: false, error: 'subscriber_not_found' }, 404);
  if (row.source !== 'test') return jsonResp({ ok: false, error: 'test_recipients_only' }, 403);
  if (row.status !== 'active') return jsonResp({ ok: false, error: 'subscriber_not_active' }, 409);

  const sent = await env.DB
    .prepare("SELECT id FROM subscriber_events WHERE subscriber_id = ? AND event_type = 'test_sent' LIMIT 1")
    .bind(id)
    .first();
  if (sent) return jsonResp({ ok: false, error: 'already_sent' }, 409);

  const unsubUrl = `https://bnotescoffee.com/api/unsubscribe?token=${row.unsubscribe_token}`;
  const html = ISSUE_VOL1_HTML.split('{{UNSUBSCRIBE_URL}}').join(unsubUrl);

  let res, resBody;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM,
        to: [row.email],
        subject: SUBJECT,
        html,
        headers: {
          'List-Unsubscribe': `<${unsubUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      }),
    });
    resBody = await res.json().catch(() => ({}));
  } catch (err) {
    console.error('[test-send] Resend fetch error', err);
    return jsonResp({ ok: false, error: 'resend_unreachable' }, 502);
  }

  if (!res.ok || !resBody.id) {
    console.error('[test-send] Resend error', res.status, JSON.stringify(resBody).slice(0, 300));
    return jsonResp({ ok: false, error: 'resend_rejected', resend_status: res.status, resend_body: resBody }, 502);
  }

  const now = new Date().toISOString();
  await env.DB
    .prepare('INSERT INTO subscriber_events (id, subscriber_id, event_type, metadata, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), row.id, 'test_sent', JSON.stringify({ resend_id: resBody.id, issue: ISSUE, to: row.email }), now)
    .run();

  return jsonResp({ ok: true, resend_id: resBody.id, to: row.email, issue: ISSUE }, 200);
}

export async function onRequestPost(context) { return handle(context); }
export async function onRequestGet(context) { return handle(context); }
