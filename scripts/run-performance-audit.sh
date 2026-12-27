#!/usr/bin/env bash
set -euo pipefail

output_dir="${1:-performance-audit}"
mkdir -p "$output_dir"

# Lighthouse uses the Chromium binary installed by Playwright. No browser
# interaction is performed; these are read-only page-load measurements.
export CHROME_PATH
CHROME_PATH="$(node -e "process.stdout.write(require('playwright').chromium.executablePath())")"
export CHROME_PATH

targets=(
  "homepage|https://ironteal.pages.dev/"
  "newsroom|https://ironteal.pages.dev/newsroom.html"
  "advertising|https://ironteal.pages.dev/advertise.html"
)

for target in "${targets[@]}"; do
  slug="${target%%|*}"
  url="${target#*|}"
  echo "Running Lighthouse mobile audit: $slug ($url)"
  npx lighthouse "$url" \
    --only-categories=performance,accessibility,best-practices,seo \
    --output=json \
    --output-path="$output_dir/$slug.json" \
    --chrome-flags="--headless --no-sandbox --disable-dev-shm-usage" \
    --max-wait-for-load=45000 \
    --quiet
done
