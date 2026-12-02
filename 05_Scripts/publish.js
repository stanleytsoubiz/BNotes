#!/usr/bin/env node
/**
 * BNotes publish.js — B9 文章發布腳本 v1.0
 *
 * 用法：node publish.js <slug> [--skip-indexnow]
 *
 * 流程：
 *   1. 讀取 08_文章_Articles_HTML/<slug>.html（草稿）
 *   2. 剝離 HTML comment frontmatter <!-- ... -->
 *   3. 抽取 title / date / cat / desc 供 index.html 卡片使用
 *   4. 寫入 dist/articles/<slug>.html
 *   5. 將新文章卡片插入 dist/index.html 第一位（最新在前）
 *   6. 舊第 9 張卡片自動降入 SLUGS 動態列表
 *   7. 更新草稿 frontmatter status: ready → published
 *   8. 印出建議的 git commit 指令
 */

const fs   = require('fs');
const path = require('path');

// ── 路徑設定 ───────────────────────────────────────────────
const ROOT      = path.resolve(__dirname, '..');
const DRAFTS    = path.join(ROOT, '08_文章_Articles_HTML');
const DIST_ART  = path.join(ROOT, 'dist', 'articles');
const INDEX     = path.join(ROOT, 'dist', 'index.html');

// ── 主程式 ─────────────────────────────────────────────────
const args = process.argv.slice(2);
const skipIndexNow = args.includes('--skip-indexnow') || process.env.SKIP_INDEXNOW === '1';
const slug = args.find(arg => !arg.startsWith('--'));
if (!slug) {
  console.error('❌  用法：node publish.js <slug> [--skip-indexnow]');
  console.error('    範例：node publish.js wbc-2026-champion-philosophy --skip-indexnow');
  process.exit(1);
}

const draftPath = path.join(DRAFTS,   `${slug}.html`);
const distPath  = path.join(DIST_ART, `${slug}.html`);

if (!fs.existsSync(draftPath)) {
  console.error(`❌  找不到草稿：${draftPath}`);
  process.exit(1);
}

// ── 0. 發布前驗證（validate-article.js）───────────────────
const { execSync } = require('child_process');
const validatorPath = path.join(__dirname, 'validate-article.js');
if (fs.existsSync(validatorPath)) {
  try {
    execSync(`node "${validatorPath}" "${slug}"`, { stdio: 'inherit' });
  } catch (e) {
    console.error('\n🔴 發布中止：請修復上方 BLOCK 項後重新執行 publish.js\n');
    process.exit(1);
  }
}

// ── 1. 讀取草稿 ────────────────────────────────────────────
let content = fs.readFileSync(draftPath, 'utf8');

// ── 2. 抽取 frontmatter 欄位 ───────────────────────────────
const fm = {};
const fmMatch = content.match(/<!--\s*\n([\s\S]*?)\n\s*-->/)
  || content.match(/^---\s*\n([\s\S]*?)\n---\s*/);
if (fmMatch) {
  fmMatch[1].split('\n').forEach(line => {
    const m = line.match(/^\s*(\w+)\s*:\s*(.+)/);
    if (m) fm[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '');
  });
}

// ── 3. 從 HTML meta 補充缺少的欄位 ────────────────────────
function metaContent(html, prop) {
  const m = html.match(new RegExp(`(?:name|property)="${prop}"[^>]*content="([^"]+)"`))
         || html.match(new RegExp(`content="([^"]+)"[^>]*(?:name|property)="${prop}"`));
  return m ? m[1] : '';
}
const title = fm.title || metaContent(content, 'og:title') || metaContent(content, 'title') || slug;
const date  = fm.date  || metaContent(content, 'article:published_time').substring(0,10) || new Date().toISOString().substring(0,10);
const rawCat = fm.cat || fm.category || (() => {
  const m = content.match(/class="article-cat[^"]*">([^<]+)</);
  return m ? m[1].replace(/^[^\w]+\s*/,'').trim() : '沖泡科學';
})();
const desc  = fm.desc || fm.description || metaContent(content, 'og:description') || metaContent(content, 'description') || '';
const heroImg = `/images/ai/${slug}-hero.jpg`;
const PUBLISHED_ROBOTS = 'index, follow, max-snippet:-1, max-image-preview:large';
const GA4_ID = 'G-LKX568GDNW';
const CAT_LABELS = {
  'beans': '咖啡豆知識',
  'brew-methods': '手沖技法',
  'science': '咖啡科學',
  'culture': '咖啡文化',
  'gear': '器材評測',
  'brewing-science': '沖煮科學',
  'origin': '產地風土',
  'roasting': '烘焙知識',
  'pour-over': '手沖技法',
  'espresso': '義式咖啡',
  'equipment': '器材評測',
  'terroir': '產地風土',
  'lifestyle': '咖啡生活',
};
const cat = CAT_LABELS[rawCat] || rawCat;

console.log(`\n📄  文章資訊`);
console.log(`    slug : ${slug}`);
console.log(`    title: ${title.substring(0,50)}`);
console.log(`    date : ${date}`);
console.log(`    cat  : ${cat}`);
console.log(`    desc : ${desc.substring(0,60)}`);

function stripFrontmatter(html) {
  return html
    .replace(/<!--\s*\n[\s\S]*?\n\s*-->\n?/, '')
    .replace(/^---\s*\n[\s\S]*?\n---\s*/, '');
}

function setRobotsIndexable(html) {
  const robotsTag = `<meta name="robots" content="${PUBLISHED_ROBOTS}">`;
  if (/<meta[^>]+name=["']robots["'][^>]*>/i.test(html)) {
    return html.replace(/<meta[^>]+name=["']robots["'][^>]*>/i, robotsTag);
  }
  return html.replace(/<meta charset=["']UTF-8["']>/i, (match) => `${match}\n${robotsTag}`);
}

function jsonEscape(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function ensurePublishEnhancements(html) {
  let out = html;

  if (!out.includes('"@type":"BreadcrumbList"') && !out.includes('"@type": "BreadcrumbList"')) {
    const breadcrumb = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"BNotes","item":"https://bnotescoffee.com/"},{"@type":"ListItem","position":2,"name":"文章","item":"https://bnotescoffee.com/articles/"},{"@type":"ListItem","position":3,"name":"${jsonEscape(title)}","item":"https://bnotescoffee.com/articles/${slug}.html"}]}</script>`;
    out = out.replace('</head>', `${breadcrumb}\n</head>`);
  }

  if (!out.includes(GA4_ID)) {
    const ga4 = `<script>(function(){var d=false;function go(){if(d)return;d=true;var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id=${GA4_ID}';document.head.appendChild(s);}window.addEventListener('load',go,{once:true});setTimeout(go,4000);})();</script>
<script>
window.dataLayer=window.dataLayer||[];
function gtag(){dataLayer.push(arguments);}
gtag('js',new Date());
gtag('config','${GA4_ID}',{'page_title':document.title,'page_location':window.location.href,'send_page_view':true});
</script>`;
    out = out.replace('</head>', `${ga4}\n</head>`);
  }

  if (!out.includes('article_read_complete')) {
    const readComplete = `<script>
document.addEventListener('DOMContentLoaded',function(){var tracked=false;window.addEventListener('scroll',function(){if(!tracked&&((window.scrollY+window.innerHeight)/Math.max(document.body.scrollHeight,1))>.8){tracked=true;if(window.gtag){gtag('event','article_read_complete',{'event_category':'content','event_label':document.title,'value':1});}}},{passive:true});});
</script>`;
    out = out.replace('</body>', `${readComplete}\n</body>`);
  }

  return out;
}

// ── 4. 剝離 frontmatter，寫入 dist/ ───────────────────────
content = ensurePublishEnhancements(content);

const published = setRobotsIndexable(stripFrontmatter(content));
fs.writeFileSync(distPath, published, 'utf8');
console.log(`\n✅  已寫入：dist/articles/${slug}.html`);

// ── 5. 更新 dist/index.html ────────────────────────────────
let idx = fs.readFileSync(INDEX, 'utf8');

// 5a. 若已存在此 slug 的卡片，跳過插入
if (idx.includes(`/articles/${slug}.html`)) {
  console.log(`ℹ️   index.html 已含此文章，跳過卡片插入`);
} else {
  // 5b. 建立新卡片 HTML
  const loading = 'eager';   // 最新文章用 eager
  const card = `<article class="card"><a href="/articles/${slug}.html" aria-label="${title}"><div class="card-img-wrap"><img class="card-img" src="${heroImg}" data-fallback="/images/ai/alishan-new-crop-w02-hero.webp" alt="${title}" loading="${loading}"><span class="card-cat">${cat}</span></div></a><div class="card-body"><div class="card-meta"><span>${date}</span></div><h3 class="card-title"><a href="/articles/${slug}.html">${title}</a></h3><p class="card-desc">${desc}</p></div></article>`;

  // 5c. 找 latest-grid 內「最後一張精選柱石之後、第一張一般卡之前」的位置插入
  //     精選柱石定義：含 <span class="card-badge">精選</span> 的卡片（董事長 2026-05-02 確認永久置頂）
  //     插入策略：掃描 grid 內所有卡片，找到第一張「無 card-badge」的卡片，在其前面插入新卡片
  //     若全部都是精選柱石（無一般卡），則插入到 grid 最後一張卡之後
  const gridStart = idx.indexOf('id="latest-grid"');
  if (gridStart === -1) {
    console.warn('⚠️   找不到 #latest-grid，請手動更新 index.html');
  } else {
    const gridEndMarker = '</div>\n    <div id="load-more-wrap"';
    const gridEnd = idx.indexOf(gridEndMarker);
    if (gridEnd === -1) {
      console.warn('⚠️   找不到 grid 結尾標記，請手動更新 index.html');
    } else {
      const gridContent = idx.slice(gridStart, gridEnd);
      // 收集 grid 內每張卡片的開始位置與是否為精選柱石
      const cardOpenRe = /<article class="card"[^>]*>/g;
      const allCards = [];
      let m;
      while ((m = cardOpenRe.exec(gridContent)) !== null) {
        // 從卡片開始到下一個 </article>，判斷是否含 card-badge
        const cardEndRel = gridContent.indexOf('</article>', m.index) + '</article>'.length;
        const cardHtml = gridContent.slice(m.index, cardEndRel);
        const isPillar = /<span class="card-badge">/.test(cardHtml);
        allCards.push({ relStart: m.index, relEnd: cardEndRel, isPillar });
      }

      if (allCards.length === 0) {
        console.warn('⚠️   grid 內找不到任何卡片，請手動更新 index.html');
      } else {
        // 找第一張「非精選」卡片
        const firstNonPillar = allCards.find(c => !c.isPillar);
        let insertRel;
        if (firstNonPillar) {
          insertRel = firstNonPillar.relStart; // 在第一張一般卡之前
        } else {
          // 全部都是精選柱石：插入在最後一張柱石之後
          insertRel = allCards[allCards.length - 1].relEnd;
        }
        const insertAbs = gridStart + insertRel;

        if (firstNonPillar) {
          idx = idx.slice(0, insertAbs) + card + '\n      ' + idx.slice(insertAbs);
        } else {
          idx = idx.slice(0, insertAbs) + '\n      ' + card + idx.slice(insertAbs);
        }

        // 5d. 計算 hardcoded 卡片數，若超過 9 張，把最後一張「一般卡」降入 SLUGS
        //     精選柱石永遠不降級
        const gridEnd2 = idx.indexOf(gridEndMarker);
        const gridContent2 = idx.slice(gridStart, gridEnd2);
        const cardOpenRe2 = /<article class="card"[^>]*>/g;
        const allCards2 = [];
        let m2;
        while ((m2 = cardOpenRe2.exec(gridContent2)) !== null) {
          const cardEndRel = gridContent2.indexOf('</article>', m2.index) + '</article>'.length;
          const cardHtml = gridContent2.slice(m2.index, cardEndRel);
          const isPillar = /<span class="card-badge">/.test(cardHtml);
          const slugMatch = cardHtml.match(/href="\/articles\/([^"]+)\.html"/);
          allCards2.push({ relStart: m2.index, relEnd: cardEndRel, isPillar, slug: slugMatch?.[1], html: cardHtml });
        }

        if (allCards2.length > 9) {
          // 從尾部往前找第一張「非精選」卡片
          let lastNonPillar = null;
          for (let i = allCards2.length - 1; i >= 0; i--) {
            if (!allCards2[i].isPillar) { lastNonPillar = allCards2[i]; break; }
          }
          if (lastNonPillar && lastNonPillar.slug) {
            const lastCardHtml = lastNonPillar.html;
            if (idx.includes('\n      ' + lastCardHtml)) {
              idx = idx.replace('\n      ' + lastCardHtml, '');
            } else {
              idx = idx.replace(lastCardHtml, '');
            }
            idx = idx.replace('var SLUGS = [', `var SLUGS = [\n    '${lastNonPillar.slug}',`);
            console.log(`🔄  卡片數超過 9，已將「${lastNonPillar.slug}」降入 SLUGS（精選柱石永久保留）`);
          } else {
            console.warn('⚠️   超過 9 張但找不到可降級的一般卡（全為精選柱石），跳過降級');
          }
        }

        fs.writeFileSync(INDEX, idx, 'utf8');
        console.log(`✅  index.html 已更新，新文章插入於精選柱石之後`);
      }
    }
  }
}

// ── 6. 更新草稿 frontmatter status ────────────────────────
const updatedDraft = setRobotsIndexable(content)
  .replace(/(\bstatus\s*:\s*)(draft|review|ready)/, '$1published')
  .replace(/(\bstatus\s*:\s*)(?!published)(\w+)/, '$1published');
fs.writeFileSync(draftPath, updatedDraft, 'utf8');
console.log(`✅  草稿 status 更新為 published，robots 更新為 indexable`);

// ── 7. 重建 sitemap.xml ────────────────────────────────────
try {
  const sitemapScript = path.join(__dirname, 'generate-sitemap.js');
  if (fs.existsSync(sitemapScript)) {
    execSync(`node "${sitemapScript}"`, { stdio: 'pipe' });
    console.log(`✅  sitemap.xml 已重建 → dist/sitemap.xml`);
  }
} catch(e) {
  console.warn(`⚠️   sitemap.xml 重建失敗（請發布後手動執行 generate-sitemap.js）：${e.message}`);
}

// ── 8. IndexNow ping ──────────────────────────────────────
const INDEXNOW_KEY = '4c5bbd8accc0d62f986790f5eb4818e5';
if (skipIndexNow) {
  console.log(`⏭️   IndexNow ping 已跳過（本地發布包模式）`);
} else {
  try {
    const body = JSON.stringify({
      host: 'bnotescoffee.com',
      key: INDEXNOW_KEY,
      keyLocation: `https://bnotescoffee.com/${INDEXNOW_KEY}.txt`,
      urlList: [`https://bnotescoffee.com/articles/${slug}.html`]
    });
    execSync(`curl -s -o /dev/null -w "%{http_code}" -X POST "https://api.indexnow.org/IndexNow" -H "Content-Type: application/json" -d '${body}'`);
    console.log(`✅  IndexNow ping 送出 → https://bnotescoffee.com/articles/${slug}.html`);
  } catch(e) {
    console.warn(`⚠️   IndexNow ping 失敗（可於 git push 後手動補送）`);
  }
}

// ── 9. 更新 RSS feed ──────────────────────────────────────
try {
  const rssScript = path.join(__dirname, 'generate-rss.js');
  if (fs.existsSync(rssScript)) {
    execSync(`node "${rssScript}"`, { stdio: 'pipe' });
    console.log(`✅  RSS feed 已更新 → dist/feed.xml`);
  }
} catch(e) {
  console.warn(`⚠️   RSS feed 更新失敗（不影響發布）：${e.message}`);
}

// ── 10. 建議的 git commit ──────────────────────────────────
console.log(`\n🚀  建議執行：`);
console.log(`    git add -f dist/articles/${slug}.html dist/images/ai/${slug}-hero.jpg dist/index.html dist/sitemap.xml dist/feed.xml 08_文章_Articles_HTML/${slug}.html`);
console.log(`    git commit -m "feat(article): 發布《${title.substring(0,30)}》"`);
console.log(`    git push origin main`);
console.log(`\n📌  文章上線後網址：https://bnotescoffee.com/articles/${slug}.html\n`);
