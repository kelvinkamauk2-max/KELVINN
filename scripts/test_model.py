#!/usr/bin/env python3
"""Make one tiny call to the writing model and report whether it can spend.

Used by .github/workflows/test-model.yml so "is the desk able to write prose?"
is one click instead of a whole daily run. Costs a fraction of a cent.

Environment: OPENAI_API_KEY (required), OPENAI_BASE_URL, OPENAI_MODEL (optional).
"""
import json
import os
import sys
import urllib.error
import urllib.request


def main():
    key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not key:
        print("No OPENAI_API_KEY secret is set.")
        return 1
    base = (os.environ.get("OPENAI_BASE_URL") or "https://api.openai.com/v1").strip().rstrip("/")
    model = (os.environ.get("OPENAI_MODEL") or "").strip() or "gpt-4o-mini"

    req = urllib.request.Request(
        base + "/chat/completions",
        data=json.dumps({
            "model": model,
            "max_tokens": 8,
            "messages": [{"role": "user", "content": "Reply with the single word: ready"}],
        }).encode("utf-8"),
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = json.loads(r.read())
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        if e.code == 429 and "insufficient_quota" in detail:
            print("::error title=No credits::OpenAI reports insufficient_quota. Add credits at "
                  "https://platform.openai.com/settings/organization/billing/ and run this again.")
        else:
            print("::error title=Model call failed::HTTP %s: %s" % (e.code, detail))
        return 1
    except Exception as e:
        print("::error title=Model call failed::%s" % e)
        return 1

    reply = ((body.get("choices") or [{}])[0].get("message") or {}).get("content", "").strip()
    print("OK: %s answered %r" % (model, reply))
    return 0


if __name__ == "__main__":
    sys.exit(main())
