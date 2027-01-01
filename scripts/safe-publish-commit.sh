#!/usr/bin/env bash
# Commit staged publishing output without overwriting newer main-branch work.
# Residual generator output is stashed while the committed output is rebased.
set -euo pipefail

message="${1:-Update published site output}"
if git diff --cached --quiet; then
  echo "No staged publishing changes."
  exit 0
fi

git config user.name "${GIT_COMMIT_NAME:-news-bot}"
git config user.email "${GIT_COMMIT_EMAIL:-news-bot@users.noreply.github.com}"
git commit -m "$message"

worktree_stash=""
restore_worktree() {
  if [ -n "$worktree_stash" ]; then
    echo "Restoring generated working-tree files from the temporary stash."
    if ! git stash pop "$worktree_stash"; then
      echo "::error title=Generated output restore needs attention::The publishing commit is safe, but residual generated files remain in the Git stash. No files were discarded."
      return 1
    fi
    worktree_stash=""
  fi
}
stash_residual_worktree() {
  if ! git diff --quiet || ! git diff --cached --quiet || [ -n "$(git ls-files --others --exclude-standard)" ]; then
    echo "Residual files before safe rebase:"
    git status --short
    before="$(git rev-parse -q --verify refs/stash 2>/dev/null || true)"
    git stash push --include-untracked -m "safe-publish-commit residual output"
    after="$(git rev-parse -q --verify refs/stash 2>/dev/null || true)"
    if [ -n "$after" ] && [ "$after" != "$before" ]; then
      worktree_stash="stash@{0}"
      echo "Temporarily isolated residual generated output while rebasing the publishing commit."
    fi
  fi
}
stash_residual_worktree
trap 'restore_worktree || true' EXIT

for attempt in 1 2 3 4; do
  echo "Safe publishing push attempt $attempt/4: fetching origin/main."
  if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
    git fetch --unshallow origin main
  else
    git fetch origin main
  fi
  if ! git rebase origin/main; then
    git rebase --abort || true
    restore_worktree || true
    echo "::error title=Publishing changes conflict::Generated output conflicts with newer main-branch changes. No force-push was attempted; regenerate from the latest main and retry."
    exit 1
  fi
  if git push origin HEAD:main; then
    restore_worktree
    echo "Publishing commit safely pushed to main."
    exit 0
  fi
  echo "main moved during push attempt $attempt; retrying after another fetch/rebase."
  sleep "$attempt"
done

restore_worktree || true
echo "::error title=Publishing push could not be completed::main kept changing during four safe push attempts. No force-push was attempted."
exit 1
