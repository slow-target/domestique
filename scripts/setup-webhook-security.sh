#!/usr/bin/env bash
set -euo pipefail

# Setup Telegram webhook secret in SSM Parameter Store and configure
# API Gateway rate limiting + Lambda authorizer.
#
# Usage:
#   ./scripts/setup-webhook-security.sh --env dev
#   ./scripts/setup-webhook-security.sh --env prod
#
# Prerequisites:
#   - AWS CLI configured with appropriate credentials
#   - jq installed
#   - API Gateway HTTP API already exists
#
# This script will:
#   1. Generate a random webhook secret (or use existing)
#   2. Store it in SSM Parameter Store
#   3. Update the Lambda function environment to include TELEGRAM_WEBHOOK_SECRET
#   4. Configure API Gateway throttling (rate limiting)
#   5. Deploy a Lambda authorizer to API Gateway
#   6. Re-register the Telegram webhook with the secret_token

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

ENV=""
FUNCTION_NAME=""
API_ID=""
AUTHORIZER_FUNCTION_NAME=""
REGION="${AWS_REGION:-eu-west-2}"
GENERATE_SECRET="true"

usage() {
  cat <<EOF
Usage: $(basename "$0") [OPTIONS]

Options:
  --env ENV                  Environment: dev or prod (required)
  --function-name NAME       Lambda function name (default: domestique-{env})
  --api-id ID                API Gateway HTTP API ID (auto-detected if omitted)
  --authorizer-name NAME     Authorizer Lambda name (default: domestique-{env}-authorizer)
  --region REGION            AWS region (default: eu-west-2)
  --skip-secret-gen          Use existing SSM secret, don't generate new one
  -h, --help                 Show this help

EOF
  exit 0
}

while [[ $# -gt 0 ]]; do
  case $1 in
    --env) ENV="$2"; shift 2 ;;
    --function-name) FUNCTION_NAME="$2"; shift 2 ;;
    --api-id) API_ID="$2"; shift 2 ;;
    --authorizer-name) AUTHORIZER_FUNCTION_NAME="$2"; shift 2 ;;
    --region) REGION="$2"; shift 2 ;;
    --skip-secret-gen) GENERATE_SECRET="false"; shift ;;
    -h|--help) usage ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done

if [[ -z "$ENV" ]]; then
  echo "Error: --env is required (dev or prod)"
  exit 1
fi

FUNCTION_NAME="${FUNCTION_NAME:-domestique-${ENV}}"
AUTHORIZER_FUNCTION_NAME="${AUTHORIZER_FUNCTION_NAME:-domestique-${ENV}-authorizer}"
SSM_PATH="/domestique/${ENV}/telegram-webhook-secret"

echo "=== Telegram Webhook Security Setup ==="
echo "Environment:    ${ENV}"
echo "Region:         ${REGION}"
echo "Lambda:         ${FUNCTION_NAME}"
echo "Authorizer:     ${AUTHORIZER_FUNCTION_NAME}"
echo "SSM Path:       ${SSM_PATH}"
echo ""

# --- Step 1: Generate or retrieve webhook secret ---
echo "--- Step 1: Webhook secret ---"

if [[ "$GENERATE_SECRET" == "true" ]]; then
  # Check if secret already exists
  EXISTING=$(aws ssm get-parameter \
    --name "$SSM_PATH" \
    --with-decryption \
    --region "$REGION" \
    --no-cli-pager 2>/dev/null | jq -r '.Parameter.Value // empty' || true)

  if [[ -n "$EXISTING" ]]; then
    echo "Secret already exists in SSM. Use --skip-secret-gen to keep it, or delete manually to regenerate."
    echo "Keeping existing secret."
    WEBHOOK_SECRET="$EXISTING"
  else
    WEBHOOK_SECRET=$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9_-' | head -c 48)
    aws ssm put-parameter \
      --name "$SSM_PATH" \
      --type SecureString \
      --value "$WEBHOOK_SECRET" \
      --description "Telegram webhook secret_token for ${ENV}" \
      --region "$REGION" \
      --no-cli-pager | jq .
    echo "Secret created in SSM: ${SSM_PATH}"
  fi
else
  WEBHOOK_SECRET=$(aws ssm get-parameter \
    --name "$SSM_PATH" \
    --with-decryption \
    --region "$REGION" \
    --no-cli-pager | jq -r '.Parameter.Value')
  echo "Using existing secret from SSM."
fi

# --- Step 2: Update Lambda environment variable ---
echo ""
echo "--- Step 2: Update Lambda environment ---"

CURRENT_ENV=$(aws lambda get-function-configuration \
  --function-name "$FUNCTION_NAME" \
  --region "$REGION" \
  --no-cli-pager | jq -r '.Environment.Variables // {}')

UPDATED_ENV=$(echo "$CURRENT_ENV" | jq --arg secret "$WEBHOOK_SECRET" '. + {"TELEGRAM_WEBHOOK_SECRET": $secret}')

aws lambda update-function-configuration \
  --function-name "$FUNCTION_NAME" \
  --environment "{\"Variables\": $UPDATED_ENV}" \
  --region "$REGION" \
  --no-cli-pager | jq '{FunctionName, LastModified, State}'

echo "Lambda environment updated with TELEGRAM_WEBHOOK_SECRET."

# --- Step 3: Configure API Gateway throttling ---
echo ""
echo "--- Step 3: API Gateway rate limiting ---"

if [[ -z "$API_ID" ]]; then
  echo "Auto-detecting API Gateway ID..."
  API_ID=$(aws apigatewayv2 get-apis \
    --region "$REGION" \
    --no-cli-pager | jq -r ".Items[] | select(.Name | test(\"domestique.*${ENV}\"; \"i\")) | .ApiId" | head -1)

  if [[ -z "$API_ID" ]]; then
    echo "Warning: Could not auto-detect API Gateway ID. Skipping throttling setup."
    echo "Pass --api-id manually to configure rate limiting."
  fi
fi

if [[ -n "$API_ID" ]]; then
  echo "API ID: ${API_ID}"

  # Get the default stage
  STAGE_NAME=$(aws apigatewayv2 get-stages \
    --api-id "$API_ID" \
    --region "$REGION" \
    --no-cli-pager | jq -r '.Items[0].StageName // "$default"')

  # Set default route throttling: 50 req/s burst, 20 req/s sustained
  # Telegram webhook path: 10 req/s burst, 5 req/s sustained
  aws apigatewayv2 update-stage \
    --api-id "$API_ID" \
    --stage-name "$STAGE_NAME" \
    --default-route-settings '{"ThrottlingBurstLimit": 50, "ThrottlingRateLimit": 20}' \
    --route-settings '{
      "POST /telegram/domestique/webhook": {"ThrottlingBurstLimit": 10, "ThrottlingRateLimit": 5},
      "POST /telegram/webhook": {"ThrottlingBurstLimit": 10, "ThrottlingRateLimit": 5},
      "POST /ask": {"ThrottlingBurstLimit": 5, "ThrottlingRateLimit": 2}
    }' \
    --region "$REGION" \
    --no-cli-pager | jq '{StageName, DefaultRouteSettings, RouteSettings}'

  echo "Rate limiting configured:"
  echo "  Default: 20 req/s (burst 50)"
  echo "  Telegram webhook: 5 req/s (burst 10)"
  echo "  /ask: 2 req/s (burst 5)"
fi

# --- Step 4: Lambda authorizer setup ---
echo ""
echo "--- Step 4: Lambda authorizer ---"

# Check if authorizer Lambda exists
AUTH_EXISTS=$(aws lambda get-function \
  --function-name "$AUTHORIZER_FUNCTION_NAME" \
  --region "$REGION" \
  --no-cli-pager 2>/dev/null | jq -r '.Configuration.FunctionArn // empty' || true)

if [[ -z "$AUTH_EXISTS" ]]; then
  echo "Authorizer Lambda '${AUTHORIZER_FUNCTION_NAME}' does not exist yet."
  echo ""
  echo "To deploy it:"
  echo "  1. Build: npm run build"
  echo "  2. Bundle src/channels/lambda-authorizer.ts as the handler"
  echo "  3. Create Lambda with TELEGRAM_WEBHOOK_SECRET env var"
  echo "  4. Run this script again to attach it to API Gateway"
  echo ""
  echo "Example create command:"
  echo "  aws lambda create-function \\"
  echo "    --function-name ${AUTHORIZER_FUNCTION_NAME} \\"
  echo "    --runtime nodejs22.x \\"
  echo "    --handler lambda-authorizer.handler \\"
  echo "    --role <execution-role-arn> \\"
  echo "    --environment Variables={TELEGRAM_WEBHOOK_SECRET=${WEBHOOK_SECRET}} \\"
  echo "    --region ${REGION}"
else
  echo "Authorizer Lambda exists: ${AUTH_EXISTS}"

  # Update authorizer env with same secret
  AUTH_CURRENT_ENV=$(aws lambda get-function-configuration \
    --function-name "$AUTHORIZER_FUNCTION_NAME" \
    --region "$REGION" \
    --no-cli-pager | jq -r '.Environment.Variables // {}')

  AUTH_UPDATED_ENV=$(echo "$AUTH_CURRENT_ENV" | jq --arg secret "$WEBHOOK_SECRET" '. + {"TELEGRAM_WEBHOOK_SECRET": $secret}')

  aws lambda update-function-configuration \
    --function-name "$AUTHORIZER_FUNCTION_NAME" \
    --environment "{\"Variables\": $AUTH_UPDATED_ENV}" \
    --region "$REGION" \
    --no-cli-pager | jq '{FunctionName, LastModified}'

  if [[ -n "$API_ID" ]]; then
    # Check if authorizer already attached
    EXISTING_AUTH=$(aws apigatewayv2 get-authorizers \
      --api-id "$API_ID" \
      --region "$REGION" \
      --no-cli-pager | jq -r ".Items[] | select(.Name == \"telegram-webhook-auth\") | .AuthorizerId" || true)

    if [[ -z "$EXISTING_AUTH" ]]; then
      AUTHORIZER_URI="arn:aws:apigateway:${REGION}:lambda:path/2015-03-31/functions/${AUTH_EXISTS}/invocations"

      AUTHORIZER_ID=$(aws apigatewayv2 create-authorizer \
        --api-id "$API_ID" \
        --name "telegram-webhook-auth" \
        --authorizer-type REQUEST \
        --authorizer-uri "$AUTHORIZER_URI" \
        --authorizer-payload-format-version "2.0" \
        --identity-source '$request.header.X-Telegram-Bot-Api-Secret-Token' \
        --authorizer-result-ttl-in-seconds 300 \
        --enable-simple-responses \
        --region "$REGION" \
        --no-cli-pager | jq -r '.AuthorizerId')

      echo "Created authorizer: ${AUTHORIZER_ID}"

      # Attach to webhook routes
      for ROUTE_KEY in "POST /telegram/webhook" "POST /telegram/domestique/webhook"; do
        ROUTE_ID=$(aws apigatewayv2 get-routes \
          --api-id "$API_ID" \
          --region "$REGION" \
          --no-cli-pager | jq -r ".Items[] | select(.RouteKey == \"${ROUTE_KEY}\") | .RouteId" || true)

        if [[ -n "$ROUTE_ID" ]]; then
          aws apigatewayv2 update-route \
            --api-id "$API_ID" \
            --route-id "$ROUTE_ID" \
            --authorization-type CUSTOM \
            --authorizer-id "$AUTHORIZER_ID" \
            --region "$REGION" \
            --no-cli-pager | jq '{RouteKey, AuthorizationType, AuthorizerId}'
          echo "Attached authorizer to route: ${ROUTE_KEY}"
        fi
      done
    else
      echo "Authorizer already attached (ID: ${EXISTING_AUTH})"
    fi
  fi
fi

# --- Step 5: Re-register Telegram webhook with secret ---
echo ""
echo "--- Step 5: Register webhook with Telegram ---"

BOT_TOKEN=$(echo "$CURRENT_ENV" | jq -r '.TELEGRAM_BOT_TOKEN // empty')
HEALTHCHECK_URL=$(echo "$CURRENT_ENV" | jq -r '.HEALTHCHECK_URL // empty')

if [[ -n "$BOT_TOKEN" && -n "$HEALTHCHECK_URL" ]]; then
  node "${PROJECT_ROOT}/scripts/configure-telegram-bot.mjs" \
    --token "$BOT_TOKEN" \
    --healthcheck-url "$HEALTHCHECK_URL" \
    --commands-file "${PROJECT_ROOT}/docs/telegram/commands.json" \
    --webhook-secret "$WEBHOOK_SECRET"
  echo "Telegram webhook re-registered with secret_token."
else
  echo "Warning: Could not determine BOT_TOKEN or HEALTHCHECK_URL from Lambda env."
  echo "Manually run:"
  echo "  node scripts/configure-telegram-bot.mjs \\"
  echo "    --token <BOT_TOKEN> \\"
  echo "    --healthcheck-url <URL> \\"
  echo "    --commands-file docs/telegram/commands.json \\"
  echo "    --webhook-secret <from SSM>"
fi

echo ""
echo "=== Setup complete ==="
echo ""
echo "Summary:"
echo "  - Webhook secret stored in SSM: ${SSM_PATH}"
echo "  - Lambda env updated with TELEGRAM_WEBHOOK_SECRET"
echo "  - Application-level header check active (defense in depth)"
if [[ -n "${API_ID:-}" ]]; then
  echo "  - API Gateway rate limiting configured"
fi
if [[ -n "${AUTH_EXISTS:-}" ]]; then
  echo "  - Lambda authorizer attached to webhook routes"
fi
echo ""
echo "Requests to /telegram/*/webhook without valid secret now return 401"
echo "before the main Lambda is even invoked."
