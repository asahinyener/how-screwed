#!/usr/bin/env bash
# Prewarm the research cache with ~10 demo cities by calling GET /api/report.
#
# Each uncached location runs live upstream lookups once (Open-Meteo elevation,
# historical weather and GloFAS flood APIs, plus WRI Aqueduct) and writes a report
# bundle to the server cache (30-day TTL). Revisits then return in milliseconds,
# protecting the shared free-tier quotas under public traffic.
#
# The app has no auth, only a per-IP /api rate limit (default 600 req/min;
# /api/health is exempt), so 10 paced requests are well within budget. By default
# this targets localhost; a non-local BASE_URL is refused unless ALLOW_REMOTE=1 is
# set, so you do not accidentally hammer a public deployment. Requests are paced
# DELAY_SECONDS apart (default 10s, so ~90s total for 10 cities) — far below
# Open-Meteo's 600 weighted calls/min free limit.
#
# Usage:
#   ./deploy/prewarm.sh
#   BASE_URL=http://127.0.0.1:8787 DELAY_SECONDS=10 ./deploy/prewarm.sh
#   ALLOW_REMOTE=1 BASE_URL=https://howcooked.example.org DELAY_SECONDS=15 ./deploy/prewarm.sh
#
# Environment overrides:
#   BASE_URL (http://127.0.0.1:8787), YEAR (2050), SCENARIO (ssp370),
#   DELAY_SECONDS (10), MAX_TIME (180 seconds per request)
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:8787}"
BASE_URL="${BASE_URL%/}"
DELAY_SECONDS="${DELAY_SECONDS:-10}"
YEAR="${YEAR:-2050}"
SCENARIO="${SCENARIO:-ssp370}"
MAX_TIME="${MAX_TIME:-180}"

case "$BASE_URL" in
  http://127.0.0.1:*|http://localhost:*|http://\[::1\]:*|http://127.0.0.1|http://localhost) ;;
  *)
    if [ "${ALLOW_REMOTE:-0}" != "1" ]; then
      echo "Refusing non-local BASE_URL (${BASE_URL}). Set ALLOW_REMOTE=1 to confirm paced requests against a remote host." >&2
      exit 1
    fi
    ;;
esac

command -v curl >/dev/null 2>&1 || {
  echo "curl is required." >&2
  exit 1
}

# name|lat|lon — diverse demo cities across continents/climate regimes.
CITIES=(
  "London|51.5074|-0.1278"
  "New York|40.7128|-74.0060"
  "Lagos|6.5244|3.3792"
  "Nairobi|-1.2921|36.8219"
  "Mumbai|19.0760|72.8777"
  "Delhi|28.6139|77.2090"
  "Sao Paulo|-23.5505|-46.6333"
  "Mexico City|19.4326|-99.1332"
  "Tokyo|35.6762|139.6503"
  "Sydney|-33.8688|151.2093"
)

echo "Checking ${BASE_URL}/api/health ..."
if ! curl -fsS --max-time 15 "${BASE_URL}/api/health" >/dev/null; then
  echo "Health check failed. Start the app first (e.g. docker compose up -d) and retry." >&2
  exit 1
fi

failures=0
count=${#CITIES[@]}
for i in "${!CITIES[@]}"; do
  IFS='|' read -r name lat lon <<< "${CITIES[$i]}"
  body="$(mktemp)"
  meta="000 0"
  # --get with --data-urlencode safely encodes names (e.g. spaces) and coordinates.
  if meta="$(curl -sS --max-time "$MAX_TIME" -o "$body" -w '%{http_code} %{time_total}' \
    --get \
    --data-urlencode "lat=${lat}" \
    --data-urlencode "lon=${lon}" \
    --data-urlencode "name=${name}" \
    --data-urlencode "year=${YEAR}" \
    --data-urlencode "scenario=${SCENARIO}" \
    "${BASE_URL}/api/report" 2>/dev/null)"; then
    status="${meta%% *}"
    secs="${meta##* }"
  else
    status="000"
    secs="?"
  fi

  cached="unknown"
  if command -v node >/dev/null 2>&1; then
    cached="$(node -e "try{const j=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write(String(Boolean(j.cached)))}catch{process.stdout.write('unknown')}" "$body" 2>/dev/null || true)"
  fi
  rm -f "$body"

  printf '[%d/%d] %-12s (%s, %s) ... ' "$((i + 1))" "$count" "$name" "$lat" "$lon"
  if [ "$status" = "200" ]; then
    echo "ok (HTTP 200, cached=${cached}, ${secs}s)"
  else
    echo "FAILED (HTTP ${status}, ${secs}s)"
    failures=$((failures + 1))
  fi

  if [ "$i" -lt $((count - 1)) ]; then
    sleep "$DELAY_SECONDS"
  fi
done

if [ "$failures" -gt 0 ]; then
  echo "Finished with ${failures} failed request(s). Re-run after fixing the server/upstream errors." >&2
  exit 1
fi

echo "Done: ${count} demo cities warmed. Re-running should show cached=true and fast responses."
