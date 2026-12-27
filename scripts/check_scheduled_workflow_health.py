#!/usr/bin/env python3
"""Read-only verification that IronTeal's scheduled publishing workflows ran today."""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import date, datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


def local_run_date(run: dict, timezone_name: str) -> date | None:
    raw = run.get("created_at")
    if not raw:
        return None
    try:
        created = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        return created.astimezone(ZoneInfo(timezone_name)).date()
    except (TypeError, ValueError):
        return None


def evaluate_runs(runs: list[dict], workflow: str, expected_date: date,
                  timezone_name: str = "Africa/Nairobi") -> tuple[str, str]:
    candidates = [
        run for run in runs
        if run.get("event") == "schedule"
        and local_run_date(run, timezone_name) == expected_date
    ]
    if not candidates:
        return "FAIL", f"No scheduled run for {workflow} was recorded on {expected_date.isoformat()} ({timezone_name})."

    latest = max(candidates, key=lambda item: str(item.get("created_at", "")))
    run_id = latest.get("id", "unknown")
    status = latest.get("status", "unknown")
    conclusion = latest.get("conclusion") or "not concluded"
    url = latest.get("html_url", "")
    detail = f"{workflow} run {run_id}: {status} / {conclusion}"
    if url:
        detail += f" ({url})"
    if status != "completed":
        return "FAIL", detail + " — expected a completed scheduled run."
    if conclusion != "success":
        return "FAIL", detail + " — scheduled run did not succeed."
    return "PASS", detail


def fetch_workflow_runs(repository: str, workflow: str, token: str) -> list[dict]:
    endpoint = (
        f"https://api.github.com/repos/{repository}/actions/workflows/"
        f"{workflow}/runs?branch=main&event=schedule&per_page=30"
    )
    request = Request(endpoint, headers={
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "IronTeal-read-only-scheduled-workflow-health",
    })
    with urlopen(request, timeout=20) as response:
        payload = json.loads(response.read().decode("utf-8"))
    runs = payload.get("workflow_runs")
    if not isinstance(runs, list):
        raise ValueError(f"GitHub returned an invalid workflow-runs response for {workflow}.")
    return runs


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workflow", action="append", required=True,
                        help="Workflow filename to verify; may be supplied more than once.")
    parser.add_argument("--timezone", default="Africa/Nairobi")
    args = parser.parse_args()

    repository = os.environ.get("GITHUB_REPOSITORY", "")
    token = os.environ.get("GITHUB_TOKEN", "")
    if not repository or not token:
        print("FAIL: GITHUB_REPOSITORY and GITHUB_TOKEN are required.", file=sys.stderr)
        return 2

    today = datetime.now(ZoneInfo(args.timezone)).date()
    failed = False
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    summary_lines = ["## Scheduled publishing workflow health", "",
                     f"- Date checked: {today.isoformat()} ({args.timezone})"]
    for workflow in args.workflow:
        try:
            runs = fetch_workflow_runs(repository, workflow, token)
            status, detail = evaluate_runs(runs, workflow, today, args.timezone)
        except (HTTPError, URLError, TimeoutError, ValueError, json.JSONDecodeError) as exc:
            status, detail = "FAIL", f"Could not verify {workflow}: {exc}"
        print(f"{status}: {detail}")
        summary_lines.append(f"- **{status}** — {detail}")
        if status != "PASS":
            failed = True
            print(f"::error title=Scheduled workflow health::{detail}")
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as summary:
            summary.write("\n".join(summary_lines) + "\n")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
