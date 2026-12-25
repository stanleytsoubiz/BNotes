/**
 * BNotes 寄送總開關（單一閘門）
 * 定版：Stanley 2026-12-25 拍板——雙站電子報「暫停寄送、保留訂閱收集，
 * Brevo 開通後重啟」。Brevo 開通時點＝睿見國際生活事業有限公司登記完成後，
 * 以公司名義＋公司登記地址開通並付款；開通前不做子網域隔離工程。
 * SENDING_PAUSED = true 時，所有對外寄送路徑（DOI 確認信／歡迎序列／
 * test-send）一律不呼叫 Resend，只寫 *_suppressed 事件留痕；
 * 訂閱收集（表單／Turnstile／honeypot／DOI pending 入庫）照常運作。
 * 重啟方式：改為 false 並重新部署（可逆，不刪名單、不動收集鏈）。
 */
export const SENDING_PAUSED = true;
export const SENDING_PAUSED_REASON = 'newsletter_paused_until_brevo_2026-12-25';
