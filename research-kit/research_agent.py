#!/usr/bin/env python3
"""Prompt-in, sourced briefing-out research agent. Standard library only."""

import argparse
import base64
import csv
import html as htmllib
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from urllib.parse import parse_qs, quote_plus, urlencode, urlsplit

from provider_health import record_event

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0 Safari/537.36"
)

STOPWORDS = set(
    "the a an and or of to in for with by from at as is are was were be been being "
    "this that these those it its their our your we you they he she i not no but if "
    "then than so such into over under about more most other some any can could should "
    "would may might will just also very much many which who whom what when where why "
    "how all each few both between during before after above below up down out off "
    "again further once here there".split()
)

TAG_RE = re.compile(r"<[^>]+>")
ANCHOR_RE = re.compile(r"<a\b([^>]*)>(.*?)</a>", re.S | re.I)
CLASS_ATTR_RE = re.compile(r"""class=["']([^"']*)["']""")
HREF_ATTR_RE = re.compile(r"""href=["']([^"']*)["']""")
SNIPPET_RE = re.compile(
    r"""<(?:a|td|div)\b[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>(.*?)</(?:a|td|div)>""",
    re.S | re.I,
)
TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9.+%-]*", re.I)
BLOCK_TAG_RE = re.compile(
    r"<(?:br\s*/?|/?(?:p|div|section|article|li|h[1-6]|tr|blockquote|pre|table|ul|ol|figure|figcaption))\b[^>]*>",
    re.I,
)

DDG_HEADERS = {
    "User-Agent": UA,
    "Accept-Language": "en-US,en;q=0.9",
    "Accept": "text/html,application/xhtml+xml",
}
BING_HEADERS = {
    "User-Agent": UA,
    "Accept-Language": "en-US,en;q=0.9",
    "Accept": "text/html",
}


# ---------------------------------------------------------------- env / io


def load_env():
    path = os.path.join(os.getcwd(), ".env")
    if not os.path.isfile(path):
        return
    with open(path, encoding="utf-8-sig") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key, val = key.strip(), val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val


def configure_stdio():
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


# ---------------------------------------------------------------- http


def http_get(url, timeout, data=None, headers=None):
    hdrs = {"User-Agent": UA, "Accept-Encoding": "identity"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read(2 * 1024 * 1024)
        ctype = resp.headers.get("Content-Type", "")
        charset = resp.headers.get_content_charset() or "utf-8"
        return getattr(resp, "status", 200), ctype, raw.decode(charset, errors="replace")


class HttpCallError(RuntimeError):
    """HTTP/network failure from a JSON API call, with retry metadata."""

    def __init__(self, message, status=0, detail="", retry_after="", transient=False):
        RuntimeError.__init__(self, message)
        self.status = status
        self.detail = detail
        self.retry_after = retry_after
        self.transient = transient


def http_post_json(url, payload, headers, timeout, provider="api"):
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Accept": "application/json", **headers},
        method="POST",
    )
    started = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            record_event(provider, url, getattr(resp, "status", 200), resp.headers,
                         (time.monotonic() - started) * 1000)
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as e:
        record_event(provider, url, e.code, e.headers,
                     (time.monotonic() - started) * 1000, "http_error")
        detail = e.read().decode("utf-8", "replace").strip()
        retry_after = e.headers.get("Retry-After", "") if e.headers else ""
        raise HttpCallError(
            "HTTP %s %s: %s" % (e.code, e.reason, detail[:300]),
            status=e.code, detail=detail, retry_after=retry_after,
        ) from None
    except urllib.error.URLError as e:
        record_event(provider, url, None, None, (time.monotonic() - started) * 1000, "network_error")
        raise HttpCallError("connection failed: %s" % (e.reason,), transient=True) from None
    except TimeoutError:
        record_event(provider, url, None, None, (time.monotonic() - started) * 1000, "timeout")
        raise HttpCallError("connection timed out", transient=True) from None


# ---------------------------------------------------------------- parsing


def clean_text(s):
    s = TAG_RE.sub(" ", s or "")
    s = htmllib.unescape(s)
    return re.sub(r"\s+", " ", s).strip()


def real_url(href):
    h = htmllib.unescape(href or "").strip()
    if not h or re.match(r"^(javascript|mailto|tel):", h, re.I):
        return ""
    if h.startswith("//"):
        h = "https:" + h
    if h.startswith("/"):
        h = "https://duckduckgo.com" + h
    try:
        parts = urlsplit(h)
    except ValueError:
        return ""
    if parts.netloc.endswith("duckduckgo.com") and parts.path.startswith("/l"):
        target = parse_qs(parts.query).get("uddg", [""])[0]
        if target:
            return real_url(target)
    return h if parts.scheme in ("http", "https") else ""


def decode_bing_url(url):
    try:
        parts = urlsplit(url)
    except ValueError:
        return url
    if parts.netloc.endswith("bing.com") and parts.path.startswith("/ck/a"):
        target = parse_qs(parts.query).get("u", [""])[0]
        if target.startswith("a1"):
            blob = target[2:]
            blob += "=" * (-len(blob) % 4)
            try:
                return base64.urlsafe_b64decode(blob).decode("utf-8", errors="replace")
            except Exception:
                return ""
    return url


def attrs_class(attrs):
    m = CLASS_ATTR_RE.search(attrs)
    return m.group(1) if m else ""


def parse_ddg_html(page):
    out = []
    for block in re.split(r'<div class="result', page)[1:]:
        if "result--ad" in block[:500]:
            continue
        anchor = None
        for m in ANCHOR_RE.finditer(block):
            if "result__a" in attrs_class(m.group(1)):
                anchor = m
                break
        if not anchor:
            continue
        href_m = HREF_ATTR_RE.search(anchor.group(1))
        url = real_url(href_m.group(1) if href_m else "")
        if not url:
            continue
        sn = SNIPPET_RE.search(block)
        out.append(
            {
                "title": clean_text(anchor.group(2)),
                "url": url,
                "snippet": clean_text(sn.group(1)) if sn else "",
            }
        )
    return out


def parse_ddg_lite(page):
    out = []
    links = [
        m
        for m in ANCHOR_RE.finditer(page)
        if "result-link" in attrs_class(m.group(1))
    ]
    snippets = re.findall(
        r"""<td\b[^>]*class=["'][^"']*result-snippet[^"']*["'][^>]*>(.*?)</td>""",
        page,
        re.S | re.I,
    )
    for i, m in enumerate(links):
        href_m = HREF_ATTR_RE.search(m.group(1))
        url = real_url(href_m.group(1) if href_m else "")
        if url:
            out.append(
                {
                    "title": clean_text(m.group(2)),
                    "url": url,
                    "snippet": clean_text(snippets[i]) if i < len(snippets) else "",
                }
            )
    return out


def parse_bing(page):
    out, seen = [], set()
    for block in re.split(r'<li class="b_algo', page)[1:]:
        m = re.search(r"<h2[^>]*>\s*<a\b([^>]*)>(.*?)</a>", block, re.S | re.I)
        if not m:
            continue
        href_m = HREF_ATTR_RE.search(m.group(1))
        if not href_m:
            continue
        url = decode_bing_url(htmllib.unescape(href_m.group(1)))
        if not url or url in seen:
            continue
        seen.add(url)
        sn = re.search(r"<p[^>]*>(.*?)</p>", block, re.S)
        out.append(
            {
                "title": clean_text(m.group(2)),
                "url": url,
                "snippet": clean_text(sn.group(1)) if sn else "",
            }
        )
    return out


def parse_rss_items(body):
    out = []
    for item in re.findall(r"<item>([\s\S]*?)</item>", body):
        title_m = re.search(r"<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</title>", item, re.S)
        link_m = re.search(r"<link>(.*?)</link>", item, re.S)
        if not (title_m and link_m):
            continue
        desc_m = re.search(
            r"<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?</description>", item, re.S
        )
        raw_link = htmllib.unescape(link_m.group(1).strip())
        url = raw_link
        try:
            qs = parse_qs(urlsplit(raw_link).query)
            if qs.get("url"):
                url = qs["url"][0]
        except ValueError:
            pass
        out.append(
            {
                "title": clean_text(title_m.group(1)),
                "url": url,
                "snippet": clean_text(desc_m.group(1)) if desc_m else "",
            }
        )
    return out


def bing_news_search(query, count, timeout):
    _, _, body = http_get(
        "https://www.bing.com/news/search?" + urlencode({"q": query, "format": "RSS"}),
        timeout,
        headers={
            "User-Agent": UA,
            "Accept-Language": "en-US,en;q=0.9",
            "Accept": "application/rss+xml,application/xml,text/xml,*/*",
        },
    )
    return parse_rss_items(body)[:count]


def meta_description(page):
    patterns = (
        r"""<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']""",
        r"""<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']""",
        r"""<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']""",
    )
    for pat in patterns:
        m = re.search(pat, page, re.I)
        if m:
            return clean_text(m.group(1))
    return ""


def html_to_text(page):
    s = re.sub(r"<!--.*?-->", " ", page, flags=re.S)
    s = re.sub(
        r"<(script|style|noscript|svg|iframe|template|head|form)\b.*?</\1>",
        " ",
        s,
        flags=re.S | re.I,
    )
    s = BLOCK_TAG_RE.sub("\n", s)
    s = TAG_RE.sub(" ", s)
    s = htmllib.unescape(s)
    lines = []
    for line in s.split("\n"):
        line = line.replace("\u00a0", " ")
        line = re.sub(r"[ \t]+", " ", line).strip()
        if len(line) >= 50:
            lines.append(line)
    return "\n".join(lines)


# ---------------------------------------------------------------- search


def ddg_search(query, timeout):
    results = []
    attempts = (
        ("GET", "https://html.duckduckgo.com/html/?q=" + quote_plus(query)),
        ("POST", "https://html.duckduckgo.com/html/"),
        ("LITE", "https://lite.duckduckgo.com/lite/?q=" + quote_plus(query)),
    )
    for method, url in attempts:
        try:
            if method == "POST":
                data = urlencode({"q": query, "kl": "us-en"}).encode()
                _, _, body = http_get(
                    url,
                    timeout,
                    data=data,
                    headers={**DDG_HEADERS, "Content-Type": "application/x-www-form-urlencoded"},
                )
                results = parse_ddg_html(body)
            elif method == "LITE":
                _, _, body = http_get(url, timeout, headers=DDG_HEADERS)
                results = parse_ddg_lite(body)
            else:
                _, _, body = http_get(url, timeout, headers=DDG_HEADERS)
                results = parse_ddg_html(body)
        except Exception:
            results = []
        if results:
            break
    return results


def bing_search(query, timeout):
    try:
        _, _, body = http_get(
            "https://www.bing.com/search?"
            + urlencode({"q": query, "setlang": "en", "count": "10"}),
            timeout,
            headers=BING_HEADERS,
        )
        return parse_bing(body)
    except Exception:
        return []


def serper_search(query, count, timeout, key):
    data = http_post_json(
        "https://google.serper.dev/search",
        {"q": query, "num": min(count, 10)},
        {"X-API-KEY": key},
        timeout,
        provider="Serper",
    )
    return [
        {"title": r.get("title", ""), "url": r.get("link", ""), "snippet": r.get("snippet", "")}
        for r in data.get("organic", [])
    ]


def search_web(query, count, timeout, serper_key):
    if serper_key:
        try:
            return serper_search(query, count, timeout, serper_key)[:count]
        except Exception as e:
            print(f"  (Serper failed, trying DuckDuckGo: {e})")
    results = ddg_search(query, timeout)
    if not results:
        try:
            results = bing_news_search(query, count, timeout)
        except Exception:
            results = []
    if not results:
        results = bing_search(query, timeout)
    return results[:count]


def fetch_page(url, timeout):
    _, ctype, body = http_get(
        url,
        timeout,
        headers={"Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5"},
    )
    if "html" not in ctype.lower():
        raise RuntimeError(f"not HTML ({ctype or 'unknown type'})")
    return {"description": meta_description(body), "text": html_to_text(body)[:60000]}


# ---------------------------------------------------------------- LLM


def llm_config():
    key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not key:
        return None
    # GitHub injects empty strings for unset secrets, so blank must mean "default".
    base = (os.environ.get("OPENAI_BASE_URL") or "").strip().rstrip("/")
    if not re.match(r"^https?://", base):
        base = "https://api.openai.com/v1"
    model = (os.environ.get("OPENAI_MODEL") or "").strip() or "gpt-4o-mini"
    # Gemini's free tier allows ~20 Flash requests/day but ~500 on Flash-Lite, so
    # auxiliary calls (search queries, fact-check) and the quota fallback use Lite.
    lite = "gemini-flash-lite-latest" if "generativelanguage.googleapis.com" in base and model != "gemini-flash-lite-latest" else ""
    aux_model = (os.environ.get("OPENAI_AUX_MODEL") or "").strip() or lite or model
    fallback = (os.environ.get("OPENAI_FALLBACK_MODEL") or "").strip() or lite
    if not fallback and aux_model != model:
        fallback = aux_model
    return {
        "key": key,
        "base": base,
        "model": model,
        "aux_model": aux_model,
        "fallback": fallback,
    }


RETRY_STATUS = {429, 500, 502, 503, 504, 529}
CHAT_ATTEMPTS = 5


def _retry_delay(err, attempt):
    """Seconds to wait before retrying a model call, or None when retrying cannot help."""
    if not err.transient and err.status not in RETRY_STATUS:
        return None
    detail = err.detail or ""
    if "insufficient_quota" in detail or "exceeded your current quota" in detail:
        return None
    if err.retry_after:
        try:
            return max(1.0, min(float(err.retry_after), 180.0))
        except ValueError:
            pass
    # Free tiers say "Please retry in 23.4s" (Gemini) or send a retryDelay field.
    m = (re.search(r"retry[\"'\s:=]*in\s+(\d+(?:\.\d+)?)\s*s", detail, re.I)
         or re.search(r"retryDelay[\"'\s:=]+(\d+(?:\.\d+)?)s", detail))
    if m:
        return max(1.0, min(float(m.group(1)) + 1.0, 180.0))
    return (15, 35, 75, 120)[min(attempt, 3)]


def _fallback_worthy(err):
    """Quota exhaustion, provider overload, or a retired model: another model can take over."""
    detail = (err.detail or "").lower()
    # A provider may remain overloaded after all retry attempts. Switch models
    # rather than letting an otherwise publishable story fall back to extractive.
    if err.status in (500, 502, 503, 504, 529):
        return True
    if err.status == 429:
        return ("quota" in detail or "insufficient_quota" in detail
                or "resource_exhausted" in detail or "rate limit" in detail)
    if err.status in (400, 404):
        return "model" in detail and ("no longer available" in detail or "not found" in detail
                                      or "not supported" in detail)
    return False


def chat(cfg, messages, timeout=120, model=None, allow_fallback=True):
    url = cfg["base"] + "/chat/completions"
    headers = {"Authorization": "Bearer " + cfg["key"]}
    model = model or cfg["model"]
    while True:
        payload = {"model": model, "messages": messages}
        try:
            for attempt in range(CHAT_ATTEMPTS):
                try:
                    data = http_post_json(url, payload, headers, timeout, provider="Writing model")
                    break
                except HttpCallError as e:
                    delay = _retry_delay(e, attempt)
                    if delay is None or attempt == CHAT_ATTEMPTS - 1:
                        raise
                    label = "HTTP %s" % e.status if e.status else "connection error"
                    print("  model endpoint busy (%s); retrying in %ds (attempt %d of %d) ..." %
                          (label, delay, attempt + 2, CHAT_ATTEMPTS), flush=True)
                    time.sleep(delay)
        except HttpCallError as e:
            fb = cfg.get("fallback") or ""
            if allow_fallback and fb and fb != model and _fallback_worthy(e):
                print("  model %s is unavailable or out of quota; switching to %s ..." %
                      (model, fb), flush=True)
                if model == cfg.get("model"):
                    cfg["model"] = fb
                model = fb
                continue
            raise
        break
    try:
        return (data["choices"][0]["message"]["content"] or "").strip()
    except (KeyError, IndexError, TypeError):
        raise RuntimeError("unexpected LLM response shape")


SYSTEM_PROMPT = (
    "You are a rigorous research analyst writing internal briefings. Use ONLY the "
    "provided sources. Cite with [n]. Never invent facts. If evidence is thin, say so plainly."
)


def source_block(sources):
    blocks = []
    for s in sources[:12]:
        excerpt = (s.get("text") or "")[:2800]
        blocks.append(
            f"[{s['index']}] {s['title']} — {s['url']}\n"
            f"Snippet: {s.get('snippet') or '(none)'}\n"
            f"Excerpt: {excerpt or '(not available)'}"
        )
    return "\n\n".join(blocks)


def synthesize(cfg, prompt, sources):
    user = (
        f"Research question:\n{prompt}\n\n"
        "Write a briefing with these sections:\n"
        "## Bottom line (3-5 bullets)\n"
        "## Key findings (inline [n] citations)\n"
        "## Numbers worth citing\n"
        "## Gaps and caveats\n\n"
        f"Sources:\n\n{source_block(sources)}"
    )
    return chat(
        cfg,
        [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user},
        ],
        timeout=180,
    )


def generate_queries(prompt, n, cfg):
    if cfg:
        try:
            out = chat(
                cfg,
                [
                    {
                        "role": "system",
                        "content": (
                            "You generate web search queries. Reply with ONLY a JSON "
                            f"array of strings, no prose, max {n} queries."
                        ),
                    },
                    {
                        "role": "user",
                        "content": (
                            f"Research question: {prompt}\n\n"
                            f"Generate {n} diverse, specific web search queries "
                            "(include 2026 where useful)."
                        ),
                    },
                ],
                timeout=60,
                model=cfg.get("aux_model"),
            )
            m = re.search(r"\[[\s\S]*\]", out)
            if m:
                arr = json.loads(m.group(0))
                qs = [str(x).strip() for x in arr if str(x).strip()]
                if qs:
                    return list(dict.fromkeys(qs))[:n]
        except Exception as e:
            print(f"  (query generation fallback: {e})")
    return heuristic_queries(prompt, n)


def heuristic_queries(prompt, n):
    out = [prompt]
    suffixes = ["2026", "statistics data", "report analysis", "latest news"]
    if re.search(r"\b20\d\d\b", prompt):
        suffixes.remove("2026")
    for suffix in suffixes:
        if len(out) >= n:
            break
        out.append(f"{prompt} {suffix}")
    return out[: max(1, n)]


# ---------------------------------------------------------------- extractive brief


def tokens(s):
    return [t.lower() for t in TOKEN_RE.findall(s)]


BOILERPLATE_RE = re.compile(
    r"(globe ?newswire|business ?wire|pr ?newswire|researchandmarkets|menafn|"
    r"subscribe|newsletter|sign up|all rights reserved|edited by|cookie|"
    r"privacy policy|read more|advertisement|sponsored|terms of service)",
    re.I,
)


def heuristic_briefing(prompt, sources):
    kwset = {
        t for t in tokens(prompt) if len(t) >= 3 and t not in STOPWORDS
    }
    scored = []
    for s in sources:
        text = s.get("text") or s.get("snippet") or ""
        per_seen = set()
        for part in re.split(r"(?<=[.!?])\s+|\n+", text):
            t = " ".join(part.split())
            if not (60 <= len(t) <= 600):
                continue
            words = tokens(t)
            if len(words) < 8:
                continue
            key = t[:80].lower()
            if key in per_seen:
                continue
            per_seen.add(key)
            if BOILERPLATE_RE.search(t):
                continue
            digits = sum(1 for ch in t if ch.isdigit())
            if digits / max(1, len(t)) > 0.25:
                continue
            hits = sum(1 for w in words if w in kwset)
            if kwset and hits == 0:
                continue
            score = hits / max(3.0, math.sqrt(len(words)))
            if re.search(r"\d", t):
                score += 0.5
            if re.search(r"\b20(2[4-9])\b", t):
                score += 0.4
            scored.append((score, t, s["index"]))
    scored.sort(key=lambda x: -x[0])

    picked, counts, seen = [], {}, set()
    for _, t, n in scored:
        if len(picked) >= 14:
            break
        key = t[:80].lower()
        if key in seen or counts.get(n, 0) >= 3:
            continue
        seen.add(key)
        counts[n] = counts.get(n, 0) + 1
        picked.append(f"- {t} [{n}]")

    lines = ["## Highlights", ""]
    lines.extend(picked if picked else ["_No relevant passages could be extracted._"])
    lines.extend(
        [
            "",
            "_Extractive summary. Set OPENAI_API_KEY (and optionally OPENAI_MODEL) "
            "in .env for an AI-synthesized briefing._",
        ]
    )
    return "\n".join(lines)


# ---------------------------------------------------------------- output


def slugify(s):
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return s[:60] or "research"


def host_of(url):
    try:
        host = urlsplit(url).netloc.lower()
    except ValueError:
        return ""
    return host[4:] if host.startswith("www.") else host


def is_homepage(url):
    try:
        path = urlsplit(url).path
    except ValueError:
        return True
    return path in ("", "/")


PR_WIRE_HOSTS = (
    "menafn.com",
    "globenewswire.com",
    "prnewswire.com",
    "businesswire.com",
    "researchandmarkets.com",
    "prweb.com",
)


def is_pr_wire(url):
    host = host_of(url)
    return any(host == d or host.endswith("." + d) for d in PR_WIRE_HOSTS)


def build_report(prompt, started, queries, sources, body, provider):
    readable = sum(1 for s in sources if len(s.get("text") or "") > 200)
    lines = [
        f"# Research briefing: {prompt}",
        "",
        f"_Generated {started.isoformat(timespec='seconds')} · "
        f"{len(sources)} pages fetched ({readable} readable) · synthesis: {provider}_",
        "",
        "## Queries used",
        *[f"- {q}" for q in queries],
        "",
        body.strip(),
        "",
        "---",
        "",
        "## Sources",
    ]
    for s in sources:
        title = re.sub(r"[\[\]]", "", s["title"] or s["url"])
        if s.get("error"):
            extra = f" — _fetch failed: {s['error']}_"
        elif s.get("snippet"):
            extra = f" — {s['snippet']}"
        else:
            extra = ""
        lines.append(f"{s['index']}. [{title}]({s['url']}){extra}")
    lines.append("")
    return "\n".join(lines)


def log_run(opts, started, prompt, queries, sources, base):
    readable = sum(1 for s in sources if len(s.get("text") or "") > 200)
    log_path = os.path.join(opts.out, "research_log.csv")
    is_new = not os.path.exists(log_path)
    with open(log_path, "a", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        if is_new:
            writer.writerow(
                ["date_time", "prompt", "queries", "pages_fetched",
                 "pages_readable", "report_md", "data_json"]
            )
        writer.writerow(
            [
                started.strftime("%Y-%m-%d %H:%M:%S"),
                prompt,
                " | ".join(queries),
                len(sources),
                readable,
                os.path.basename(base + ".md"),
                os.path.basename(base + ".json"),
            ]
        )


def run_research(prompt, opts):
    started = datetime.now()
    cfg = llm_config()
    serper_key = os.environ.get("SERPER_API_KEY", "").strip()

    print(f'\nResearching: "{prompt}"')
    print(
        "Search: "
        + ("Serper (Google)" if serper_key else "DuckDuckGo (Bing fallback)")
        + " · Synthesis: "
        + (cfg["model"] if cfg else "extractive (set OPENAI_API_KEY in .env for AI synthesis)")
    )

    queries = generate_queries(prompt, opts.queries, cfg)
    print("Queries:")
    for q in queries:
        print(f"  - {q}")

    hits, seen = [], set()
    for q in queries:
        try:
            res = search_web(q, opts.results, opts.timeout, serper_key)
            print(f'  search "{q}" -> {len(res)} results')
            for r in res:
                key = r["url"].split("#")[0]
                if key not in seen:
                    seen.add(key)
                    hits.append({**r, "query": q})
        except Exception as e:
            print(f'  search "{q}" failed: {e}')
        time.sleep(opts.delay)

    if not hits:
        print("No search results found; the report will note the failure.")

    skip_re = re.compile(
        r"\.(pdf|zip|mp4|mp3|png|jpe?g|gif|svg|docx?|xlsx?|pptx?)(\?|$)", re.I
    )
    sources, host_counts = [], {}
    for hit in hits:
        if len(sources) >= opts.pages:
            break
        if skip_re.search(hit["url"]) or is_homepage(hit["url"]) or is_pr_wire(hit["url"]):
            continue
        host = host_of(hit["url"])
        if host_counts.get(host, 0) >= 2:
            continue
        host_counts[host] = host_counts.get(host, 0) + 1
        src = {
            "index": len(sources) + 1,
            "title": hit["title"],
            "url": hit["url"],
            "snippet": hit["snippet"],
            "query": hit["query"],
            "text": "",
            "error": None,
        }
        print(f"  fetch [{src['index']}/{opts.pages}] {hit['url'][:100]}")
        try:
            page = fetch_page(hit["url"], opts.timeout)
            src["description"] = page["description"]
            src["text"] = page["text"]
            if len(src["text"]) < 200:
                src["error"] = "very little readable text"
        except Exception as e:
            src["error"] = str(e)[:200]
        sources.append(src)
        time.sleep(opts.delay)

    body, provider = None, "extractive"
    if cfg and sources:
        try:
            body = synthesize(cfg, prompt, sources)
            if not body:
                raise RuntimeError("empty LLM response")
            provider = cfg["model"]
        except Exception as e:
            print(f"LLM synthesis failed, falling back to extractive: {e}")
            body = None
    if body is None:
        body = heuristic_briefing(prompt, sources)

    md = build_report(prompt, started, queries, sources, body, provider)
    os.makedirs(opts.out, exist_ok=True)
    base = os.path.join(
        opts.out, f"{slugify(prompt)}-{started.strftime('%Y-%m-%d-%H-%M-%S')}"
    )
    with open(base + ".md", "w", encoding="utf-8") as f:
        f.write(md)
    with open(base + ".json", "w", encoding="utf-8") as f:
        json.dump(
            {
                "prompt": prompt,
                "createdAt": started.isoformat(timespec="seconds"),
                "queries": queries,
                "sources": sources,
                "briefing": body,
            },
            f,
            ensure_ascii=False,
            indent=2,
        )

    log_run(opts, started, prompt, queries, sources, base)

    readable = sum(1 for s in sources if len(s.get("text") or "") > 200)
    print(f"\nDone: {len(sources)} pages fetched ({readable} readable).")
    print(f"Report:   {os.path.abspath(base + '.md')}")
    print(f"Raw data: {os.path.abspath(base + '.json')}")
    if getattr(opts, "open_report", False) and hasattr(os, "startfile"):
        try:
            os.startfile(base + ".md")
        except Exception as e:
            print(f"(could not open report: {e})")
    print("\n--- preview ---\n")
    print("\n".join(md.splitlines()[:60]))
    print("\n...")


def interactive(opts):
    print("Daily Research Agent")
    print("====================")
    print("Type a research question and press Enter.")
    print("I will search the web, read the top sources and save a cited briefing.")
    print('Type "exit" or leave blank to quit.\n')
    while True:
        try:
            question = input("\nPrompt> ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            break
        if not question or question.lower() in ("exit", "quit"):
            break
        try:
            run_research(question, opts)
        except Exception as e:
            print(f"Run failed: {e}")


def run_from_file(file_path, opts):
    with open(file_path, encoding="utf-8") as f:
        questions = [
            line.strip()
            for line in f
            if line.strip() and not line.strip().startswith("#")
        ]
    if not questions:
        print(f"No questions found in {file_path}.")
        return
    print(f"Running {len(questions)} research prompts from {file_path}.")
    for i, question in enumerate(questions, 1):
        print(f"\n=== Research {i}/{len(questions)} ===")
        try:
            run_research(question, opts)
        except Exception as e:
            print(f"Run failed: {e}")


def main():
    configure_stdio()
    load_env()
    parser = argparse.ArgumentParser(
        description="Autonomous web research: one prompt in, a sourced briefing out.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Examples:\n"
            '  python research_agent.py "tech company AI monetization strategies 2026"\n'
            "  python research_agent.py                      (interactive mode)\n"
            "  python research_agent.py --from-file questions.txt --open\n"
            '  python research_agent.py "prompt" --queries=6 --pages=8 --results=6\n\n'
            "Optional keys (environment or .env file next to this script):\n"
            "  OPENAI_API_KEY   enables AI-written briefing (any OpenAI-compatible API)\n"
            "  OPENAI_BASE_URL  default https://api.openai.com/v1\n"
            "  OPENAI_MODEL     default gpt-4o-mini\n"
            "  SERPER_API_KEY   use Google via serper.dev instead of DuckDuckGo\n"
        ),
    )
    parser.add_argument("prompt", nargs="*", help="research question (omit for interactive mode)")
    parser.add_argument("--queries", type=int, default=4, help="search queries (default 4)")
    parser.add_argument("--results", type=int, default=5, help="results per query (default 5)")
    parser.add_argument("--pages", type=int, default=6, help="pages to fetch and read (default 6)")
    parser.add_argument("--out", default="reports", help="output folder (default reports)")
    parser.add_argument("--delay", type=float, default=0.7, help="seconds between requests (default 0.7)")
    parser.add_argument("--timeout", type=int, default=20, help="per-request timeout seconds (default 20)")
    parser.add_argument(
        "--from-file",
        dest="from_file",
        help="text file with one research prompt per line (blank lines and # comments skipped)",
    )
    parser.add_argument(
        "--open",
        dest="open_report",
        action="store_true",
        help="open the finished report in the default app (Windows)",
    )
    args = parser.parse_args()

    if args.from_file:
        run_from_file(args.from_file, args)
        return
    question = " ".join(args.prompt).strip()
    if not question:
        interactive(args)
        return
    run_research(question, args)


if __name__ == "__main__":
    main()
