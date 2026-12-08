#!/usr/bin/env bash
# Installs Chromium's system libraries and poppler-utils on CI.
#
# GitHub's runners already have Chromium's libraries, so usually only the
# PDF tools are missing. Their .deb files are kept in the CI cache
# ($APT_DEBS) and installed offline; Ubuntu's mirror is only used on a cache
# miss or when something else is missing, capped and retried, with apt-get run
# directly so a cap ends the real process.
set -u
DEBS="${APT_DEBS:-$HOME/apt-debs}"
APT=(-o Acquire::Retries=3 -o Acquire::http::Timeout=20
  -o Acquire::https::Timeout=20 -o DPkg::Lock::Timeout=120)

chromium_ready() {
  npx playwright install-deps --dry-run chromium 2>/dev/null |
    grep -q "All system dependencies are installed"
}

# 1. Offline: cached PDF tools, and Chromium's libraries already present.
if ls "$DEBS"/*.deb >/dev/null 2>&1 &&
  sudo timeout -k 10 120 dpkg -i "$DEBS"/*.deb >/dev/null 2>&1 &&
  command -v pdftotext >/dev/null && chromium_ready; then
  echo "System packages ready from the CI cache."
  exit 0
fi

# 2. Online, capped and retried.
packages=$(npx playwright install-deps --dry-run chromium 2>/dev/null |
  grep -o -- '--no-install-recommends[^"]*' | head -1 |
  sed 's/--no-install-recommends//')
mkdir -p "$DEBS"
for attempt in 1 2 3; do
  if sudo timeout -k 10 150 apt-get "${APT[@]}" update -q &&
    sudo timeout -k 10 300 env DEBIAN_FRONTEND=noninteractive apt-get "${APT[@]}" \
      install -y -q --no-install-recommends $packages poppler-utils &&
    { [ -n "$packages" ] || chromium_ready ||
      timeout -k 10 300 npx playwright install-deps chromium; }; then
    # Keep the PDF tools' packages (poppler-utils and the poppler libraries
    # it needs) for the next run's offline install.
    pdf=$(apt-cache depends --recurse --no-recommends --no-suggests \
      --no-conflicts --no-breaks --no-replaces --no-enhances poppler-utils \
      2>/dev/null | grep -E '^[a-z0-9]' | grep -i poppler | sort -u | tr '\n' ' ')
    sudo timeout -k 10 120 apt-get "${APT[@]}" install -y -q --reinstall \
      --download-only -o Dir::Cache::archives="$DEBS" ${pdf:-poppler-utils} \
      >/dev/null 2>&1 || true
    sudo rm -rf "$DEBS/partial" "$DEBS/lock" 2>/dev/null || true
    sudo chown -R "$(id -u)" "$DEBS" 2>/dev/null || true
    exit 0
  fi
  echo "System package install attempt $attempt failed; retrying." >&2
  sudo pkill -x apt-get 2>/dev/null || true
  sudo pkill -x dpkg 2>/dev/null || true
  sleep $((attempt * 10))
done
echo "System packages could not be installed after 3 attempts." >&2
exit 1
