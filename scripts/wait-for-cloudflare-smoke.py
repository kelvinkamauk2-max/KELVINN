#!/usr/bin/env python3
"""Poll the matching Cloudflare live-smoke run without failing on transient API errors."""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from typing import Callable, Sequence


def matching_run(runs: list[dict], commit_sha: str) -> dict | None:
    """Return the newest listed smoke run for the exact publishing commit."""
    return next((run for run in runs if run.get("headSha") == commit_sha), None)


def wait_for_smoke(
    commit_sha: str,
    attempts: int = 36,
    interval: float = 10,
    runner: Callable[..., object] | None = None,
    sleeper: Callable[[float], None] | None = None,
) -> int:
    """Return 0 only after the matching live smoke run completes successfully."""
    if not commit_sha.strip() or attempts < 1 or interval < 0:
        print("Invalid commit SHA or polling settings.", file=sys.stderr)
        return 2

    run_command = runner or subprocess.run
    sleep = sleeper or time.sleep
    command: Sequence[str] = (
        "gh", "run", "list",
        "--workflow", "cloudflare-live-smoke.yml",
        "--branch", "main",
        "--event", "workflow_dispatch",
        "--limit", "50",
        "--json", "databaseId,headSha,status,conclusion",
    )

    for attempt in range(1, attempts + 1):
        try:
            result = run_command(
                command, capture_output=True, text=True, check=False
            )
        except OSError:
            print(f"GitHub CLI unavailable on lookup {attempt}/{attempts}; retrying.")
            result = None

        if result is not None and getattr(result, "returncode", 1) == 0:
            try:
                runs = json.loads(getattr(result, "stdout", ""))
                if not isinstance(runs, list):
                    raise ValueError("Expected a JSON list of workflow runs.")
                run = matching_run(runs, commit_sha)
            except (json.JSONDecodeError, ValueError, TypeError):
                print(f"GitHub returned an unreadable run list on lookup {attempt}/{attempts}; retrying.")
                run = None

            if run:
                run_id = run.get("databaseId", "unknown")
                status = run.get("status", "unknown")
                conclusion = run.get("conclusion") or ""
                print(f"Cloudflare smoke run {run_id}: {status} / {conclusion or 'pending'}")
                if status == "completed":
                    if conclusion == "success":
                        print("Cloudflare live verification passed.")
                        return 0
                    print(
                        f"Cloudflare live verification failed: run {run_id} concluded "
                        f"{conclusion or 'without a conclusion'}.",
                        file=sys.stderr,
                    )
                    return 1
            else:
                print(f"Waiting for the smoke test for commit {commit_sha} ({attempt}/{attempts}).")
        else:
            print(f"GitHub Actions run lookup failed on attempt {attempt}/{attempts}; retrying.")

        if attempt < attempts:
            sleep(interval)

    print(
        f"Cloudflare live verification timed out: no successful smoke-test "
        f"conclusion was received for {commit_sha}.",
        file=sys.stderr,
    )
    return 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("commit_sha")
    parser.add_argument("--attempts", type=int, default=36)
    parser.add_argument("--interval", type=float, default=10)
    args = parser.parse_args()
    return wait_for_smoke(args.commit_sha, args.attempts, args.interval)


if __name__ == "__main__":
    raise SystemExit(main())
