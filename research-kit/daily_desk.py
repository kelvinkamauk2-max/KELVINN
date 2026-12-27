#!/usr/bin/env python3
"""Build a daily batch of full articles balanced across newsroom beats.

Runs right after fetch-news.js in the daily GitHub Action. It reads the
freshly refreshed news.json, selects distinct recent headlines across the
seven allowed beats, and works toward the configured full-article target.
Articles must pass the existing research, fact-checking and editorial quality
gate before automatic publication; held prose drafts go to editorial review,
and extractive fallback drafts are never published.

    python daily_desk.py --site-dir ..
    python daily_desk.py --site-dir .. --auto-publish
    python daily_desk.py --beats "World,Business,Technology,Health,Football"

Without SUPABASE_SERVICE_KEY the drafts are still written to articles/ (and
committed), they just are not queued or published.
"""
import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import auto_writer  # noqa: E402
import research_agent as ra  # noqa: E402
import submit_story as ss  # noqa: E402
import auto_publish_gate as gate  # noqa: E402


def nairobi_today():
    return datetime.now(ZoneInfo('Africa/Nairobi')).date()

# Must match the stories_category_check constraint in Supabase.
CATEGORIES = {"World", "Business", "Technology", "Football", "Music", "Arts", "Health"}
DEFAULT_BEATS = "World,Business,Technology,Health,Football,Music,Arts"
SEEN_FILE = "desk_seen.json"
SEEN_DAYS = 30
SUMMARY_MAX = 240
# Live blogs, rolling guides and listicles go stale within hours and cannot
# anchor an article.
SKIP_HEADLINE = re.compile(
    r"(?:^|\W)live(?:\W|$)|live updates|as it happened|guide to|what'?s on|"
    r"things to do|crossword|quiz|horoscope|weather|in pictures|photo gallery|"
    r"podcast|newsletter", re.I)


def load_items(site_dir):
    path = os.path.join(site_dir, "news.json")
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError) as e:
        print("Daily desk: could not read news.json (%s); nothing to write." % e)
        return []
    return [i for i in (data.get("items") or []) if isinstance(i, dict)]


def load_seen():
    try:
        with open(os.path.join(HERE, SEEN_FILE), encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_seen(seen):
    cutoff = (nairobi_today() - timedelta(days=SEEN_DAYS)).isoformat()
    pruned = {k: v for k, v in seen.items() if isinstance(v, str) and v >= cutoff}
    with open(os.path.join(HERE, SEEN_FILE), "w", encoding="utf-8") as f:
        json.dump(pruned, f, indent=2, sort_keys=True)
        f.write("\n")


def candidates(items, beat, seen, cutoff):
    picked, headlines = [], set()
    for it in items:
        headline = " ".join(str(it.get("headline") or "").split())
        if not headline or it.get("category") != beat:
            continue
        if headline in seen or headline in headlines or SKIP_HEADLINE.search(headline):
            continue
        if str(it.get("outlet") or "").strip().lower() == "ironteal":
            continue
        if str(it.get("link") or "").startswith("articles/"):
            continue
        if str(it.get("date") or "") < cutoff:
            continue
        headlines.add(headline)
        picked.append(dict(it, headline=headline))
    picked.sort(key=lambda x: (x.get("date", ""), len(x.get("summary") or "")), reverse=True)
    return picked


def angle_for(item):
    summary = " ".join(str(item.get("summary") or "").split())
    if len(summary) > SUMMARY_MAX:
        summary = summary[:SUMMARY_MAX].rsplit(" ", 1)[0].rstrip(".,;:") + "..."
    outlet = str(item.get("outlet") or "").strip()
    context = ("Reported by %s: %s " % (outlet, summary)) if summary else ""
    return (context + "Explain the background, the numbers behind it, "
            "and what happens next for a global audience.").strip()


def build_opts(args, topic, angle):
    return argparse.Namespace(
        topic=topic,
        angle=angle,
        out=args.out,
        queries=args.queries,
        results=args.results,
        pages=args.pages,
        delay=args.delay,
        timeout=args.timeout,
    )


def submit(url, key, author_id, path, beat, publish=False):
    try:
        return ss.submit_file(url, key, author_id, path, beat, publish=publish)
    except Exception as e:
        return False, "Research desk: could not submit the draft: %s" % e


def is_extractive(md):
    """auto_writer's keyless/quota fallback is a bullet list, not an article."""
    return "\n## Highlights\n" in md and "_Extractive summary." in md


def reserve_accepted_story(accepted, beat, covered, planned_count):
    """Advance the daily target only after a complete story is accepted by Supabase."""
    if not accepted:
        return planned_count
    covered[beat] = covered.get(beat, 0) + 1
    return planned_count + 1


def is_new_story_submission(ok, message):
    """Do not count an already-existing duplicate twice toward today's target."""
    return bool(ok and str(message).startswith((
        "Research desk: submitted ", "Research desk: published "
    )))


def beats_published_today(url, key):
    """Count today's published, submitted and editor-approved full articles by beat."""
    if not (url and key):
        raise RuntimeError("Supabase credentials are required to verify existing publications.")
    local_start = datetime.now(ZoneInfo("Africa/Nairobi")).replace(
        hour=0, minute=0, second=0, microsecond=0)
    local_end = local_start + timedelta(days=1)
    start = local_start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    end = local_end.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    headers = {"apikey": key,
               **({"Authorization": "Bearer " + key} if not key.startswith("sb_secret_") else {}),
               "Accept": "application/json"}
    queries = (
        ("status=eq.published", "published_at"),
        ("status=eq.submitted", "created_at"),
        ("status=eq.approved&scheduled_at=is.null", "created_at"),
        ("status=eq.approved", "scheduled_at"),
    )
    counts = {}
    for status_filter, date_field in queries:
        req = urllib.request.Request(
            url + "/rest/v1/stories?select=category&" + status_filter
            + "&" + date_field + "=gte." + urllib.parse.quote(start, safe="")
            + "&" + date_field + "=lt." + urllib.parse.quote(end, safe=""),
            headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                rows = json.loads(r.read().decode("utf-8"))
        except Exception as e:
            raise RuntimeError(
                "Daily desk: could not verify today's published/submitted/approved articles; "
                "automatic publication stopped (%s)." % e) from e
        for row in rows:
            if isinstance(row, dict) and row.get("category"):
                category = str(row["category"])
                counts[category] = counts.get(category, 0) + 1
    return counts

def run(args):
    ra.configure_stdio()
    ra.load_env()

    site_dir = os.path.abspath(args.site_dir)
    beats = [b.strip() for b in args.beats.split(",") if b.strip()]
    unknown = [b for b in beats if b not in CATEGORIES]
    if unknown:
        raise SystemExit("Unknown beat(s): %s. Choose from %s." %
                         (", ".join(unknown), ", ".join(sorted(CATEGORIES))))

    items = load_items(site_dir)
    if not items:
        return 0
    seen = load_seen()
    cutoff = (nairobi_today() - timedelta(days=max(0, args.max_age_days))).isoformat()

    cfg = ra.llm_config() if hasattr(ra, "llm_config") else None
    author = auto_writer.load_author()
    print("Daily desk: %d headlines, beats: %s" % (len(items), ", ".join(beats)))
    print("Synthesis: %s" % (cfg["model"] if cfg else "extractive fallback (OPENAI_API_KEY missing or unusable)"))

    url, key = ss.credentials(site_dir)
    author_id = ss.admin_id(url, key) if url and key else ""
    if not url or not key:
        if args.auto_publish:
            raise SystemExit("Automatic publication is blocked: SUPABASE_SERVICE_KEY or SUPABASE_URL is missing.")
        print("Daily desk: SUPABASE_SERVICE_KEY is not set; drafts will be written but not queued.")
    elif not author_id:
        if args.auto_publish:
            raise SystemExit("Automatic publication is blocked: no admin profile exists in Supabase.")
        print("Daily desk: no admin profile found; drafts will be written but not queued.")

    written = queued = extractive = published = held = submission_failures = 0
    try:
        covered = beats_published_today(url, key) if url and key else {}
    except RuntimeError as e:
        if args.auto_publish:
            raise SystemExit(str(e))
        print(str(e))
        covered = {}
    if covered:
        print("Already covered today: %s" % ", ".join(
            "%s=%d" % (name, count) for name, count in sorted(covered.items())))
    planned_count = sum(covered.values())
    exhausted = set()
    while planned_count < args.target:
        progress = False
        ordered_beats = sorted(enumerate(beats),
                               key=lambda pair: (covered.get(pair[1], 0), pair[0]))
        for _index, beat in ordered_beats:
            if planned_count >= args.target:
                break
            if beat in exhausted:
                continue
            pool = candidates(items, beat, seen, cutoff)
            if not pool:
                exhausted.add(beat)
                print("%s: no fresh unused headline today; moving to other beats." % beat)
                continue
            for item in pool[:max(1, args.attempts)]:
                progress = True
                seen[item["headline"]] = nairobi_today().isoformat()
                save_seen(seen)
                angle = angle_for(item)
                print("\n%s: %s" % (beat, item["headline"]))
                try:
                    path = auto_writer.produce_one(build_opts(args, item["headline"], angle), cfg, author)
                except Exception as e:
                    print("  write failed: %s" % e)
                    path = None
                if not path:
                    print("  no usable draft; trying another headline.")
                    continue
                written += 1
                with open(path, encoding="utf-8") as f:
                    raw = f.read()
                if is_extractive(raw):
                    extractive += 1
                    print("  extractive draft (writing model unavailable); held back, NOT published.")
                    continue

                publish_now = False
                accepted = False
                duplicate_confirmed = False
                if author_id:
                    gate_result = {"passed": False, "reasons": ["automatic publication disabled"]}
                    if args.auto_publish:
                        gate_result = gate.evaluate(path)
                        publish_now = gate_result["passed"]
                        if not publish_now:
                            held += 1
                            print("  QUALITY GATE: HOLD FOR EDITORIAL REVIEW — " + "; ".join(gate_result["reasons"]))
                        else:
                            print("  QUALITY GATE: PASS — %d words, %d independent sources, %d supported claims." % (
                                gate_result["word_count"], gate_result["source_count"], gate_result["supported_claims"]))
                    ok, msg = submit(url, key, author_id, path, beat, publish_now)
                    print("  " + msg)
                    if not ok:
                        # submit_story verifies exact-title duplicates before POST,
                        # so one immediate retry is safe after a transient failure.
                        print("  Submission not confirmed; retrying once safely.")
                        ok, msg = submit(url, key, author_id, path, beat, publish_now)
                        print("  " + msg)
                    if is_new_story_submission(ok, msg):
                        accepted = True
                        if publish_now:
                            published += 1
                        else:
                            queued += 1
                    elif ok:
                        duplicate_confirmed = True
                        print("  Existing story confirmed; it is not counted twice toward today's target.")
                else:
                    # Non-publishing desk mode counts local full-prose drafts.
                    accepted = not args.auto_publish
                if accepted:
                    planned_count = reserve_accepted_story(True, beat, covered, planned_count)
                    break
                if duplicate_confirmed:
                    continue
                submission_failures += 1
                print("  Submission remains unconfirmed; trying another headline.")
                planned_count = reserve_accepted_story(False, beat, covered, planned_count)
        if not progress:
            break

    if args.auto_publish:
        print("\nDaily desk: target %d; %d draft(s) written; %d published, %d sent to editorial review, %d extractive draft(s) held, %d failed submission(s)." % (
            args.target, written, published, queued, extractive, submission_failures))
    else:
        print("\nDaily desk: %d draft(s) written, %d queued for editorial review." % (written, queued))
    if extractive and not queued:
        print("WARNING: the writing model returned no prose today. Top up OpenAI billing at "
              "platform.openai.com -> Billing, or switch the model secrets to a free "
              "OpenAI-compatible provider (see EDITORIAL-SETUP.md section 17), then run again.")
    if submission_failures:
        return 1
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--site-dir", default=os.path.dirname(HERE))
    ap.add_argument("--beats", default=DEFAULT_BEATS)
    ap.add_argument("--target", type=int, default=15, help="full prose articles to publish or submit per Nairobi day")
    ap.add_argument("--auto-publish", action="store_true",
                    help="publish each prose draft immediately instead of queueing it for review")
    ap.add_argument("--queries", type=int, default=4, help="search queries per article (default 4)")
    ap.add_argument("--results", type=int, default=5, help="results per query (default 5)")
    ap.add_argument("--pages", type=int, default=8, help="pages to read per article (default 8)")
    ap.add_argument("--out", default="articles", help="article output folder (default articles)")
    ap.add_argument("--delay", type=float, default=0.7)
    ap.add_argument("--timeout", type=int, default=20)
    ap.add_argument("--max-age-days", type=int, default=2, help="only use headlines up to N days old (default 2)")
    ap.add_argument("--attempts", type=int, default=3, help="headlines to try per beat (default 3)")
    args = ap.parse_args()
    if args.target < 1:
        ap.error("--target must be at least 1")
    return run(args)


if __name__ == "__main__":
    sys.exit(main())
