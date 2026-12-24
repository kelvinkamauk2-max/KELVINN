#!/usr/bin/env python3
"""Summarize sanitized provider telemetry as GitHub Actions Markdown."""
import argparse
import json
import os
from collections import defaultdict


def summarize(path):
    groups = defaultdict(list)
    if os.path.isfile(path):
        with open(path, encoding="utf-8") as stream:
            for line in stream:
                try:
                    item = json.loads(line)
                    if item.get("provider"):
                        groups[item["provider"]].append(item)
                except (ValueError, TypeError):
                    continue
    rows = []
    for name in sorted(groups):
        events = groups[name]
        statuses = [e.get("status") for e in events if e.get("status") is not None]
        quotas = {}
        for event in events:
            for key, value in (event.get("quota_headers") or {}).items():
                if "remaining" in key or key == "retry-after":
                    quotas[key] = value
        if any(s == 429 for s in statuses):
            state = "RATE LIMITED (HTTP 429)"
        elif any(s in (401, 403) for s in statuses):
            state = "AUTHENTICATION / PERMISSION ERROR"
        elif any(s is not None and s >= 500 for s in statuses) or any(e.get("error") for e in events):
            state = "DEGRADED / REQUEST ERRORS"
        elif statuses and all(200 <= s < 300 for s in statuses):
            state = "RESPONDING"
        elif statuses:
            state = "CHECK HTTP RESPONSES"
        else:
            state = "NO HTTP STATUS"
        rows.append({
            "provider": name, "requests_observed": len(events),
            "state": state, "last_status": statuses[-1] if statuses else None,
            "quota_visibility": "headers available" if quotas else "not exposed by observed responses",
            "quota": quotas,
        })
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--summary", default="")
    args = parser.parse_args()
    rows = summarize(args.input)
    lines = ["## Provider and API health", "",
             "Passive observations from requests already made; no quota-consuming probes.", ""]
    if not rows:
        lines += ["No provider API calls were observed in this run. Secrets may be unset,",
                  "or the relevant provider path may not have been used.", ""]
    else:
        for row in rows:
            quota = ", ".join(f"{k}: {v}" for k, v in row["quota"].items()) or "not reported"
            lines.append(
                f"- **{row['provider']}** — {row['state']}; "
                f"{row['requests_observed']} request(s); last HTTP: {row['last_status']}; "
                f"quota: {quota}."
            )
        lines.append("")
        lines.append("Quota figures are shown only when the provider returns rate-limit headers; "
                     "this report does not estimate remaining credits.")
    report = {"providers": rows}
    if args.summary:
        with open(args.summary, "w", encoding="utf-8") as stream:
            json.dump(report, stream, indent=2)
    output = os.environ.get("GITHUB_STEP_SUMMARY", "")
    if output:
        with open(output, "a", encoding="utf-8") as stream:
            stream.write("\\n".join(lines) + "\\n")
    else:
        print("\\n".join(lines))


if __name__ == "__main__":
    main()
