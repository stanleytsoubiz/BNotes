#!/usr/bin/env node
/**
 * BNotes Article Validator v1.0
 * 發布前必跑。8 項檢查，BLOCK 項不通過則阻擋 publish.js。
 * Usage: node validate-article.js <slug>
 *        node validate-article.js brazil-natural-process-guide
 */

const fs   = require('fs');
const path = require('path');

const VALID_CATS = ['beans', 'brew-methods', 'sensory', 'culture', 'gear', 'brewing-science', 'origin', 'roasting'];
const ARTICLES_DIR = path.join(__dirname, '../08_文章_Articles_HTML');
const DIST_DIR = path.join(__dirname, '../dist');

const slug = process.argv[2];
if (!slug) {
  console.error('❌ 請提供 slug：node validate-article.js <slug>');
  process.exit(1);
}

const filePath = path.join(ARTICLES_DIR, `${slug}.html`);
if (!fs.existsSync(filePath)) {
  console.error(`❌ 找不到檔案：${filePath}`);
  process.exit(1);
}

const html = fs.readFileSync(filePath, 'utf8');
const now = new Date();

let blocks = 0;
let warns  = 0;

function check(label, level, condition, detail = '') {
  const icon  = condition ? '✅' : (level === 'BLOCK' ? '🔴' : '🟡');
  const badge = condition ? '' : ` [${level}]`;
  console.log(`${icon}${badge} ${label}${detail && !condition ? ' — ' + detail : ''}`);
  if (!condition) {
    if (level === 'BLOCK') blocks++;
    else warns++;
  }
}

function stripTags(fragment) {
  return String(fragment || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function extractGuideCard(source) {
  const m = source.match(/<div[^>]+class=["'][^"']*(?:module-conclusion|module-guide|guide-card)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
  return m ? m[0] : '';
}

function firstMatch(source, patterns) {
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match && match[1]) return match[1].trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

function localImagePath(imageUrl) {
  if (!imageUrl) return '';
  let normalized = imageUrl.trim();
  if (normalized.startsWith('https://bnotescoffee.com/')) {
    normalized = normalized.replace('https://bnotescoffee.com', '');
  }
  if (!normalized.startsWith('/')) return '';
  return path.join(DIST_DIR, normalized.replace(/^\/+/, ''));
}

function imageDimensions(file) {
  if (!file || !fs.existsSync(file)) return null;
  const buffer = fs.readFileSync(file);
  if (buffer.length < 32) return null;

  // PNG: bytes 16-23 store width/height.
  if (buffer.toString('ascii', 1, 4) === 'PNG') {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), type: 'png' };
  }

  // JPEG: walk segments until a Start Of Frame marker with dimensions.
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset < buffer.length) {
      if (buffer[offset] !== 0xff) return null;
      const marker = buffer[offset + 1];
      const length = buffer.readUInt16BE(offset + 2);
      if (length < 2) return null;
      if (
        marker === 0xc0 || marker === 0xc1 || marker === 0xc2 ||
        marker === 0xc3 || marker === 0xc5 || marker === 0xc6 ||
        marker === 0xc7 || marker === 0xc9 || marker === 0xca ||
        marker === 0xcb || marker === 0xcd || marker === 0xce ||
        marker === 0xcf
      ) {
        return {
          width: buffer.readUInt16BE(offset + 7),
          height: buffer.readUInt16BE(offset + 5),
          type: 'jpg'
        };
      }
      offset += 2 + length;
    }
  }

  // WebP: RIFF container; walk chunks for the VP8X / VP8L / VP8 dimension fields.
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    let offset = 12;
    while (offset + 8 <= buffer.length) {
      const chunkId = buffer.toString('ascii', offset, offset + 4);
      const chunkSize = buffer.readUInt32LE(offset + 4);
      const dataStart = offset + 8;

      // VP8X (extended): canvas width/height stored as 24-bit LE (value - 1).
      if (chunkId === 'VP8X') {
        if (dataStart + 10 > buffer.length) return null;
        return {
          width: buffer.readUIntLE(dataStart + 4, 3) + 1,
          height: buffer.readUIntLE(dataStart + 7, 3) + 1,
          type: 'webp'
        };
      }

      // VP8L (lossless): 0x2f signature, then width/height as 14-bit (value - 1).
      if (chunkId === 'VP8L') {
        if (dataStart + 5 > buffer.length) return null;
        if (buffer[dataStart] !== 0x2f) return null;
        const bits = buffer.readUInt32LE(dataStart + 1);
        return {
          width: (bits & 0x3fff) + 1,
          height: ((bits >> 14) & 0x3fff) + 1,
          type: 'webp'
        };
      }

      // VP8 (lossy): 3-byte frame tag, 0x9d012a start code, then 14-bit width/height.
      if (chunkId === 'VP8 ') {
        if (dataStart + 10 > buffer.length) return null;
        if (
          buffer[dataStart + 3] !== 0x9d ||
          buffer[dataStart + 4] !== 0x01 ||
          buffer[dataStart + 5] !== 0x2a
        ) return null;
        return {
          width: buffer.readUInt16LE(dataStart + 6) & 0x3fff,
          height: buffer.readUInt16LE(dataStart + 8) & 0x3fff,
          type: 'webp'
        };
      }

      offset += 8 + chunkSize + (chunkSize & 1);
    }
  }

  return null;
}

console.log(`\n🔍 BNotes Article Validator — ${slug}\n${'─'.repeat(50)}`);

// ── 列表頁豁免（2027-01-01 裁決）──────────────────────
// articles/index 為列表頁（非文章），不適用下列文章專屬 BLOCK 檢查：
// bnotes-v3 外殼標記／分類／文章主標／Hero（存在・尺寸）／審核留痕
// （b1_reviewed_at・gm_approved_at・審核時序）／導讀卡，共 9 項。
// 逐項判定紀錄：hidden_files/dual-site-calibration-2027-01-01/report.md。
// 外殼類檢查（Nav Logo／placeholder／標籤區塊／未來日期）與全部 WARN 仍照常執行。
const LISTING_PAGE_SLUGS = new Set(['index']);
const isListingPage = LISTING_PAGE_SLUGS.has(slug);
if (isListingPage) {
  console.log('ℹ️  列表頁：跳過文章專屬 BLOCK 檢查（2027-01-01 裁決，見雙站校正報告）');
}
function acheck(...args) {
  if (isListingPage) return;
  check(...args);
}

// ── BLOCK 項（未過則阻擋發布）──────────────────────────
acheck(
  'bnotes-v3 CSS 存在',
  'BLOCK',
  html.includes('id="bnotes-v3"'),
  '缺少 <style id="bnotes-v3">，版面與 logo 將不一致'
);

check(
  'Nav Logo 標準結構',
  'BLOCK',
  html.includes('class="nav-logo"') && html.includes('<b>B</b>Notes'),
  '應使用 <a class="nav-logo"><b>B</b>Notes...</a> 標準格式'
);

check(
  'Nav Logo 品牌視覺規則',
  'BLOCK',
  /\.nav-logo\s*\{[^}]*font-family:[^}]*var\(--(?:font-)?serif/.test(html) &&
    /\.nav-logo\s+b\s*\{[^}]*color:\s*var\(--gold/.test(html) &&
    /\.nav-sub\s*\{[^}]*letter-spacing:[^}]*\.12em/.test(html),
  'Logo 必須使用 BNotes 標準字體、金色 B、品牌副標樣式，避免文章外殼漂移'
);

const catMatch = html.match(/(?:category|cat):\s*(.+)/);
const cat = catMatch ? catMatch[1].trim() : '';
acheck(
  `分類合法（目前：${cat || '未填'}）`,
  'BLOCK',
  VALID_CATS.includes(cat),
  `合法分類：${VALID_CATS.join(' / ')}`
);

check(
  '未填入的 {{PLACEHOLDER}} 欄位',
  'BLOCK',
  !html.includes('{{'),
  '仍有未替換的佔位欄位'
);

check(
  '文章頁不得殘留標籤區塊',
  'BLOCK',
  !html.includes('article-tags') && !/<strong[^>]*>標籤/.test(html) && !/標籤：<\/strong>/.test(html),
  '文章內頁不得顯示 article-tags 或「標籤：」模組，避免破壞 BNotes 統一閱讀外殼'
);

acheck(
  '可見 BNotes 文章主標',
  'BLOCK',
  html.includes('class="bnotes-title"') || html.includes('class="bnotes-unified-title"'),
  '不可只依賴 meta title 或隱藏 H1；讀者進入文章後必須看得到標準主標'
);

const heroImage = firstMatch(html, [
  /^cover_image:\s*([^\r\n]+)/m,
  /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
  /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
  /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
  /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i
]);
const heroPath = localImagePath(heroImage);
const heroExists = Boolean(heroPath) && fs.existsSync(heroPath) && fs.statSync(heroPath).size > 5000;
const heroDimensions = heroExists ? imageDimensions(heroPath) : null;
const heroRatio = heroDimensions ? heroDimensions.width / heroDimensions.height : 0;
const heroHasPublishSize = Boolean(heroDimensions) &&
  heroDimensions.width >= 1200 &&
  heroDimensions.height >= 630 &&
  Math.abs(heroRatio - (16 / 9)) <= 0.08;
acheck(
  `Hero 圖片存在且可發布（目前：${heroImage || '未指定'}）`,
  'BLOCK',
  heroExists,
  heroPath
    ? `找不到或檔案過小：${heroPath}。文章圖卡、og:image 與社群分享圖不可缺漏`
    : 'Hero 圖片需使用 BNotes 本站 /images/... 路徑，並存在於 dist/images'
);
acheck(
  `Hero 圖片尺寸與比例合規（目前：${heroDimensions ? `${heroDimensions.width}x${heroDimensions.height}` : '無法讀取'}）`,
  'BLOCK',
  heroHasPublishSize,
  'Hero 圖需至少 1200x630，且接近 16:9；BNotes 既有標竿規格為 1408x768'
);

const jsonLdMatches = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
const publishDates = [];
for (const match of jsonLdMatches) {
  try {
    const data = JSON.parse(match[1]);
    const items = Array.isArray(data) ? data : [data];
    for (const item of items) {
      if (item && item.datePublished) publishDates.push(String(item.datePublished));
    }
  } catch (error) {
    // JSON-LD syntax is not the focus of this check; malformed data is handled elsewhere.
  }
}
const futurePublishDate = publishDates.find((date) => {
  const parsed = new Date(date);
  return !Number.isNaN(parsed.getTime()) && parsed > now;
});
check(
  '發布日期不可晚於今天',
  'BLOCK',
  !futurePublishDate,
  `偵測到未來發布日期：${futurePublishDate}。未來文章、年度報告、賽事冠軍拆解不得誤當已發布內容`
);

// ── BLOCK 項：審核留痕（v1.7 規範）────────────────────
// frontmatter 格式：YAML（--- 包圍）
// b1_reviewed_at / gm_approved_at 須存在且為 ISO 8601 時間戳，且 b1 < gm
const ISO8601_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[+-]\d{2}:\d{2}|Z)$/;

// [^\S\r\n]* 只匹配行內空白（不含換行），確保不跨行；
// [^\r\n]* 抓行內剩餘值（允許空值）
// 若欄位行完全不存在則 match 回 null
const b1Match  = html.match(/^b1_reviewed_at:[^\S\r\n]*([^\r\n]*)/m);
const gmMatch  = html.match(/^gm_approved_at:[^\S\r\n]*([^\r\n]*)/m);
const b1Raw    = b1Match  ? b1Match[1].trim()  : '';
const gmRaw    = gmMatch  ? gmMatch[1].trim()  : '';
const b1Valid  = ISO8601_RE.test(b1Raw);
const gmValid  = ISO8601_RE.test(gmRaw);
const seqValid = b1Valid && gmValid && (new Date(b1Raw) < new Date(gmRaw));

acheck(
  `b1_reviewed_at 存在且格式正確（目前：${b1Raw || '未填'}）`,
  'BLOCK',
  b1Valid,
  'B1 審核時間戳缺失或格式錯誤，應為 ISO 8601，例：2026-05-05T14:00:00+08:00'
);

acheck(
  `gm_approved_at 存在且格式正確（目前：${gmRaw || '未填'}）`,
  'BLOCK',
  gmValid,
  'GM 終審時間戳缺失或格式錯誤，應為 ISO 8601，例：2026-05-05T16:00:00+08:00'
);

acheck(
  `審核時序正確（b1_reviewed_at < gm_approved_at）`,
  'BLOCK',
  seqValid,
  `時序錯誤：B1 審核（${b1Raw}）必須早於 GM 終審（${gmRaw}）`
);

// ── WARN 項（提示但不阻擋）──────────────────────────────
check(
  'H1 標題存在',
  'WARN',
  /<h1[\s>]/.test(html),
  '文章缺少 H1，v3-js 無法注入統一標題'
);

check(
  '商業連結暫停（影響力目標達成前不設置）',
  'WARN',
  (html.match(/href="\/re\//g) || []).length === 0,
  `目前 /re/ 連結數：${(html.match(/href="\/re\//g) || []).length}；需 MD 委員會核准後才可加入`
);

check(
  'References 參考資料區塊',
  'WARN',
  html.includes('class="references"'),
  '缺少 .references 區塊'
);

check(
  'Share Section 分享區',
  'WARN',
  html.includes('class="share-section"'),
  '缺少 .share-section 區塊'
);

const guideCard = extractGuideCard(html);
const guideTitle = stripTags((guideCard.match(/<strong[^>]*class=["'][^"']*article-module-title[^"']*["'][^>]*>([\s\S]*?)<\/strong>/i) || [])[1]);
const guideParagraph = stripTags((guideCard.match(/<p[^>]*>([\s\S]*?)<\/p>/i) || [])[1]);
const guideItems = [...guideCard.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => stripTags(m[1]));
acheck(
  '導讀卡：主旨判斷 + 三個閱讀線索',
  'BLOCK',
  Boolean(guideCard) && guideTitle.length >= 12 && guideParagraph.length >= 28 && guideItems.length === 3,
  `需有單一導讀卡、明確主旨判斷段，並剛好 3 個閱讀線索；目前標題 ${guideTitle.length} 字、判斷段 ${guideParagraph.length} 字、線索 ${guideItems.length} 個`
);
check(
  '導讀卡避免模板字樣',
  'WARN',
  !/先講結論/.test(guideTitle),
  '導讀卡可有先下判斷的邏輯，但不建議直接寫出「先講結論」字樣'
);

// ── WARN 項（內容層 — 編輯五律）────────────────────────
// 取出 <article> 或 <main> 內第一個 <p> 作為場景開頭偵測
const firstParaMatch = html.match(/<p[^>]*>([\s\S]*?)<\/p>/);
const firstPara = firstParaMatch ? firstParaMatch[1].replace(/<[^>]+>/g, '') : '';
const startsWithBadPattern = /^根據|^[\d０-９]|^According|^研究顯示|^研究表明|^數據|^統計/.test(firstPara.trim());
check(
  '場景開頭（非數據/非「根據」開頭）',
  'WARN',
  firstPara.length > 0 && !startsWithBadPattern,
  `首段開頭疑似數據或分析語句：「${firstPara.substring(0,30)}…」`
);

const authorPresent = (html.match(/我[^們的是]|我的|我在|我用|我曾|我第一次|我試|我喝/g) || []).length >= 1;
check(
  '作者在場（至少 1 處「我」的視角）',
  'WARN',
  authorPresent,
  '全文未偵測到作者第一人稱語句（我…）'
);

const friendVoice = /(我會建議|我會先|我會這樣|你可以先|你可以用|如果你剛開始|如果你正在|我只用一句話|我們建議)/.test(html);
check(
  '專業咖啡朋友語氣',
  'WARN',
  friendVoice,
  '未偵測到「我會建議 / 你可以先 / 如果你剛開始」等專業朋友式帶路語氣'
);

const beginnerCue = /(入門|新手|剛開始|第一次|先從|先用|先看)/.test(html);
const midCue = /(判斷|比較|操作|方法|怎麼選|怎麼用|怎麼沖|調整)/.test(html);
const advancedCue = /(底層邏輯|來源|參考資料|限制條件|變因|標準|SCA|CQI|論文|研究)/.test(html);
check(
  '讀者分層照顧（入門 / 中階 / 進階）',
  'WARN',
  beginnerCue && midCue && advancedCue,
  `入門:${beginnerCue ? '有' : '缺'} / 中階:${midCue ? '有' : '缺'} / 進階:${advancedCue ? '有' : '缺'}`
);

const sensoryWords = ['香氣', '酸味', '苦味', '甜感', '口感', '餘韻', '尾韻', '滑順', '厚實', '清亮',
  '焦糖', '果香', '花香', '煙燻', '木質', '堅果', '巧克力', '柑橘', '莓果', '茉莉',
  '聞到', '嚐到', '感受', '入口', '喉韻'];
const sensoryCount = sensoryWords.filter(w => html.includes(w)).length;
check(
  `感官描寫（≥3 個感官詞彙，目前：${sensoryCount}）`,
  'WARN',
  sensoryCount >= 3,
  `感官詞彙不足：${sensoryWords.filter(w => html.includes(w)).join('、') || '無'}`
);

check(
  'Geo-box / FAQ 區塊',
  'WARN',
  html.includes('class="geo-box"') || html.includes('class="faq-section"') || html.includes('"@type":"FAQPage"'),
  '缺少 .geo-box 或 .faq-section（地理/產地文章建議加入）'
);

const closingH2 = /<h2[^>]*>[^<]*(?:結語|總結|最後|下一步|你的|試試|邀請|一杯)[^<]*<\/h2>/i.test(html);
check(
  '結語 H2 標題存在',
  'WARN',
  closingH2,
  '缺少結語 H2（應含「結語/最後/邀請/試試」等結尾詞）'
);

// ── 結果 ────────────────────────────────────────────────
console.log(`\n${'─'.repeat(50)}`);
if (blocks > 0) {
  console.log(`\n🔴 驗證失敗：${blocks} 個 BLOCK 項未通過，${warns} 個警告`);
  console.log('   請修復 BLOCK 項後重新執行 validate-article.js\n');
  process.exit(1);
} else if (warns > 0) {
  console.log(`\n🟡 驗證通過（含 ${warns} 個警告）— GM 人工確認後可發布\n`);
  process.exit(0);
} else {
  console.log('\n✅ 驗證完全通過 — 可執行 publish.js\n');
  process.exit(0);
}
