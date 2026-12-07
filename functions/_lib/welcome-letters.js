/**
 * BNotes 歡迎信序列（4 封）— 內容正本：
 *   ~/workspace/goals/bnotes/files/lead-magnet/歡迎信序列草稿-2026-12-07.md
 * Stanley 2026-12-07 核准照案推進。正文逐字依草稿，不得改寫；
 * 僅將草稿中的「（附件／下載連結）」佔位落實為 {{DOWNLOAD_URL}} 連結、
 * 文章標題與網址落實為連結，並加上與 Vol.1 相同的品牌信頭／退訂信尾。
 * 佔位：{{UNSUBSCRIBE_URL}}、{{DOWNLOAD_URL}}，寄送時逐人／逐次替換。
 */

function shellHtml(letterNo, bodyInner) {
  return `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BNotes 歡迎信（第 ${letterNo} 封）</title></head>
<body style="margin:0;background:#faf6f1;font-family:-apple-system,'PingFang TC','Microsoft JhengHei',sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border:1px solid #e7ddd2;border-radius:12px;overflow:hidden">
<tr><td style="background:#2b211b;padding:28px 32px">
  <div style="color:#f5efe8;font-size:24px;font-weight:800">BNotes 焙學·原豆誌</div>
  <div style="color:#cbb79f;font-size:14px;margin-top:4px">歡迎信（第 ${letterNo} 封，共 4 封）｜把咖啡學紮實，每個數字都有出處</div>
</td></tr>
<tr><td style="padding:26px 32px 10px;color:#2b211b;font-size:15px;line-height:1.85">
${bodyInner}
</td></tr>
<tr><td style="background:#f5efe8;padding:16px 32px;color:#8a7a68;font-size:12px;line-height:1.7;text-align:center">
  你收到這封信，是因為你在 bnotescoffee.com 訂閱了 BNotes 電子報。<br>
  不想再收到？<a href="{{UNSUBSCRIBE_URL}}" style="color:#8a5a2b">點這裡退訂</a>，我們不會再寄信給你。
</td></tr>
</table></td></tr></table>
</body></html>`;
}

function shellText(letterNo, bodyText) {
  return `BNotes 焙學·原豆誌
歡迎信（第 ${letterNo} 封，共 4 封）｜把咖啡學紮實，每個數字都有出處

${bodyText}

————————————————
你收到這封信，是因為你在 bnotescoffee.com 訂閱了 BNotes 電子報。
不想再收到？點這裡退訂：{{UNSUBSCRIBE_URL}}`;
}

const P = (s) => `<p style="margin:0 0 16px">${s}</p>`;
const ART = (url, title, desc) =>
  `<div style="margin:0 0 16px"><a href="${url}" style="color:#6f4420;font-size:16px;font-weight:700;text-decoration:none;line-height:1.5">${title}</a><p style="margin:4px 0 0;color:#5a4a3d;font-size:14px;line-height:1.6">${desc}</p></div>`;

// ── 第 0 封 ─────────────────────────────────────────────────────────────────
const L0_HTML = shellHtml(1, [
  P('嗨，歡迎你來到 BNotes。'),
  P('你訂閱時說想要的《手沖黃金參數速查表》在這封信裡（<a href="{{DOWNLOAD_URL}}" style="color:#6f4420;font-weight:700">下載連結</a>）。兩頁而已：粉水比、水溫、研磨、悶蒸和注水節奏，還有一張「喝到不對勁時先這樣修」的對照表。下次站在水壺前面，直接看表就好，不用再翻手機搜半天。'),
  `<p style="margin:0 0 20px;text-align:center"><a href="{{DOWNLOAD_URL}}" style="display:inline-block;background:#6f4420;color:#fff;font-size:15px;font-weight:700;text-decoration:none;padding:12px 26px;border-radius:8px">📥 下載《手沖黃金參數速查表》（PDF）</a></p>`,
  P('如果這是你第一次認真手沖，站上有三篇最值得先讀，順序我幫你排好了：'),
  ART('https://bnotescoffee.com/articles/pour-over-guide', '〈手沖咖啡完全指南：從選豆到沖煮的 10 個關鍵步驟〉', '先把整杯咖啡的地圖看一遍。'),
  ART('https://bnotescoffee.com/articles/coffee-brew-ratio-guide', '〈咖啡粉水比怎麼抓？從 1:15 到 1:17 的風味差異與調整表〉', '比例是濃淡的起點，先固定它，其他變數才好判斷。'),
  ART('https://bnotescoffee.com/articles/pour-over-water-temperature-guide', '〈手沖水溫完整指南：為什麼 93°C 不是萬能答案〉', '很多人沖不好，問題不在手法，是溫度套錯了豆子。'),
  P('不用一次讀完。先照速查表的「黃金起手式」沖一杯，喝到哪裡卡住，再回去讀那一篇，印象最深。'),
  P('接下來幾天，我會再寄三封短的給你：手沖最常見的三個錯誤、磨豆機刻度為什麼不能照抄、還有我們接下來的專欄在做什麼。都不長，配咖啡剛好。'),
  P('— BNotes 編輯部'),
].join('\n'));

const L0_TEXT = shellText(1, `嗨，歡迎你來到 BNotes。

你訂閱時說想要的《手沖黃金參數速查表》在這封信裡（下載連結：{{DOWNLOAD_URL}}）。兩頁而已：粉水比、水溫、研磨、悶蒸和注水節奏，還有一張「喝到不對勁時先這樣修」的對照表。下次站在水壺前面，直接看表就好，不用再翻手機搜半天。

如果這是你第一次認真手沖，站上有三篇最值得先讀，順序我幫你排好了：

1. 〈手沖咖啡完全指南：從選豆到沖煮的 10 個關鍵步驟〉 — 先把整杯咖啡的地圖看一遍。
   https://bnotescoffee.com/articles/pour-over-guide
2. 〈咖啡粉水比怎麼抓？從 1:15 到 1:17 的風味差異與調整表〉 — 比例是濃淡的起點，先固定它，其他變數才好判斷。
   https://bnotescoffee.com/articles/coffee-brew-ratio-guide
3. 〈手沖水溫完整指南：為什麼 93°C 不是萬能答案〉 — 很多人沖不好，問題不在手法，是溫度套錯了豆子。
   https://bnotescoffee.com/articles/pour-over-water-temperature-guide

不用一次讀完。先照速查表的「黃金起手式」沖一杯，喝到哪裡卡住，再回去讀那一篇，印象最深。

接下來幾天，我會再寄三封短的給你：手沖最常見的三個錯誤、磨豆機刻度為什麼不能照抄、還有我們接下來的專欄在做什麼。都不長，配咖啡剛好。

— BNotes 編輯部`);

// ── 第 1 封 ─────────────────────────────────────────────────────────────────
const L1_HTML = shellHtml(2, [
  P('嗨，是我，BNotes 編輯部。'),
  P('同一支豆、同一套器具，昨天好喝今天卻酸薄——這種經驗你應該有過。先別懷疑豆子，九成是下面三件事之一：'),
  P('<strong>一、一次改太多東西。</strong><br>這杯太酸，下一杯你同時磨細、升溫、還改了粉水比。結果變好喝了，但你不知道是誰的功勞；變難喝了，也不知道要退哪一步。手沖進步最快的方法其實很笨：一杯只改一個變數，記下來，再沖下一杯。'),
  P('<strong>二、一個溫度沖所有豆。</strong><br>「手沖用 93°C」這句話只對一半。93°C 本來就是為中焙設計的起點：淺焙豆結構緊，通常需要 92–96°C 才打得開；深焙豆正好相反，85–89°C 反而甜。先看豆袋上的烘焙度，再決定溫度，這一步做對，很多「豆子不好」的誤會就消失了。'),
  P('<strong>三、悶蒸還沒濕透，就開始注水。</strong><br>悶蒸不是儀式，是讓整片粉層均勻吸水排氣。粉量 2 倍的水、30–45 秒，粉層隆起、看不到乾粉，再開始正式注水。如果悶蒸後還有乾粉，後面注水繞得再漂亮，萃取還是不均勻——酸和苦會同時出現，就是這麼來的。'),
  P('想再往下鑽，這兩篇是配套的：'),
  ART('https://bnotescoffee.com/articles/coffee-grind-size-adjustment-guide', '〈研磨度怎麼調？從太酸、太苦到甜感出來的手沖判斷表〉', ''),
  ART('https://bnotescoffee.com/articles/pour-over-pouring-control-guide', '〈手沖注水怎麼練？水流、粉床與流速的三步穩定法〉', ''),
  P('下一封，我們聊磨豆機：為什麼別人的刻度，你抄不來。'),
  P('— BNotes 編輯部'),
].join('\n'));

const L1_TEXT = shellText(2, `嗨，是我，BNotes 編輯部。

同一支豆、同一套器具，昨天好喝今天卻酸薄——這種經驗你應該有過。先別懷疑豆子，九成是下面三件事之一：

一、一次改太多東西。
這杯太酸，下一杯你同時磨細、升溫、還改了粉水比。結果變好喝了，但你不知道是誰的功勞；變難喝了，也不知道要退哪一步。手沖進步最快的方法其實很笨：一杯只改一個變數，記下來，再沖下一杯。

二、一個溫度沖所有豆。
「手沖用 93°C」這句話只對一半。93°C 本來就是為中焙設計的起點：淺焙豆結構緊，通常需要 92–96°C 才打得開；深焙豆正好相反，85–89°C 反而甜。先看豆袋上的烘焙度，再決定溫度，這一步做對，很多「豆子不好」的誤會就消失了。

三、悶蒸還沒濕透，就開始注水。
悶蒸不是儀式，是讓整片粉層均勻吸水排氣。粉量 2 倍的水、30–45 秒，粉層隆起、看不到乾粉，再開始正式注水。如果悶蒸後還有乾粉，後面注水繞得再漂亮，萃取還是不均勻——酸和苦會同時出現，就是這麼來的。

想再往下鑽，這兩篇是配套的：

- 〈研磨度怎麼調？從太酸、太苦到甜感出來的手沖判斷表〉
  https://bnotescoffee.com/articles/coffee-grind-size-adjustment-guide
- 〈手沖注水怎麼練？水流、粉床與流速的三步穩定法〉
  https://bnotescoffee.com/articles/pour-over-pouring-control-guide

下一封，我們聊磨豆機：為什麼別人的刻度，你抄不來。

— BNotes 編輯部`);

// ── 第 2 封 ─────────────────────────────────────────────────────────────────
const L2_HTML = shellHtml(3, [
  P('嗨，今天聊器材，但先說一個可能讓你省下很多冤枉錢的觀念：'),
  P('<strong>磨豆機刻度不是世界通用語言。</strong><br>不同品牌、不同型號的「第 12 格」完全不是同一件事；就算同一台機器，換了烘焙度、密度不同的豆子，流速和味道也會變。所以網路上那種「這支豆用 X 牌磨豆機第 N 格」的配方，參考就好，不能照抄。'),
  P('比較可靠的做法是回到粒徑和味道：'),
  '<ul style="margin:0 0 16px;padding-left:22px"><li style="margin-bottom:8px">手沖的研磨落在中粗，粒徑約 700–900 μm；沒有量測工具，就用觸感——接近砂糖到中細砂糖之間。</li><li>喝到酸尖、薄、尾韻短，先略磨細一小格；喝到苦、澀、乾、流速很慢，先略磨粗一小格。一次一小格，其他都不動。</li></ul>',
  P('濾杯也是同樣的邏輯，沒有誰比較高級，只有個性不同：'),
  '<ul style="margin:0 0 16px;padding-left:22px"><li style="margin-bottom:8px"><strong>V60</strong>：圓錐單孔，流速變化大，清亮、花果香明顯，但會放大注水的失誤。</li><li><strong>Kalita Wave</strong>：平底三孔，流速受限，甜感穩、容錯率高，剛開始練的人通常先在它身上建立信心。</li></ul>',
  P('想把器材判讀弄清楚，讀這兩篇就夠：'),
  ART('https://bnotescoffee.com/articles/coffee-grind-size-adjustment-guide', '〈研磨度怎麼調？從太酸、太苦到甜感出來的手沖判斷表〉', ''),
  ART('https://bnotescoffee.com/articles/v60-vs-kalita-filter-geometry', '〈V60 vs Kalita Wave：濾杯幾何如何改變手沖風味〉', ''),
  P('如果你正在考慮換磨豆機，我們把今年的機型完整評測整理在<a href="https://bnotescoffee.com/articles/grinder-guide-2026" style="color:#6f4420;font-weight:700;text-decoration:none">〈2026 年度咖啡磨豆機推薦：從入門到專業的完整評測〉</a>，要買之前先看完再決定。'),
  P('下一封是這個序列的最後一封，我會告訴你 BNotes 接下來固定會做哪些專欄——還有一個小小的邀請。'),
  P('— BNotes 編輯部'),
].join('\n'));

const L2_TEXT = shellText(3, `嗨，今天聊器材，但先說一個可能讓你省下很多冤枉錢的觀念：

磨豆機刻度不是世界通用語言。
不同品牌、不同型號的「第 12 格」完全不是同一件事；就算同一台機器，換了烘焙度、密度不同的豆子，流速和味道也會變。所以網路上那種「這支豆用 X 牌磨豆機第 N 格」的配方，參考就好，不能照抄。

比較可靠的做法是回到粒徑和味道：
- 手沖的研磨落在中粗，粒徑約 700–900 μm；沒有量測工具，就用觸感——接近砂糖到中細砂糖之間。
- 喝到酸尖、薄、尾韻短，先略磨細一小格；喝到苦、澀、乾、流速很慢，先略磨粗一小格。一次一小格，其他都不動。

濾杯也是同樣的邏輯，沒有誰比較高級，只有個性不同：
- V60：圓錐單孔，流速變化大，清亮、花果香明顯，但會放大注水的失誤。
- Kalita Wave：平底三孔，流速受限，甜感穩、容錯率高，剛開始練的人通常先在它身上建立信心。

想把器材判讀弄清楚，讀這兩篇就夠：
- 〈研磨度怎麼調？從太酸、太苦到甜感出來的手沖判斷表〉
  https://bnotescoffee.com/articles/coffee-grind-size-adjustment-guide
- 〈V60 vs Kalita Wave：濾杯幾何如何改變手沖風味〉
  https://bnotescoffee.com/articles/v60-vs-kalita-filter-geometry

如果你正在考慮換磨豆機，我們把今年的機型完整評測整理在〈2026 年度咖啡磨豆機推薦：從入門到專業的完整評測〉，要買之前先看完再決定。
https://bnotescoffee.com/articles/grinder-guide-2026

下一封是這個序列的最後一封，我會告訴你 BNotes 接下來固定會做哪些專欄——還有一個小小的邀請。

— BNotes 編輯部`);

// ── 第 3 封 ─────────────────────────────────────────────────────────────────
const L3_HTML = shellHtml(4, [
  P('嗨，這是歡迎序列的最後一封，之後我們就回到正常的寫信節奏。'),
  P('先預告兩個 BNotes 會一直做下去的系列：'),
  P('<strong>《世界咖啡週報》</strong> — 每週把精品咖啡世界的新知整理成一篇：新的研究、賽事結果、產區動態。咖啡世界變化很快，我們負責幫你讀完、查證，再用白話講給你聽。<br><a href="https://bnotescoffee.com/articles/world-coffee-weekly-vol1" style="color:#6f4420">https://bnotescoffee.com/articles/world-coffee-weekly-vol1</a>'),
  P('<strong>手沖變數實驗系列</strong> — 我們把水溫、研磨、注水這些變數，一個一個拆開實測，再把結果寫成你能在家重現的判斷法。第一篇完整紀錄在這裡：<br><a href="https://bnotescoffee.com/articles/pour-over-variable-complete-experiment" style="color:#6f4420;font-weight:700;text-decoration:none">〈手沖變數實驗完整紀錄：我們測試了 20 種配方後，告訴你什麼真正影響你的那杯咖啡〉</a>'),
  P('最後是一個小邀請：<strong>回覆這封信，跟我說你現在的沖法。</strong><br>哪一支豆、什麼比例、水溫幾度、最近卡在哪裡——酸？苦？還是每次都不一樣？你們回的信，是我們決定下一篇實驗要測什麼的最直接線索。寫得短也沒關係，一行也可以。'),
  P('謝謝你把 BNotes 放進你的咖啡日常。站上的文章永久免費、不用註冊就能讀；有新文章時，我們會寄信告訴你。'),
  P('下一杯，沖給自己喝的那杯，先求穩定，再求驚艷。'),
  P('— BNotes 編輯部'),
].join('\n'));

const L3_TEXT = shellText(4, `嗨，這是歡迎序列的最後一封，之後我們就回到正常的寫信節奏。

先預告兩個 BNotes 會一直做下去的系列：

《世界咖啡週報》 — 每週把精品咖啡世界的新知整理成一篇：新的研究、賽事結果、產區動態。咖啡世界變化很快，我們負責幫你讀完、查證，再用白話講給你聽。
https://bnotescoffee.com/articles/world-coffee-weekly-vol1

手沖變數實驗系列 — 我們把水溫、研磨、注水這些變數，一個一個拆開實測，再把結果寫成你能在家重現的判斷法。第一篇完整紀錄在這裡：
〈手沖變數實驗完整紀錄：我們測試了 20 種配方後，告訴你什麼真正影響你的那杯咖啡〉
https://bnotescoffee.com/articles/pour-over-variable-complete-experiment

最後是一個小邀請：回覆這封信，跟我說你現在的沖法。
哪一支豆、什麼比例、水溫幾度、最近卡在哪裡——酸？苦？還是每次都不一樣？你們回的信，是我們決定下一篇實驗要測什麼的最直接線索。寫得短也沒關係，一行也可以。

謝謝你把 BNotes 放進你的咖啡日常。站上的文章永久免費、不用註冊就能讀；有新文章時，我們會寄信告訴你。

下一杯，沖給自己喝的那杯，先求穩定，再求驚艷。

— BNotes 編輯部`);

export const WELCOME_LETTERS = [
  { key: 'welcome_0', dayOffset: 0, subject: '你的《手沖黃金參數速查表》來了 — 先沖一杯再說', html: L0_HTML, text: L0_TEXT },
  { key: 'welcome_1', dayOffset: 3, subject: '手沖忽好忽壞？多半是這三件事', html: L1_HTML, text: L1_TEXT },
  { key: 'welcome_2', dayOffset: 6, subject: '磨豆機刻度，為什麼不能照抄別人的？', html: L2_HTML, text: L2_TEXT },
  { key: 'welcome_3', dayOffset: 10, subject: '接下來，每週陪你把咖啡沖得更好一點', html: L3_HTML, text: L3_TEXT },
];

export const WELCOME_DOWNLOAD_URL = 'https://bnotescoffee.com/downloads/pour-over-cheat-sheet.pdf';
