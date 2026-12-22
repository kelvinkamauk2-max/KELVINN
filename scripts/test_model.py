#!/usr/bin/env python3
"""Check the writing provider, including the same Gemini fallback as the desk."""
import hashlib
import json
import os
import sys
import time
import socket
import urllib.error
import urllib.request


def main():
    key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not key:
        print("No OPENAI_API_KEY secret is set.")
        return 1
    base = (os.environ.get("OPENAI_BASE_URL") or "https://api.openai.com/v1").strip().rstrip("/")
    model = (os.environ.get("OPENAI_MODEL") or "").strip() or "gpt-4o-mini"
    is_gemini = "generativelanguage.googleapis.com" in base
    # Keep this identical to research-kit/research_agent.py's Gemini fallback.
    fallback = "gemini-flash-lite-latest" if is_gemini and model != "gemini-flash-lite-latest" else ""
    fingerprint = hashlib.sha256(key.encode("utf-8")).hexdigest()[:8]
    print("Endpoint %s, model %s, key fingerprint %s" % (base, model, fingerprint))

    def key_state():
        try:
            req = urllib.request.Request(base + "/models",
                                         headers={"Authorization": "Bearer " + key})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status, ""
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode("utf-8", "replace")[:200]
        except Exception as e:
            return 0, str(e)

    def visible_models():
        try:
            req = urllib.request.Request(base + "/models",
                                         headers={"Authorization": "Bearer " + key})
            with urllib.request.urlopen(req, timeout=20) as r:
                data = json.loads(r.read().decode("utf-8", "replace"))
            return [str(m.get("id") or "") for m in (data.get("data") or [])
                    if isinstance(m, dict) and m.get("id")][:25]
        except Exception:
            return []

    def ask(selected):
        req = urllib.request.Request(
            base + "/chat/completions",
            data=json.dumps({
                "model": selected,
                "max_tokens": 64,
                "messages": [{"role": "user", "content": "Reply with the single word: ready"}],
            }).encode("utf-8"),
            headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
        )
        # Gemini can occasionally take longer than the original 30-second test
        # window. Retry transient connection/read timeouts before declaring failure.
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=90) as r:
                    return json.loads(r.read())
            except urllib.error.HTTPError as e:
                # Retry temporary provider overloads before trying the Lite fallback.
                if e.code not in (429, 500, 502, 503, 504, 529) or attempt == 2:
                    raise
                detail = e.read().decode("utf-8", "replace")[:300]
                if e.code == 429 and ("insufficient_quota" in detail.lower()
                                      or "exceeded your current quota" in detail.lower()):
                    raise
                wait = (8, 20)[attempt]
                print("Provider returned HTTP %s; retrying in %d seconds (attempt %d of 3)." %
                      (e.code, wait, attempt + 2), flush=True)
                time.sleep(wait)
            except (TimeoutError, socket.timeout, urllib.error.URLError) as e:
                reason = getattr(e, "reason", e)
                if not isinstance(reason, (TimeoutError, socket.timeout, OSError)):
                    raise
                if attempt == 2:
                    raise TimeoutError("provider request timed out after three 90-second attempts") from e
                wait = (5, 15)[attempt]
                print("Provider request timed out; retrying in %d seconds (attempt %d of 3)." %
                      (wait, attempt + 2), flush=True)
                time.sleep(wait)

    try:
        body = ask(model)
        used_model = model
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:500]
        model_unavailable = (
            e.code in (400, 404)
            and "model" in detail.lower()
            and any(word in detail.lower() for word in
                    ("no longer available", "not found", "not supported", "does not exist"))
        )
        transient_provider_error = e.code in (429, 500, 502, 503, 504, 529)
        if (model_unavailable or transient_provider_error) and fallback:
            reason = "temporarily overloaded" if transient_provider_error else "unavailable"
            print("Configured model is %s; checking the same fallback used by the daily desk: %s" %
                  (reason, fallback))
            try:
                body = ask(fallback)
                used_model = fallback
            except Exception as fallback_error:
                ks, kerr = key_state()
                print("Key check: /models answered %s%s" % (ks, (" — " + kerr) if kerr else ""))
                print("::error title=Gemini fallback unavailable::The configured model and daily-desk fallback both failed: %s" % fallback_error)
                return 1
        else:
            ks, kerr = key_state()
            print("Key check: /models answered %s%s" % (ks, (" — " + kerr) if kerr else ""))
            if e.code == 429 and "insufficient_quota" in detail:
                print("::error title=No API credits::The API key authenticates, but the provider reports insufficient quota. Check provider billing/limits.")
            elif e.code == 429:
                print("::error title=Rate limited::The provider returned HTTP 429. Wait and retry or use a model with a higher request limit. Detail: %s" % detail[:160])
            elif model_unavailable:
                ids = visible_models()
                print("::error title=Model not found::HTTP %s: %s. Models visible to this key: %s" %
                      (e.code, detail, ", ".join(ids) if ids else "not listed"))
            else:
                print("::error title=Model call failed::HTTP %s: %s" % (e.code, detail))
            return 1
    except (TimeoutError, socket.timeout, urllib.error.URLError) as e:
        if fallback and model != fallback:
            print("Primary model timed out; testing the daily desk fallback: %s" % fallback)
            try:
                body = ask(fallback)
                used_model = fallback
            except Exception as fallback_error:
                print("::error title=Provider timeout::Primary and fallback model requests timed out or failed. Last error: %s" % fallback_error)
                return 1
        else:
            print("::error title=Provider timeout::The provider did not answer after retries: %s" % e)
            return 1
    except Exception as e:
        print("::error title=Model call failed::%s" % e)
        return 1

    reply = ((body.get("choices") or [{}])[0].get("message") or {}).get("content", "").strip()
    print("OK: %s answered %r" % (used_model, reply))
    if used_model != model:
        print("The daily desk is configured to use this same fallback when the primary model is retired or unavailable.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
