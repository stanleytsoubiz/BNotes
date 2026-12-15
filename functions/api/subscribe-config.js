/**
 * GET /api/subscribe-config — 前端訂閱表單公開設定
 * 回傳 Turnstile sitekey（公開值）。
 * 主控台（2026-12-15）寫入的環境變數名稱為 NEXT_PUBLIC_TURNSTILE_SITE_KEY，
 * 程式以此為準；舊名 TURNSTILE_SITE_KEY 保留為 fallback。
 * 兩者皆未設定 → 回 null，前端不渲染 widget（DOI 過渡模式）。
 * 伺服端強制驗證由 subscribe.js 依 env.TURNSTILE_SECRET_KEY 決定（名稱已對齊主控台）。
 */
export async function onRequestGet({ env }) {
  return new Response(
    JSON.stringify({ turnstile_sitekey: env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || env.TURNSTILE_SITE_KEY || null }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    }
  );
}
