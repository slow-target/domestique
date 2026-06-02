#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${BASE_URL:-https://api.problemsolver.co.uk}"
ENVIRONMENT="${ENVIRONMENT:-dev}"
CURL_TIMEOUT_SECONDS="${CURL_TIMEOUT_SECONDS:-20}"

# Usage:
#   scripts/check-health-about.sh
#   BASE_URL=https://api.example.com ENVIRONMENT=dev scripts/check-health-about.sh
#   scripts/check-health-about.sh
#   scripts/check-health-about.sh prod
if [[ "$#" -gt 1 ]]; then
  echo "Usage: $0 [dev|prod]"
  exit 2
fi

if [[ "$#" -eq 1 ]]; then
  ENVIRONMENT="$1"
fi

request() {
  local url="$1"
  local body_file headers_file status_line

  body_file="$(mktemp)"
  headers_file="$(mktemp)"

  if ! curl -sS --max-time "$CURL_TIMEOUT_SECONDS" -D "$headers_file" "$url" -o "$body_file"; then
    echo "URL: $url"
    echo "STATUS: request failed"
    echo "BODY:"
    cat "$body_file" || true
    echo
    rm -f "$body_file" "$headers_file"
    return 1
  fi

  status_line="$(head -n 1 "$headers_file" | tr -d '\r')"

  echo "URL: $url"
  echo "STATUS: $status_line"
  echo "BODY:"
  if command -v jq >/dev/null 2>&1; then
    jq . "$body_file" 2>/dev/null || cat "$body_file"
  else
    cat "$body_file"
  fi
  echo

  rm -f "$body_file" "$headers_file"
}

echo "=== $ENVIRONMENT ==="
request "$BASE_URL/$ENVIRONMENT/health"
request "$BASE_URL/$ENVIRONMENT/about"
echo "-----"
