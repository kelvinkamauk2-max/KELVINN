#!/usr/bin/env bash
# Commit staged publishing output without overwriting newer main-branch work.
# Rebase local generated changes onto the latest main and retry normal pushes.
set -euo pipefail

message="${1:-Update published site output}"
if git diff --cached --quiet; then
  echo "No staged publishing changes."
  exit 0
fi

git config user.name "${GIT_COMMIT_NAME:-news-bot}"
git config user.email "${GIT_COMMIT_EMAIL:-news-bot@users.noreply.github.com}"
git commit -m "$message"

for attempt in 1 2 3 4; do
  echo "Safe publishing push attempt $attempt/4: fetching origin/main."
  if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
    git fetch --unshallow origin main
  else
    git fetch origin main
  fi
  if ! git rebase origin/main; then
    git rebase --abort || true
    echo "::error title=Publishing changes conflict::Generated output conflicts with newer main-branch changes. No force-push was attempted; regenerate from the latest main and retry."
    exit 1
  fi
  if git push origin HEAD:main; then
    echo "Publishing commit safely pushed to main."
    exit 0
  fi
  echo "main moved during push attempt $attempt; retrying after another fetch/rebase."
  sleep "$attempt"
done

echo "::error title=Publishing push could not be completed::main kept changing during four safe push attempts. No force-push was attempted."
exit 1
