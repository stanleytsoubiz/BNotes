/**
 * GET /api/subscribe-config — 前端訂閱表單公開設定
 * 回傳 Turnstile sitekey（公開值，來自 env.TURNSTILE_SITE_KEY）。
 * sitekey 未設定 → 回 null，前端不渲染 widget、照常送出（DOI 過渡模式）；
 * 後台補上 TURNSTILE_SITE_KEY + TURNSTILE_SECRET_KEY 後自動啟用，不必改版部署。
 */
export async function onRequestGet({ env }) {
  return new Response(
    JSON.stringify({ turnstile_sitekey: env.TURNSTILE_SITE_KEY || null }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    }
  );
}
