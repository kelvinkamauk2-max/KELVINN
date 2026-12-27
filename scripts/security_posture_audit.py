#!/usr/bin/env python3
"""Read-only HTTPS/TLS and browser-security-header audit for public IronTeal pages."""

from __future__ import annotations

import argparse
import json
import socket
import ssl
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen


REQUIRED_HEADERS = {
    "strict-transport-security": "HSTS (HTTPS-only transport)",
    "content-security-policy": "Content Security Policy",
    "x-content-type-options": "MIME-sniffing protection",
    "referrer-policy": "Referrer policy",
    "permissions-policy": "Browser feature permissions",
}


def inspect_headers(headers) -> dict:
    normalized = {str(key).lower(): str(value).strip() for key, value in headers.items()}
    findings = []
    for key, label in REQUIRED_HEADERS.items():
        value = normalized.get(key, "")
        if not value:
            findings.append({"header": key, "label": label, "status": "missing"})
        else:
            findings.append({"header": key, "label": label, "status": "present", "value": value[:500]})

    csp = normalized.get("content-security-policy", "").lower()
    x_frame = normalized.get("x-frame-options", "").lower()
    frame_protected = "frame-ancestors" in csp or x_frame in {"deny", "sameorigin"}
    findings.append({
        "header": "frame-protection",
        "label": "Clickjacking protection",
        "status": "present" if frame_protected else "missing",
        "value": "CSP frame-ancestors or X-Frame-Options detected" if frame_protected else "",
    })

    hsts = normalized.get("strict-transport-security", "").lower()
    hsts_valid = any(
        part.strip().startswith("max-age=") and part.strip().split("=", 1)[1].isdigit()
        and int(part.strip().split("=", 1)[1]) > 0
        for part in hsts.split(";")
    )
    return {
        "findings": findings,
        "hsts_has_positive_max_age": hsts_valid,
        "header_count": sum(item["status"] == "present" for item in findings),
        "missing_count": sum(item["status"] == "missing" for item in findings),
    }


def inspect_certificate(hostname: str, port: int = 443, timeout: int = 15) -> dict:
    context = ssl.create_default_context()
    with socket.create_connection((hostname, port), timeout=timeout) as raw_socket:
        with context.wrap_socket(raw_socket, server_hostname=hostname) as tls_socket:
            cert = tls_socket.getpeercert()
            not_after = cert.get("notAfter")
            if not not_after:
                raise ssl.SSLError("Certificate expiry date was not supplied.")
            expiry = datetime.strptime(not_after, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=timezone.utc)
            remaining_days = (expiry - datetime.now(timezone.utc)).total_seconds() / 86400
            return {
                "verified": True,
                "tls_version": tls_socket.version(),
                "expires_utc": expiry.isoformat(),
                "days_until_expiry": round(remaining_days, 1),
                "status": "expired" if remaining_days <= 0 else "warning" if remaining_days < 30 else "valid",
            }


def inspect_url(label: str, url: str, timeout: int = 20) -> dict:
    parsed = urlparse(url)
    if parsed.scheme.lower() != "https" or not parsed.hostname:
        return {
            "label": label, "requested_url": url, "status": "fail",
            "error": "Only fully qualified HTTPS URLs are permitted.",
        }

    result = {
        "label": label,
        "requested_url": url,
        "status": "pass",
        "http_status": None,
        "final_url": None,
        "https_redirect_preserved": True,
    }
    try:
        request = Request(url, headers={"User-Agent": "IronTeal-ReadOnly-Security-Audit/1.0"}, method="GET")
        try:
            response = urlopen(request, timeout=timeout)
        except HTTPError as error:
            response = error
        with response:
            result["http_status"] = response.status
            result["final_url"] = response.geturl()
            result["https_redirect_preserved"] = urlparse(response.geturl()).scheme.lower() == "https"
            result["headers"] = inspect_headers(response.headers)
        if not 200 <= int(result["http_status"]) < 400:
            result["status"] = "fail"
            result["error"] = f"Public page returned HTTP {result['http_status']}."
        if not result["https_redirect_preserved"]:
            result["status"] = "fail"
            result["error"] = "The final redirect destination was not HTTPS."
        result["tls"] = inspect_certificate(parsed.hostname)
        if result["tls"]["status"] == "expired":
            result["status"] = "fail"
        elif result["tls"]["status"] == "warning" and result["status"] == "pass":
            result["status"] = "warning"
    except (URLError, OSError, TimeoutError, ssl.SSLError, ValueError) as error:
        result["status"] = "fail"
        result["error"] = f"{type(error).__name__}: {str(error)[:300]}"
    return result


def build_report(results: list[dict]) -> str:
    lines = [
        "# IronTeal public website security posture",
        "",
        "Read-only checks of public HTTPS pages. No forms were submitted, no accounts were accessed, and no settings or production data were changed.",
        "",
        "| Page | HTTP | TLS | Certificate expiry (days) | Headers present | Headers missing | Result |",
        "|---|---:|---|---:|---:|---:|---|",
    ]
    for item in results:
        tls = item.get("tls", {})
        headers = item.get("headers", {})
        lines.append(
            f"| {item['label']} | {item.get('http_status', '—')} | "
            f"{tls.get('tls_version', '—')} | {tls.get('days_until_expiry', '—')} | "
            f"{headers.get('header_count', '—')} | {headers.get('missing_count', '—')} | "
            f"{item['status'].upper()} |"
        )
    lines.extend(["", "## Header findings", ""])
    for item in results:
        lines.append(f"### {item['label']}")
        for finding in item.get("headers", {}).get("findings", []):
            value = f" — {finding['value']}" if finding.get("value") else ""
            lines.append(f"- {finding['status'].upper()}: {finding['label']}{value}")
        if item.get("error"):
            lines.append(f"- ERROR: {item['error']}")
        lines.append("")
    lines.extend([
        "## Interpretation",
        "",
        "- Missing headers are reported as review items, not automatically treated as exploitable vulnerabilities.",
        "- Header changes can affect login, embeds, analytics, images and third-party integrations. This audit deliberately does not apply changes.",
        "- A valid TLS handshake is checked using the runner's trusted certificate store. Certificate expiry under 30 days is a warning.",
        "- Lab checks cover only the listed public pages and do not replace a full application penetration test.",
        "",
    ])
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", action="append", required=True, metavar="LABEL=HTTPS_URL")
    parser.add_argument("--output-dir", type=Path, default=Path("security-posture-audit"))
    args = parser.parse_args()

    results = []
    for target in args.url:
        if "=" not in target:
            parser.error(f"Invalid --url value {target!r}; expected LABEL=HTTPS_URL.")
        label, url = target.split("=", 1)
        if not label.strip():
            parser.error("URL labels must not be empty.")
        result = inspect_url(label.strip(), url.strip())
        results.append(result)
        print(f"{result['status'].upper()}: {label.strip()} — HTTP {result.get('http_status', 'unknown')}")

    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "report.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    (args.output_dir / "SUMMARY.md").write_text(build_report(results), encoding="utf-8")

    failed = any(item["status"] == "fail" for item in results)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
