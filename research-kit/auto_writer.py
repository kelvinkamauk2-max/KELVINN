#!/usr/bin/env python3
"""Daily article writer: rotates topics, researches, drafts with byline, fact-checks."""

import argparse
import csv
import json
import os
import re
import sys
import time
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import publish_site as ps  # noqa: E402
import research_agent as ra  # noqa: E402

DEFAULT_BEATS = [
    "AI monetization strategies at big tech companies",
    "enterprise AI adoption and ROI",
    "AI agents in business workflows",
    "AI adoption inside PR and communications agencies",
    "tech earnings and AI capital spending",
    "AI regulation and policy affecting technology firms",
    "media and publishing economics in the AI era",
    "marketing technology consolidation and agency economics",
]

ANGLES = [
    "latest statistics and hard data",
    "expert analysis and industry commentary",
    "case studies and real-world examples",
    "criticisms, limits and what is not working",
    "market and financial impact",
]

WRITER_PROMPT = """You are a staff journalist covering world affairs, business, technology, health, sport, music and the arts for a professional newsroom.

Topic: <<TOPIC>>
Angle: <<ANGLE>>
Author byline: <<AUTHOR>>

Using ONLY the numbered sources below, write a publishable news article in English, 750-900 words.

Requirements:
- Lead with the news: what happened, who is affected, when and where, and why it matters. No throat-clearing.
- Every factual sentence must end with an [n] citation to the source it came from.
- Use numbers exactly as they appear in the sources. Never round up, invent, or infer figures.
- Quote only if the exact words appear in the sources; attribute as "according to [source name]".
- If sources disagree, say so explicitly.
- No fabricated people, quotes, examples, or events.
- Structure: a first line '# <headline text>', then a '**Dek:**' line, then '## ' subheads and paragraphs. Write the headline itself after '#': never start it with a label like 'Headline:' or 'Title:'.
- Write flowing paragraphs only. No bullet points, numbered lists, tables or a "Highlights" section.
- Do not include a sources list at the end; it is appended automatically.
- Neutral, reportorial register. Avoid hype words ("revolutionary", "game-changing", "unprecedented").

Sources:

<<SOURCES>>"""

CHECKER_PROMPT = """You are a meticulous fact-checker. Given an article draft and its numbered sources, verify every factual claim.

Return STRICT JSON only, no prose, no markdown fences:
{
  "claims": [
    {"claim": "<short quote of the claim>", "status": "supported" or "unsupported", "source": <number or null>, "note": "<brief reason>"}
  ],
  "corrected_article": "<the full article markdown, with unsupported claims removed or softened, same format as the input>"
}

Rules:
- A claim is supported only if it is explicitly present in a source.
- Remove or soften every unsupported claim in corrected_article.
- Keep every [n] citation accurate against the sources below.
- Do not add new facts.

Article draft:

<<ARTICLE>>

Sources:

<<SOURCES>>"""

NUM_RE = re.compile(r"\d[\d,.]*\s?(?:%|percent|billion|million|trillion)?")


def load_author():
    path = os.path.join(HERE, "author.txt")
    if os.path.isfile(path):
        lines = [l.strip() for l in open(path, encoding="utf-8") if l.strip()]
        if lines:
            return lines[0]
    return "[Your Name]"


def load_beats():
    path = os.path.join(HERE, "topics.txt")
    if os.path.isfile(path):
        beats = [
            l.strip()
            for l in open(path, encoding="utf-8")
            if l.strip() and not l.strip().startswith("#")
        ]
        if beats:
            return beats
    return DEFAULT_BEATS


def load_state():
    path = os.path.join(HERE, "writer_state.json")
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"runs": 0, "last": {}}


def save_state(state):
    with open(os.path.join(HERE, "writer_state.json"), "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)


def pick_beat(state, beats):
    return min(beats, key=lambda b: state["last"].get(b, ""))


def pick_angle(state):
    return ANGLES[state["runs"] % len(ANGLES)]


def build_queries(topic, cfg, n):
    if str(topic or "").lower().startswith("explore kenya:"):
        destination = str(topic).split(":", 1)[1].strip()
        official = [
            f"site:kws.go.ke {destination} visitor information Kenya",
            f"site:tourkenya.go.ke {destination} tourism attractions",
            f"site:visitkenya.com {destination} travel guide",
            f"site:whc.unesco.org {destination} Kenya heritage",
            f"{destination} official access transport conservation visitor guidance Kenya",
        ]
        return official[:max(1, n)]
    if cfg:
        qs = ra.generate_queries(f"{topic} 2026", n, cfg)
        if qs:
            return qs
    base = [
        f"{topic} 2026",
        f"{topic} report analysis",
        f"{topic} statistics data",
        f"{topic} news",
    ]
    return base[: max(1, n)]


def gather_sources(topic, cfg, opts):
    serper = os.environ.get("SERPER_API_KEY", "").strip()
    queries = build_queries(topic, cfg, opts.queries)
    print("  queries: " + " | ".join(queries))
    hits, seen = [], set()
    for q in queries:
        try:
            for r in ra.search_web(q, opts.results, opts.timeout, serper):
                key = r["url"].split("#")[0]
                if key not in seen:
                    seen.add(key)
                    hits.append({**r, "query": q})
        except Exception as e:
            print(f"  search failed: {e}")
        time.sleep(opts.delay)

    skip = re.compile(
        r"\.(pdf|zip|mp4|mp3|png|jpe?g|gif|svg|docx?|xlsx?|pptx?)(\?|$)", re.I
    )
    sources, hosts = [], {}
    fetch_cap = max(opts.pages * 3, opts.pages + 4)
    fetches = 0
    for h in hits:
        readable = sum(1 for s in sources if len(s["text"]) >= 400)
        if readable >= opts.pages or fetches >= fetch_cap:
            break
        if skip.search(h["url"]) or ra.is_homepage(h["url"]) or ra.is_pr_wire(h["url"]):
            continue
        host = ra.host_of(h["url"])
        if hosts.get(host, 0) >= 2:
            continue
        hosts[host] = hosts.get(host, 0) + 1
        fetches += 1
        src = {
            "index": len(sources) + 1,
            "title": h["title"],
            "url": h["url"],
            "snippet": h["snippet"],
            "text": "",
            "error": None,
        }
        print(f"  fetch [{src['index']}] {h['url'][:95]}")
        try:
            page = ra.fetch_page(h["url"], opts.timeout)
            src["text"] = page["text"]
            if len(src["text"]) < 400:
                src["error"] = "little readable text"
        except Exception as e:
            src["error"] = str(e)[:200]
        sources.append(src)
        time.sleep(opts.delay)
    return queries, sources


def load_template(name, default):
    path = os.path.join(HERE, "prompts", name)
    if os.path.isfile(path):
        text = open(path, encoding="utf-8").read().strip()
        if text:
            return text
    return default


TRAVEL_WRITER_PROMPT = "You are IronTeal's Kenya travel and nature editor.\n\nTopic: <<TOPIC>>\nAngle: <<ANGLE>>\nAuthor byline: <<AUTHOR>>\n\nUsing ONLY the numbered sources below, write a useful, original Kenya destination guide in English, 800-1,000 words. The article body must be at least 750 words; if the sources cannot support that length, stop rather than pad or invent.\n\nRequirements:\n- Write for Kenyan residents, regional visitors and international travellers planning a responsible trip.\n- Create a specific, engaging headline that accurately names the destination and the experience. Do not use generic clickbait.\n- Every factual sentence must end with an [n] citation to a source that directly supports it.\n- Prioritize official visitor information from Kenya Wildlife Service, the National Tourism Service Portal, UNESCO, county authorities, museums, conservancies and credible local tourism organisations.\n- Explain what makes the destination distinctive, how to reach it, what visitors can do, how to plan a short visit, and how to travel responsibly.\n- Include practical advice only when the sources support it. Do not invent entry fees, opening hours, road conditions, safety guarantees, transport fares, accommodation availability or seasonal wildlife sightings.\n- Clearly distinguish official rules from general advice. Advise readers to confirm current fees, access, weather and park notices with the relevant authority before travelling.\n- Respect local communities, cultural protocols, wildlife distance rules and conservation requirements. Do not portray communities as attractions or promise wildlife encounters.\n- Never recommend approaching, feeding, touching or disturbing wildlife.\n- No fabricated quotes, operators, hotels, guides, personal experiences or endorsements.\n- Structure: '# <specific headline>', a '**Dek:**' line, then useful '## ' subheads. Use readable paragraphs and a concise practical closing section.\n- No bullet lists, tables or invented itinerary prices.\n- Do not include a sources list at the end; it is appended automatically.\n- At the end, add this exact clearly separated reader and business callout:\n  '### Support Kenyan travel reporting\n  Readers can support independent reporting at https://ironteal.pages.dev/#support. Kenyan tour operators, accommodation providers, guides, restaurants and transport businesses can enquire about clearly labelled sponsored features at https://ironteal.pages.dev/advertise. Paid placements do not influence editorial coverage.'\n- Keep all editorial claims neutral, accurate and source-grounded.\n\nSources:\n\n<<SOURCES>>"


def compose_article(cfg, author, topic, angle, sources):
    is_travel = str(topic or "").lower().startswith("explore kenya:")
    template = load_template(
        "travel-writer.txt" if is_travel else "writer.txt",
        TRAVEL_WRITER_PROMPT if is_travel else WRITER_PROMPT,
    )
    prompt = (
        template.replace("<<TOPIC>>", topic)
        .replace("<<ANGLE>>", angle)
        .replace("<<AUTHOR>>", author)
        .replace("<<SOURCES>>", ra.source_block(sources))
    )
    return ra.chat(cfg, [{"role": "user", "content": prompt}], timeout=300)


def run_checker(cfg, topic, article, sources):
    template = load_template("factchecker.txt", CHECKER_PROMPT)
    prompt = (
        template.replace("<<TOPIC>>", topic)
        .replace("<<ARTICLE>>", article)
        .replace("<<SOURCES>>", ra.source_block(sources))
    )
    raw = ra.chat(cfg, [{"role": "user", "content": prompt}], timeout=300, model=cfg.get("aux_model"))
    m = re.search(r"\{[\s\S]*\}", raw)
    if not m:
        return raw, None
    try:
        return raw, json.loads(m.group(0))
    except Exception:
        return raw, None


def numeric_factcheck(article, sources):
    body = "\n".join(l for l in article.splitlines() if not l.startswith("#"))
    corpus = " ".join(
        (s.get("text") or "") + " " + (s.get("snippet") or "") for s in sources
    )
    corpus_norm = re.sub(r"[,\s]+", "", corpus.lower())
    claims, seen = [], set()
    for m in NUM_RE.finditer(body):
        num = m.group(0).strip()
        token = re.sub(r"[,\s]+", "", num.lower())
        if len(token) < 2 or token in seen:
            continue
        seen.add(token)
        claims.append(
            {
                "claim": num,
                "status": "supported" if token in corpus_norm else "not found",
                "source": None,
                "note": "numeric match against source text" if token in corpus_norm else "number not found in sources",
            }
        )
    return claims


def add_byline(article, author, date_str):
    lines = article.splitlines()
    byline = f"*By {author} · {date_str}*"
    if lines and lines[0].startswith("# "):
        insert_at, scanned = 1, 0
        while insert_at < len(lines) and scanned < 3:
            if lines[insert_at].strip().startswith("**Dek:**"):
                insert_at += 1
                break
            if lines[insert_at].strip():
                break
            insert_at += 1
            scanned += 1
        lines[insert_at:insert_at] = ["", byline]
        return "\n".join(lines)
    return f"# {article_title(article)}\n\n{byline}\n\n{article}"


def article_title(article):
    m = re.search(r"^# (.+)$", article, re.M)
    return ps.clean_title(m.group(1)) if m else "Untitled draft"


def sources_markdown(sources):
    lines = []
    for s in sources:
        title = re.sub(r"[\[\]]", "", s["title"] or s["url"])
        if s.get("error"):
            extra = f" — _fetch issue: {s['error']}_"
        elif s.get("snippet"):
            extra = f" — {s['snippet']}"
        else:
            extra = ""
        lines.append(f"{s['index']}. [{title}]({s['url']}){extra}")
    return "\n".join(lines)


def titlecase(s):
    small = {"a", "an", "and", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "with"}
    words = []
    for i, w in enumerate(s.split()):
        lw = w.lower()
        if w.isupper() and len(w) <= 4:
            words.append(w)
        elif i == 0 or lw not in small:
            words.append(w.capitalize())
        else:
            words.append(lw)
    return " ".join(words)


def fallback_article(topic, angle, prompt, sources):
    body = ra.heuristic_briefing(prompt, sources)
    return f"# {titlecase(topic)}\n\n**Dek:** A sourced briefing on {angle}.\n\n{body}"


def write_article_file(
    opts, started, author, topic, angle, article, sources, queries, check_summary
):
    date_compact = started.strftime("%Y-%m-%d")
    slug = ra.slugify(topic)
    base = f"{date_compact}-{slug}"
    os.makedirs(opts.out, exist_ok=True)
    os.makedirs(os.path.join(HERE, "factcheck"), exist_ok=True)

    notes = (
        "\n---\n\n"
        f"*Drafting notes for {author} (delete before publishing):*\n\n"
        f"- Topic beat: {topic}\n"
        f"- Angle: {angle}\n"
        f"- Research queries: {' | '.join(queries)}\n"
        f"- Automated fact-check: {check_summary}\n"
        f"- Full check log: factcheck/{base}.json\n"
    )
    full = (
        article.rstrip()
        + "\n\n---\n\n### Sources\n\n"
        + sources_markdown(sources)
        + "\n"
        + notes
    )
    article_path = os.path.join(opts.out, base + ".md")
    with open(article_path, "w", encoding="utf-8") as f:
        f.write(full)
    return base, article_path


def append_log(started, topic, angle, words, check_summary, base):
    path = os.path.join(HERE, "article_log.csv")
    is_new = not os.path.exists(path)
    with open(path, "a", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        if is_new:
            w.writerow(
                ["date_time", "topic", "angle", "words", "fact_check", "article_md", "check_json"]
            )
        w.writerow(
            [
                started.strftime("%Y-%m-%d %H:%M:%S"),
                topic,
                angle,
                words,
                check_summary,
                base + ".md",
                f"factcheck/{base}.json",
            ]
        )


def produce_one(opts, cfg, author):
    state = load_state()
    beats = load_beats()
    topic = opts.topic or pick_beat(state, beats)
    angle = opts.angle or pick_angle(state)
    prompt = f"{topic} {angle}"
    started = datetime.now()

    print(f"\nArticle run: {topic}")
    print(f"  angle: {angle}")

    queries, sources = gather_sources(topic, cfg, opts)
    readable = [s for s in sources if len(s.get("text") or "") >= 400]
    if not readable:
        print("  no readable sources found; skipping this article.")
        return None

    print(f"  sources: {len(sources)} fetched, {len(readable)} readable")
    if cfg:
        try:
            article = compose_article(cfg, author, topic, angle, sources)
            if not article:
                raise RuntimeError("empty writer response")
        except Exception as e:
            print(f"  writer failed, falling back to extractive: {e}")
            article = fallback_article(topic, angle, prompt, sources)
    else:
        article = fallback_article(topic, angle, prompt, sources)

    check_raw, check = None, None
    if cfg:
        try:
            check_raw, check = run_checker(cfg, topic, article, sources)
        except Exception as e:
            print(f"  fact-check call failed: {e}")

    claims = []
    if check and isinstance(check.get("claims"), list):
        claims = check["claims"]
        corrected = check.get("corrected_article") or ""
        if corrected.strip().startswith("#"):
            article = corrected
    else:
        claims = numeric_factcheck(article, sources)

    supported = sum(1 for c in claims if c.get("status") == "supported")
    flagged = sum(1 for c in claims if c.get("status") != "supported")
    if claims and cfg:
        check_summary = f"{supported} supported, {flagged} flagged"
    elif claims:
        check_summary = f"numeric-only pass: {supported} matched, {flagged} not found (set OPENAI_API_KEY for claim-level checks)"
    elif cfg:
        check_summary = "no check output"
    else:
        check_summary = "no numeric claims found in draft"

    article = add_byline(article, author, started.strftime("%B %Y"))
    base, article_path = write_article_file(
        opts, started, author, topic, angle, article, sources, queries, check_summary
    )

    with open(os.path.join(HERE, "factcheck", base + ".json"), "w", encoding="utf-8") as f:
        json.dump(
            {
                "topic": topic,
                "angle": angle,
                "generated": started.isoformat(timespec="seconds"),
                "claims": claims,
                "raw_checker_output": check_raw,
            },
            f,
            ensure_ascii=False,
            indent=2,
        )

    words = len(re.findall(r"\w+", article))
    append_log(started, topic, angle, words, check_summary, base)

    state["last"][topic] = started.isoformat(timespec="seconds")
    state["runs"] = state.get("runs", 0) + 1
    save_state(state)

    print(f"  saved: {os.path.abspath(article_path)}")
    print(f"  fact-check: {check_summary}")
    return article_path


def main():
    ra.configure_stdio()
    ra.load_env()

    parser = argparse.ArgumentParser(
        description="Rotate topics, research, write a bylined article, and fact-check it.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Files it uses (edit freely):\n"
            "  author.txt          your byline name\n"
            "  topics.txt          beats to rotate through, one per line\n"
            "  prompts/writer.txt  article-writing instructions\n"
            "  prompts/factchecker.txt  fact-check instructions\n\n"
            "Examples:\n"
            "  python auto_writer.py\n"
            "  python auto_writer.py --count 2\n"
            '  python auto_writer.py --topic "AI in newsrooms" --angle "case studies"\n'
        ),
    )
    parser.add_argument("--count", type=int, default=1, help="articles to produce (default 1)")
    parser.add_argument("--queries", type=int, default=3, help="search queries per article (default 3)")
    parser.add_argument("--results", type=int, default=5, help="results per query (default 5)")
    parser.add_argument("--pages", type=int, default=6, help="pages to read per article (default 6)")
    parser.add_argument("--out", default="articles", help="article output folder (default articles)")
    parser.add_argument("--delay", type=float, default=0.7, help="seconds between requests (default 0.7)")
    parser.add_argument("--timeout", type=int, default=20, help="per-request timeout seconds (default 20)")
    parser.add_argument("--topic", help="override the rotating topic")
    parser.add_argument("--angle", help="override the rotating angle")
    args = parser.parse_args()

    cfg = ra.llm_config() if hasattr(ra, "llm_config") else None
    author = load_author()
    print(f"Auto article writer · byline: {author}")
    print(f"Synthesis: {cfg['model'] if cfg else 'extractive fallback (add OPENAI_API_KEY in .env for written articles)'}")

    produced = 0
    for _ in range(max(1, args.count)):
        try:
            result = produce_one(args, cfg, author)
            if result:
                produced += 1
        except Exception as e:
            print(f"Article run failed: {e}")
    print(f"\nDone: {produced} article(s) written this run.")


if __name__ == "__main__":
    main()
