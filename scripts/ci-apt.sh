#!/usr/bin/env bash
# Installs Chromium's system libraries and poppler-utils on CI. Ubuntu's
# package mirror sometimes stalls; cap each attempt and retry instead of
# letting one shard hang for the whole job timeout.
set -u
APT_OPTS=(-o Acquire::Retries=3 -o Acquire::http::Timeout=20 -o Acquire::https::Timeout=20)
for attempt in 1 2 3; do
  if sudo timeout 150 apt-get "${APT_OPTS[@]}" update -q &&
    timeout 300 npx playwright install-deps chromium &&
    sudo timeout 150 apt-get "${APT_OPTS[@]}" install -y -q poppler-utils; then
    exit 0
  fi
  echo "System package install attempt $attempt failed; retrying." >&2
  sleep $((attempt * 5))
done
echo "System packages could not be installed after 3 attempts." >&2
exit 1
