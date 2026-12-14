#!/usr/bin/env python3
"""Make one tiny call to the writing model and report whether it can spend.

Used by .github/workflows/test-model.yml so "is the desk able to write prose?"
is one click instead of a whole daily run. Works with any OpenAI-compatible
provider (OpenAI, Google Gemini, Groq, OpenRouter) named by the three secrets.

Environment: OPENAI_API_KEY (required), OPENAI_BASE_URL, OPENAI_MODEL (optional).
"""
import hashlib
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
    fingerprint = hashlib.sha256(key.encode("utf-8")).hexdigest()[:8]
    print("Endpoint %s, model %s, key fingerprint %s" % (base, model, fingerprint))

    def key_state():
        """Does the key authenticate at all? /models ignores quota, so a 200
        here with a 429 on chat means billing, not a broken secret."""
        try:
            req = urllib.request.Request(base + "/models?limit=1",
                                         headers={"Authorization": "Bearer " + key})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status, ""
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode("utf-8", "replace")[:200]
        except Exception as e:
            return 0, str(e)

    def visible_models():
        """Model ids the key can actually call, to catch typos in OPENAI_MODEL."""
        try:
            req = urllib.request.Request(base + "/models",
                                         headers={"Authorization": "Bearer " + key})
            with urllib.request.urlopen(req, timeout=20) as r:
                data = json.loads(r.read().decode("utf-8", "replace"))
            ids = [str(m.get("id") or "") for m in (data.get("data") or []) if isinstance(m, dict)]
            return [i for i in ids if i][:25]
        except Exception:
            return []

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
        ks, kerr = key_state()
        print("Key check: /models answered %s%s" % (ks, (" — " + kerr) if kerr else ""))
        if e.code == 429 and "insufficient_quota" in detail:
            if ks == 200:
                print("::error title=No API credits::The key itself is valid, but the "
                      "organisation behind it has no API credit balance. ChatGPT Plus/Pro "
                      "subscriptions do not fund the API. Fix: confirm platform.openai.com -> "
                      "Billing shows a credit balance, or point the three model secrets at a "
                      "free OpenAI-compatible provider (setup steps in EDITORIAL-SETUP.md "
                      "section 17), then re-run. Detail: %s" % detail[:120])
            else:
                print("::error title=Key rejected::The stored key does not authenticate "
                      "(%s). Regenerate it and update the OPENAI_API_KEY repository secret." % ks)
        elif e.code == 429:
            print("::error title=Rate limited::The provider answered HTTP 429 without a "
                  "billing flag, usually a free-tier requests-per-minute limit. Wait a "
                  "minute and re-run, or switch OPENAI_MODEL to a model with a higher "
                  "free limit. Detail: %s" % detail[:160])
        elif e.code in (400, 404) and ("model" in detail.lower() or "not found" in detail.lower()):
            ids = visible_models()
            hint = (" Models available to this key: " + ", ".join(ids) + ". Set the "
                    "OPENAI_MODEL repository secret to one of them.") if ids else (
                    " Check the OPENAI_MODEL secret; the provider's /models endpoint did "
                    "not list any models for this key.")
            print("::error title=Model not found::HTTP %s: %s.%s" % (e.code, detail, hint))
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
