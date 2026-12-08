#!/usr/bin/env bash
# Installs Chromium's system libraries and poppler-utils on CI. Ubuntu's
# package mirror sometimes stalls, so each attempt is capped and retried.
# apt-get runs directly (not through `playwright install-deps`) so a time cap
# ends the real process, and apt waits for the dpkg lock instead of failing.
set -u
APT=(-o Acquire::Retries=3 -o Acquire::http::Timeout=20
  -o Acquire::https::Timeout=20 -o DPkg::Lock::Timeout=120)

# The packages Playwright would install, from its own dry run.
packages=$(npx playwright install-deps --dry-run chromium 2>/dev/null |
  grep -o -- '--no-install-recommends[^"]*' | head -1 |
  sed 's/--no-install-recommends//')

for attempt in 1 2 3; do
  if sudo timeout -k 10 150 apt-get "${APT[@]}" update -q &&
    sudo timeout -k 10 300 env DEBIAN_FRONTEND=noninteractive apt-get "${APT[@]}" \
      install -y -q --no-install-recommends $packages poppler-utils; then
    if [ -z "$packages" ]; then
      # Dry run gave no list (already installed or a format change): let
      # Playwright confirm or finish the job itself.
      timeout -k 10 300 npx playwright install-deps chromium || exit 1
    fi
    exit 0
  fi
  echo "System package install attempt $attempt failed; retrying." >&2
  sudo pkill -x apt-get 2>/dev/null || true
  sudo pkill -x dpkg 2>/dev/null || true
  sleep $((attempt * 5))
done
echo "System packages could not be installed after 3 attempts." >&2
exit 1
