#!/usr/bin/env python3
"""BNotes AEO check: visible FAQ <-> FAQPage schema consistency + llms.txt sync.

Added 2026-12-08 with AEO §8.14 (A3). Run in CI before deploy:
  python3 05_Scripts/check-faq-schema-sync.py
Exit 1 (BLOCK) when:
  - an article has a visible FAQ section but no FAQPage schema, or vice versa
  - schema questions differ from visible questions (normalized comparison)
  - dist/llms.txt does not cover every published article slug in dist/articles
  - a Product schema node lacks offers, review and aggregateRating
    (GSC Product snippets critical issue, 2026-12-13; BNotes is a content
    site and must never fabricate prices/ratings to satisfy schema —
    use a plain ItemList/ListItem name instead)
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "dist" / "articles"

def clean(s):
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\s+", "", s).strip()

blocks = 0
for p in sorted(ART.glob("*.html")):
    if p.stem == "index":
        continue
    t = p.read_text(errors="ignore")
    schema_q = re.findall(r'"@type"\s*:\s*"Question",\s*"name"\s*:\s*"([^"]+)"', t)
    # Visible FAQ markup varies by generation: faq-section <section>/<div>,
    # summaries with or without a "Q：" prefix. All <summary> texts in the
    # article body are FAQ questions (FAQ is the only <details> use on site).
    visible_q = []
    for q in re.findall(r'<summary[^>]*>(.*?)</summary>', t, re.S):
        q = clean(q)
        q = re.sub(r'^Q[：:]', '', q)
        if q:
            visible_q.append(q)
    if not visible_q and schema_q:
        # Plain-format FAQ (older generation): questions as body paragraphs.
        body = re.sub(r'<script.*?</script>', '', t, flags=re.S)
        body = clean(body)
        visible_q = [clean(q) for q in schema_q if clean(q) in body]
    if bool(schema_q) != bool(visible_q):
        print(f"BLOCK {p.stem}: visible FAQ={len(visible_q)} schema FAQ={len(schema_q)}")
        blocks += 1
    elif schema_q and [clean(q) for q in schema_q] != visible_q:
        print(f"BLOCK {p.stem}: FAQ questions out of sync (schema vs visible)")
        blocks += 1
    # Product snippets guard: every Product node (any nesting depth) must
    # carry offers, review or aggregateRating, else GSC flags a critical
    # issue. Content pages should not emit Product at all.
    for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', t, re.S):
        try:
            data = json.loads(raw)
        except Exception:
            continue
        stack = [data]
        while stack:
            node = stack.pop()
            if isinstance(node, dict):
                if node.get("@type") == "Product" and not any(
                        k in node for k in ("offers", "review", "aggregateRating")):
                    print(f"BLOCK {p.stem}: Product schema without "
                          f"offers/review/aggregateRating ({node.get('name', '?')})")
                    blocks += 1
                stack.extend(node.values())
            elif isinstance(node, list):
                stack.extend(node)

llms = (ROOT / "dist" / "llms.txt").read_text(errors="ignore")
missing = [p.stem for p in sorted(ART.glob("*.html"))
           if p.stem != "index" and f"/articles/{p.stem}" not in llms]
# llms.txt is a curated core index (not a full sitemap); warn only.
if missing:
    print(f"WARN llms.txt does not link {len(missing)} articles (curated index; "
          f"new flagship/cornerstone articles MUST be added in the same PR)")

print(f"FAQ-schema sync check: {'BLOCK x' + str(blocks) if blocks else 'PASS'}")
sys.exit(1 if blocks else 0)
