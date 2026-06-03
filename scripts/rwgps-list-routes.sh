#!/usr/bin/env bash
# OAuth2 authorization_code flow for RWGPS, then list the 5 most recent routes.
# Credentials sourced from 1Password: "Domestique RWGPS Dev" in Employee vault.
#
# Usage:
#   ./rwgps-list-routes.sh          # Uses cached token or runs auth flow
#   ./rwgps-list-routes.sh <code>   # Skips browser, exchanges the provided code
#   ./rwgps-list-routes.sh --reauth # Forces re-authentication
set -euo pipefail

AUTHORIZE_URL="https://ridewithgps.com/oauth/authorize"
TOKEN_URL="https://ridewithgps.com/oauth/token"
REDIRECT_URI="urn:ietf:wg:oauth:2.0:oob"  # out-of-band for CLI usage

# --- Check if existing token works ---
needs_auth=true

if [[ "${1:-}" != "--reauth" && -n "${RWGPS_ACCESS_TOKEN:-}" ]]; then
  if USER_RESPONSE=$(curl -sf "https://ridewithgps.com/users/current.json" \
    -H "Authorization: Bearer ${RWGPS_ACCESS_TOKEN}"); then
    ACCESS_TOKEN="$RWGPS_ACCESS_TOKEN"
    needs_auth=false
  else
    echo "Token expired, re-authenticating..."
  fi
fi

if [[ "$needs_auth" == "true" ]]; then
  # --- Pull credentials from 1Password ---
  RWGPS_CLIENT_ID="$(op read 'op://Employee/Domestique RWGPS Dev/client_id')"
  RWGPS_CLIENT_SECRET="$(op read 'op://Employee/Domestique RWGPS Dev/client_secret')"

  # --- Step 1: Get authorization code ---
  if [[ "${1:-}" && "${1:-}" != "--reauth" ]]; then
    AUTH_CODE="$1"
  else
    AUTH_URL="${AUTHORIZE_URL}?client_id=${RWGPS_CLIENT_ID}&redirect_uri=${REDIRECT_URI}&response_type=code"
    echo "Opening browser to authorize..."
    echo "  ${AUTH_URL}"
    open "$AUTH_URL" 2>/dev/null || echo "(Open the URL above manually)"
    echo
    read -rp "Paste the authorization code here: " AUTH_CODE
  fi

  # --- Step 2: Exchange code for access token (mirrors exchangeRwgpsAuthCode) ---
  TOKEN_RESPONSE=$(curl -sf -X POST "$TOKEN_URL" \
    -H "Content-Type: application/x-www-form-urlencoded" \
    -d "grant_type=authorization_code&code=${AUTH_CODE}&client_id=${RWGPS_CLIENT_ID}&client_secret=${RWGPS_CLIENT_SECRET}&redirect_uri=${REDIRECT_URI}")

  ACCESS_TOKEN=$(echo "$TOKEN_RESPONSE" | jq -r '.access_token // empty')

  if [[ -z "$ACCESS_TOKEN" ]]; then
    echo "ERROR: Failed to obtain access token. Response:" >&2
    echo "$TOKEN_RESPONSE" | jq . >&2
    exit 1
  fi

  # Fetch user response now that we have a fresh token
  USER_RESPONSE=$(curl -sf "https://ridewithgps.com/users/current.json" \
    -H "Authorization: Bearer ${ACCESS_TOKEN}")
fi

export RWGPS_ACCESS_TOKEN="$ACCESS_TOKEN"

# --- Step 3: Retrieve latest 5 routes ---
USER_ID=$(echo "$USER_RESPONSE" | jq -r '.user.id // .id // empty')

# Get total count first (limit=0 avoids fetching results)
COUNT_RESPONSE=$(curl -sf "https://ridewithgps.com/users/${USER_ID}/routes.json?offset=0&limit=0" \
  -H "Authorization: Bearer ${ACCESS_TOKEN}")
TOTAL=$(echo "$COUNT_RESPONSE" | jq -r '.results_count // 0')
OFFSET=$(( TOTAL > 5 ? TOTAL - 5 : 0 ))

ROUTES_RESPONSE=$(curl -sf "https://ridewithgps.com/users/${USER_ID}/routes.json?offset=${OFFSET}&limit=5" \
  -H "Authorization: Bearer ${ACCESS_TOKEN}")

if [[ -z "$ROUTES_RESPONSE" ]]; then
  echo "No response from routes endpoint." >&2
  exit 1
fi

echo "$ROUTES_RESPONSE" | jq -r '
  (if type == "array" then . else .results // [] end)
  | if length == 0 then "No routes found." else .[] | "\(.id): \(.name) (\((.distance // 0) / 1000 | round)km) created=\(.created_at)" end
'
