#!/usr/bin/env python3
"""Render the newest research article as a newsroom page and merge it into news.json.

Run from inside research-kit/:
    python publish_site.py                 # site root = parent folder
    python publish_site.py --site-dir ..
"""
import argparse
import glob
import html as htmllib
import json
import os
import re
from datetime import date as today_date, datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
CATEGORY = "Technology"
MERGE_DAYS = 14


def newest_article():
    files = glob.glob(os.path.join(HERE, "articles", "*.md"))
    return max(files, key=os.path.getmtime) if files else None


def read_author():
    try:
        with open(os.path.join(HERE, "author.txt"), encoding="utf-8") as f:
            name = f.read().strip()
        return name or "IronTeal"
    except OSError:
        return "IronTeal"


def parse_article(text):
    idx = text.find("*Drafting notes")
    if idx != -1:
        cut = text.rfind("\n---\n", 0, idx)
        text = text[: cut if cut != -1 else idx]
    title, dek = "", ""
    body = []
    for line in text.splitlines():
        stripped = line.strip()
        if not title and stripped.startswith("# "):
            title = stripped[2:].strip()
        elif not dek and stripped.startswith("**Dek:**"):
            dek = stripped[len("**Dek:**") :].strip()
        elif re.match(r"^\*By .+·.+\*$", stripped):
            continue
        elif stripped.startswith("_Extractive summary") or "OPENAI_API_KEY" in stripped:
            continue
        else:
            body.append(line)
    while body and not body[0].strip():
        body.pop(0)
    return title, dek, "\n".join(body).strip()


def inline(text):
    t = htmllib.escape(text, quote=False)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    stash = []

    def md_link(m):
        stash.append(
            '<a href="%s">%s</a>' % (htmllib.escape(m.group(2)), m.group(1))
        )
        return "\x00%d\x00" % (len(stash) - 1)

    t = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", md_link, t)
    t = re.sub(
        r"https?://[^\s<]+",
        lambda m: '<a href="%s">%s</a>' % (m.group(0), m.group(0)),
        t,
    )
    return re.sub(r"\x00(\d+)\x00", lambda m: stash[int(m.group(1))], t)


def md_to_html(md):
    out = []
    for block in re.split(r"\n\s*\n", md.strip()):
        s = block.strip()
        if not s or s == "---":
            continue
        if s.startswith("### "):
            out.append("<h2>%s</h2>" % inline(s[4:]))
            continue
        if s.startswith("## "):
            out.append("<h2>%s</h2>" % inline(s[3:]))
            continue
        lines = [ln.strip() for ln in s.splitlines() if ln.strip()]
        if lines and all(ln.startswith("- ") for ln in lines):
            out.append(
                "<ul>"
                + "".join("<li>%s</li>" % inline(ln[2:]) for ln in lines)
                + "</ul>"
            )
            continue
        if lines and all(re.match(r"^\d+\.\s", ln) for ln in lines):
            out.append(
                "<ol>"
                + "".join(
                    "<li>%s</li>" % inline(re.sub(r"^\d+\.\s+", "", ln))
                    for ln in lines
                )
                + "</ol>"
            )
            continue
        out.append("<p>" + "<br>\n".join(inline(ln) for ln in lines) + "</p>")
    return "\n".join(out)


PAGE = """<!DOCTYPE html>
<html lang="en" class="it-pending">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{title} | IronTeal</title>
<meta name="description" content="{dek}">
<link rel="icon" href="../logo.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;500;700;800&family=Source+Serif+4:wght@400;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="../style.css">
<script src="../supabase-config.js"></script>
<script src="../gate.js"></script>
</head>
<body>
<div class="wrap">
  <div class="bar"><span class="barbrand"><img class="logo-sm" src="../logo.svg" alt=""> IronTeal · Newsroom</span><nav aria-label="Back"><a href="../newsroom.html">Back to the newsroom</a></nav></div>
  <h1 class="page-title">{title}</h1>
  <p class="sub">{dek}</p>
  <p class="sub"><strong>By {author}</strong> · {date_long}</p>
</div>
<main>
<section>
  <div class="wrap">
{body}
  </div>
</section>
</main>
<footer class="site-footer"><div class="wrap">© 2026 IronTeal</div></footer>
</body>
</html>
"""


def load_manifest():
    path = os.path.join(HERE, "index.json")
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def save_manifest(manifest):
    with open(os.path.join(HERE, "index.json"), "w", encoding="utf-8") as f:
        json.dump(manifest[:60], f, indent=2, ensure_ascii=False)
        f.write("\n")


def merge_feed(site_dir, manifest):
    path = os.path.join(site_dir, "news.json")
    if not os.path.exists(path):
        print("news.json not found; skipping feed merge.")
        return
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    items = data.get("items") or []
    cutoff = (today_date.today() - timedelta(days=MERGE_DAYS)).isoformat()
    recent = [m for m in manifest if m.get("date", "") >= cutoff]
    rest = [
        i for i in items if not str(i.get("link", "")).startswith("articles/")
    ]
    merged = sorted(recent + rest, key=lambda x: x.get("date", ""), reverse=True)
    seen, out = set(), []
    for i in merged:
        link = i.get("link", "")
        if link in seen:
            continue
        seen.add(link)
        out.append(i)
    data["items"] = out
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print("news.json now carries %d items (%d from the research desk)." % (len(out), len(recent)))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--site-dir",
        default=os.path.dirname(HERE),
        help="website repo root (default: parent of research-kit)",
    )
    args = ap.parse_args()
    site_dir = os.path.abspath(args.site_dir)

    manifest = load_manifest()

    src = newest_article()
    if src:
        with open(src, encoding="utf-8") as f:
            text = f.read()
        title, dek, body = parse_article(text)
        if not title:
            raise SystemExit("Could not find a '# Headline' in " + src)
        base = os.path.splitext(os.path.basename(src))[0]
        m = re.match(r"^(\d{4}-\d{2}-\d{2})-(.+)$", base)
        date = m.group(1) if m else today_date.today().isoformat()
        date_long = datetime.strptime(date, "%Y-%m-%d").strftime("%d %B %Y").lstrip("0")
        author = read_author()

        page = PAGE.format(
            title=htmllib.escape(title),
            dek=htmllib.escape(dek),
            author=htmllib.escape(author),
            date_long=date_long,
            body=md_to_html(body),
        )
        out_dir = os.path.join(site_dir, "articles")
        os.makedirs(out_dir, exist_ok=True)
        out_path = os.path.join(out_dir, base + ".html")
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(page)
        print("Rendered: %s" % out_path)

        entry = {
            "headline": title,
            "link": "articles/%s.html" % base,
            "outlet": author,
            "category": CATEGORY,
            "date": date,
            "summary": dek,
        }
        manifest = [x for x in manifest if x.get("link") != entry["link"]]
        manifest.insert(0, entry)
        save_manifest(manifest)
    else:
        print("No article found in research-kit/articles/; merging existing entries only.")

    merge_feed(site_dir, manifest)


if __name__ == "__main__":
    main()