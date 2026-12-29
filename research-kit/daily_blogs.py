#!/usr/bin/env python3
"""Research every distinct topic in research-kit/topics.txt and publish quality-gated blogs.

Preview without database writes:
    python research-kit/daily_blogs.py --dry-run

Publish only after the source, length, citation and claim-verification gate:
    python research-kit/daily_blogs.py --auto-publish

The daily-news workflow remains independent and unchanged.
"""
import argparse
import os
import re
import signal
import sys
import json
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from urllib.parse import quote
from zoneinfo import ZoneInfo
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE_DIR = HERE.parent
sys.path.insert(0, str(HERE))

import auto_writer  # noqa: E402
import auto_publish_gate as gate  # noqa: E402
import research_agent as ra  # noqa: E402
import submit_story as ss  # noqa: E402

DEFAULT_MAX_ARTICLES = 15  # fixed daily full-article target; quality gates may reduce the published count
MARKER = "IRONTEAL_AUTOBLOG_V1"
CATEGORIES = {
    "explore kenya": "Travel",
    "travel": "Travel",
    "tourism": "Travel",
    "destination": "Travel",
    "safari": "Travel",
    "health": "Health",
    "medicine": "Health",
    "renewable energy": "Business",
    "grid reliability": "Business",
    "climate": "World",
    "disaster": "World",
    "conflict": "World",
    "geopolit": "World",
    "football": "Football",
    "sport": "Football",
    "music": "Music",
    "arts": "Arts",
    "film": "Arts",
    "book": "Arts",
    "trade": "Business",
    "market": "Business",
    "interest rate": "Business",
    "oil price": "Business",
    "energy cost": "Business",
    "infrastructure": "Business",
    "earnings": "Business",
}
DEFAULT_CATEGORY = "Technology"


def category_for_topic(topic):
    value = str(topic or "").lower()
    for phrase, category in CATEGORIES.items():
        if phrase in value:
            return category
    return DEFAULT_CATEGORY


def select_topics(topics, state, count=0):
    """Rotate topics by age while reserving one daily slot for Kenya travel."""
    unique = list(dict.fromkeys(
        " ".join(str(topic).split()) for topic in topics if str(topic).strip()
    ))
    last = state.get("last") or {}
    configured_order = {topic: index for index, topic in enumerate(unique)}
    ordered = sorted(
        unique,
        key=lambda topic: (str(last.get(topic) or ""), configured_order[topic]),
    )
    if not count or count < 1:
        return ordered
    travel = [topic for topic in ordered if topic.lower().startswith("explore kenya:")]
    if not travel:
        return ordered[:count]
    daily_destination = travel[0]
    remaining = [topic for topic in ordered if topic != daily_destination]
    return [daily_destination] + remaining[:max(0, count - 1)]


def nairobi_window():
    now = datetime.now(ZoneInfo("Africa/Nairobi"))
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    end = start + timedelta(days=1)
    return (start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            end.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            start.date().isoformat())


def topic_from_marker(note):
    match = re.search(r"(?:^|\| )topic=(.*?) \|", str(note or ""))
    return match.group(1).strip() if match else ""


TITLE_TOPIC_HINTS = (
    ("global trade and tariffs shape supply chains", "global trade tariffs and supply chains"),
    ("central bank interest rate decisions diverge", "central bank interest rate decisions and global markets"),
    ("african trade and infrastructure face cross-border hurdles", "African infrastructure and cross-border trade"),
    ("media and publishing economics shift", "media and publishing economics in the AI era"),
    ("escalating energy costs strain consumers", "oil prices and energy costs for consumers"),
    ("global extreme weather drives disaster response", "climate-driven disasters and disaster response"),
    ("ai monetization strategies at big tech companies", "AI monetization strategies at big tech companies"),
    ("big tech ai spending pressures cash flows", "tech earnings and AI capital spending"),
    ("big tech faces revenue reckoning as ai capital spending", "tech earnings and AI capital spending"),
    ("enterprise ai agent investments surge", "AI agents in business workflows"),
    ("specialty therapies and utilization surges", "health systems and the cost of medicines"),
    ("enterprise ai stumbles on oversight costs", "enterprise AI adoption and ROI"),
)


def topic_from_title(title):
    normalized = " ".join(str(title or "").lower().split())
    for prefix, topic in TITLE_TOPIC_HINTS:
        if prefix in normalized:
            return topic
    return ""


def already_processed_topics(url, key, start, end):
    """Read today's AutoBlog rows so published topics are skipped and held drafts can be reworked safely."""
    query = (
        "stories?select=id,title,status,category,author_id,editor_note"
        "&created_at=gte." + quote(start, safe="") +
        "&created_at=lt." + quote(end, safe="") +
        "&editor_note=ilike.*" + MARKER + "*"
    )
    status, rows = ss.request(url, key, query)
    if status == 0 or status >= 400 or not isinstance(rows, list):
        raise RuntimeError("Could not verify today's AutoBlog submissions; stopping to prevent duplicates.")
    existing = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        topic = topic_from_marker(row.get("editor_note"))
        if topic:
            existing[topic] = row

    # Earlier publisher versions created today's long-form stories without the
    # AutoBlog marker. Match only known, explicit headline patterns so a retry
    # skips those stories instead of generating near-duplicate replacements.
    published_query = (
        "stories?select=id,title,status,category,author_id,editor_note,published_at"
        "&status=eq.published"
        "&published_at=gte." + quote(start, safe="") +
        "&published_at=lt." + quote(end, safe="")
    )
    published_status, published_rows = ss.request(url, key, published_query)
    if published_status == 0 or published_status >= 400 or not isinstance(published_rows, list):
        raise RuntimeError("Could not verify today's published stories; stopping to prevent duplicate articles.")
    for row in published_rows:
        if not isinstance(row, dict):
            continue
        topic = topic_from_marker(row.get("editor_note")) or topic_from_title(row.get("title"))
        if topic and topic not in existing:
            row["_topic_inferred_from_title"] = not bool(topic_from_marker(row.get("editor_note")))
            existing[topic] = row
    return existing


def preserve_existing_title(path, title):
    """Keep a held AutoBlog row's exact headline when refreshing its body."""
    if not path or not title:
        return path
    source = Path(path)
    raw = source.read_text(encoding="utf-8")
    updated, count = re.subn(r"(?m)^#\s+.+$", "# " + str(title).strip(), raw, count=1)
    if count:
        source.write_text(updated, encoding="utf-8")
    return str(source)


def marker_note(day, topic, gate_result):
    if gate_result.get("passed"):
        quality = "%s words; %s independent sources; %s supported claims" % (
            gate_result.get("word_count", 0),
            gate_result.get("source_count", 0),
            gate_result.get("supported_claims", 0),
        )
        disposition = "quality gate passed and auto-published"
    else:
        quality = "; ".join(gate_result.get("reasons") or ["quality gate not passed"])
        disposition = "held for editorial review"
    return "%s | date=%s | topic=%s | %s | %s" % (
        MARKER, day, topic, disposition, quality
    )



class TopicDeadlineExceeded(BaseException):
    """Raised when one AutoBlog topic exceeds its bounded execution window."""


@contextmanager
def topic_deadline(seconds):
    """Bound one topic on the Ubuntu Actions runner; preserve any prior alarm."""
    if seconds <= 0 or not hasattr(signal, "setitimer") or not hasattr(signal, "ITIMER_REAL"):
        yield
        return
    previous_handler = signal.getsignal(signal.SIGALRM)

    def expired(_signum, _frame):
        raise TopicDeadlineExceeded("topic exceeded %d-second deadline" % seconds)

    previous_timer = signal.getitimer(signal.ITIMER_REAL)
    signal.signal(signal.SIGALRM, expired)
    signal.setitimer(signal.ITIMER_REAL, seconds)
    started = time.monotonic()
    try:
        yield
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, previous_handler)
        if previous_timer[0] > 0:
            remaining = max(0.001, previous_timer[0] - (time.monotonic() - started))
            signal.setitimer(signal.ITIMER_REAL, remaining, previous_timer[1])


def save_progress(path, payload):
    """Atomically persist a runner-local checkpoint; never write progress to Supabase."""
    if not path:
        return
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(target.name + ".tmp")
    temporary.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(str(temporary), str(target))


def save_cover_targets(path, targets):
    """Atomically checkpoint successfully submitted story keys for cover recovery."""
    if not path:
        return
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(target.name + ".tmp")
    temporary.write_text("\n".join(sorted(set(targets))) + ("\n" if targets else ""), encoding="utf-8")
    os.replace(str(temporary), str(target))


def run(args):
    ra.configure_stdio()
    ra.load_env()

    topics = auto_writer.load_beats()
    if not topics or not any(str(topic).strip() for topic in topics):
        raise SystemExit("AutoBlog requires at least one topic in research-kit/topics.txt.")

    cfg = ra.llm_config() if hasattr(ra, "llm_config") else None
    if not cfg:
        raise SystemExit("Writing provider unavailable; no AutoBlog articles were generated.")

    author = auto_writer.load_author()
    state = auto_writer.load_state()
    state.setdefault("last", {})
    ordered_topics = select_topics(topics, state, args.max_articles)

    out_dir = str(HERE / "articles")
    url, key = ss.credentials(str(SITE_DIR))
    author_id = ""
    existing_by_topic = {}
    start, end, day = nairobi_window()

    if args.auto_publish and not args.dry_run:
        if not url or not key:
            raise SystemExit("AutoBlog publication requires SUPABASE_URL and SUPABASE_SERVICE_KEY.")
        author_id = ss.admin_id(url, key)
        if not author_id:
            raise SystemExit("No admin profile found; AutoBlog publication stopped.")
        existing_by_topic = already_processed_topics(url, key, start, end)

    locked_topics = {
        topic for topic, row in existing_by_topic.items()
        if str(row.get("status") or "").lower() != "submitted"
    }
    revisiting = sum(
        1 for topic, row in existing_by_topic.items()
        if str(row.get("status") or "").lower() == "submitted"
    )
    selected = [topic for topic in ordered_topics if topic not in locked_topics]
    if locked_topics:
        print("Skipping %d topic(s) already published or in a non-editable editorial state." % len(locked_topics))
    if revisiting:
        print("Reworking %d existing submitted draft(s); a draft will be promoted only if it passes the unchanged quality gate." % revisiting)
    inferred = sum(1 for row in existing_by_topic.values() if row.get("_topic_inferred_from_title"))
    if inferred:
        print("Skipping %d already-published topic(s) identified by exact headline matching to prevent duplicates." % inferred)
    held_but_published = [
        topic for topic, row in existing_by_topic.items()
        if str(row.get("status") or "").lower() == "published"
        and "held for editorial review" in str(row.get("editor_note") or "").lower()
    ]
    if held_but_published:
        print("EDITORIAL WARNING: %d already-published story row(s) still carry a prior quality-hold note; they are not being silently rewritten or unpublished." % len(held_but_published))


    print("IronTeal AutoBlog · %s · %s" % (day, author))
    print("Selected %d distinct topic(s): %s" % (len(selected), " | ".join(selected) or "none"))
    print("Configured topic count: %d | per-run cap: %s" % (len(set(topics)), args.max_articles or "all"))
    print("Per-topic deadline: %d seconds" % args.topic_timeout, flush=True)
    progress_path = args.progress_file or os.environ.get("AUTOBLOG_PROGRESS_FILE", "").strip()
    progress = {
        "date": day,
        "started_at": datetime.now(timezone.utc).isoformat(),
        "selected_topics": selected,
        "topic_states": {},
        "published": 0,
        "held": 0,
        "skipped": 0,
        "failed": 0,
    }
    save_progress(progress_path, progress)
    if args.dry_run:
        print("DRY RUN: drafts will be generated locally; no Supabase records will be changed.")

    generated = published = held = skipped = failed = 0
    cover_targets = set()
    target_file = os.environ.get("AUTOBLOG_COVER_TARGETS_FILE", "").strip()
    # Create an empty checkpoint up front, then update it after each successful
    # submission so a later timeout still leaves every completed story eligible
    # for the cover-assignment stage.
    save_cover_targets(target_file, cover_targets)
    for topic in selected:
        progress["topic_states"][topic] = {"status": "running", "started_at": datetime.now(timezone.utc).isoformat()}
        save_progress(progress_path, progress)
        print("PROGRESS: topic %d/%d started — %s" % (len(progress["topic_states"]), len(selected), topic), flush=True)
        try:
            with topic_deadline(args.topic_timeout):
                existing = existing_by_topic.get(topic)
                if topic in locked_topics:
                    print("SKIP locked topic already processed today: " + topic)
                    skipped += 1
                    continue

                opts = argparse.Namespace(
                    topic=topic,
                    angle=None,
                    out=out_dir,
                    queries=args.queries,
                    results=args.results,
                    pages=args.pages,
                    delay=args.delay,
                    timeout=args.timeout,
                )
                print("\nAutoBlog topic: " + topic)
                path = None
                for attempt in range(1, args.retries + 2):
                    try:
                        path = auto_writer.produce_one(opts, cfg, author)
                        if path:
                            break
                        print("No readable sources for %s (attempt %d)." % (topic, attempt))
                    except TopicDeadlineExceeded:
                        raise
                    except Exception as exc:
                        print("GENERATION RETRY: %s (attempt %d) — %s" % (topic, attempt, exc))
                if not path:
                    print("GENERATION FAILED after retries: " + topic)
                    failed += 1
                    progress["topic_states"][topic] = {"status": "failed", "stage": "generation"}
                    continue

                generated += 1
                if existing and str(existing.get("status") or "").lower() == "submitted":
                    path = preserve_existing_title(path, existing.get("title") or "")
                try:
                    result = gate.evaluate(path)
                    for quality_attempt in range(args.quality_retries):
                        if result["passed"]:
                            break
                        print("QUALITY REWORK: %s failed the gate; generating a fresh sourced draft (attempt %d of %d)." %
                              (topic, quality_attempt + 1, args.quality_retries))
                        retry_path = auto_writer.produce_one(opts, cfg, author)
                        if not retry_path:
                            print("QUALITY REWORK: no replacement draft was produced for " + topic)
                            break
                        path = retry_path
                        if existing and str(existing.get("status") or "").lower() == "submitted":
                            path = preserve_existing_title(path, existing.get("title") or "")
                        result = gate.evaluate(path)
                except TopicDeadlineExceeded:
                    raise
                except Exception as exc:
                    print("QUALITY GATE ERROR — held from publication: %s — %s" % (topic, exc))
                    failed += 1
                    progress["topic_states"][topic] = {"status": "failed", "stage": "quality_gate", "detail": str(exc)[:300]}
                    continue
                if args.dry_run:
                    print("PREVIEW: %s | quality gate %s | %s" % (
                        Path(path).name, "PASS" if result["passed"] else "HOLD",
                        "; ".join(result["reasons"]) or "all checks passed"))
                    progress["topic_states"][topic] = {"status": "previewed", "draft_key": Path(path).stem}
                    continue

                publish_now = bool(args.auto_publish and result["passed"])
                if not result["passed"]:
                    print("QUALITY GATE HOLD — editorial review required: " + "; ".join(result["reasons"]))
                # Persist the exact source draft identity with the story. Cover assignment
                # uses this stable key instead of relying on mutable editorial headlines.
                draft_key = Path(path).stem
                note = marker_note(day, topic, result) + " | draft_key=" + draft_key
                try:
                    ok, message = ss.submit_file(
                        url, key, author_id, path, category_for_topic(topic),
                        publish=publish_now, editor_note=note
                    )
                except TopicDeadlineExceeded:
                    raise
                except Exception as exc:
                    print("SUBMISSION ERROR — continuing to next topic: %s — %s" % (topic, exc))
                    failed += 1
                    progress["topic_states"][topic] = {"status": "failed", "stage": "submission", "detail": str(exc)[:300]}
                    continue
                print(message)
                if ok:
                    cover_targets.add(Path(path).stem)
                    save_cover_targets(target_file, cover_targets)
                    if publish_now:
                        published += 1
                        progress["topic_states"][topic] = {"status": "published", "story_draft_key": draft_key}
                    else:
                        held += 1
                        progress["topic_states"][topic] = {"status": "held", "story_draft_key": draft_key}
                else:
                    failed += 1
                    progress["topic_states"][topic] = {"status": "failed", "stage": "submission_result", "detail": str(message)[:300]}

        except TopicDeadlineExceeded as exc:
            print("TOPIC TIMEOUT: %s — %s; continuing with the next topic." % (topic, exc), flush=True)
            failed += 1
            progress["topic_states"][topic] = {"status": "timed_out", "detail": str(exc)}
        finally:
            if progress["topic_states"].get(topic, {}).get("status") == "running":
                progress["topic_states"][topic] = {"status": "processed"}
            progress.update({"published": published, "held": held, "skipped": skipped, "failed": failed})
            progress["updated_at"] = datetime.now(timezone.utc).isoformat()
            save_progress(progress_path, progress)
            print("PROGRESS: checkpoint saved after topic — %s" % topic, flush=True)

    save_cover_targets(target_file, cover_targets)
    print("Cover target list saved: %d successfully submitted AutoBlog article(s)." % len(cover_targets))

    progress["finished_at"] = datetime.now(timezone.utc).isoformat()
    progress["final_status"] = "completed_with_failures" if failed else "completed"
    progress.update({"published": published, "held": held, "skipped": skipped, "failed": failed})
    save_progress(progress_path, progress)
    print("\nAutoBlog summary: %d generated; %d published; %d held/queued; %d already processed; %d failed." % (
        generated, published, held, skipped, failed))
    if args.auto_publish and not args.dry_run and published < len(selected):
        print("NOTE: %d of %d selected topics were published; failed/held items remain visible in the run log. Quality gates were not relaxed." % (published, len(selected)))
    return 1 if failed else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true",
                        help="generate previews for all selected topics without writing to Supabase")
    parser.add_argument("--auto-publish", action="store_true",
                        help="publish every selected article that passes the existing fail-closed quality gate")
    parser.add_argument("--max-articles", type=int, default=DEFAULT_MAX_ARTICLES,
                        help="maximum topics to process; 0 (default) processes every distinct topic")
    parser.add_argument("--retries", type=int, default=2,
                        help="additional generation attempts per topic (default 2)")
    parser.add_argument("--quality-retries", type=int, default=1,
                        help="fresh generation attempts for drafts that fail the unchanged quality gate (default 1)")
    parser.add_argument("--topic-timeout", type=int, default=900,
                        help="hard per-topic deadline in seconds on POSIX runners (default 900)")
    parser.add_argument("--progress-file", default=os.environ.get("AUTOBLOG_PROGRESS_FILE", ""),
                        help="runner-local JSON checkpoint path; no database writes")
    parser.add_argument("--queries", type=int, default=4)
    parser.add_argument("--results", type=int, default=5)
    parser.add_argument("--pages", type=int, default=8)
    parser.add_argument("--delay", type=float, default=0.7)
    parser.add_argument("--timeout", type=int, default=20)
    args = parser.parse_args()
    if args.max_articles < 0 or args.retries < 0 or args.quality_retries < 0:
        parser.error("--max-articles, --retries and --quality-retries must be zero or greater")
    if args.topic_timeout < 1:
        parser.error("--topic-timeout must be at least one second")
    if not args.dry_run and not args.auto_publish:
        parser.error("choose --dry-run or --auto-publish")
    return run(args)


if __name__ == "__main__":
    sys.exit(main())
