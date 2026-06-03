#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage:
  scripts/ensure-waf.sh --api-id <id> --stage <stage> [--region <aws-region>] [--name <acl-name>] [--rate-limit <n>]

Creates or updates an AWS WAF WebACL with basic protection rules and associates
it with the specified API Gateway HTTP API stage.

Rules applied:
  1. Rate limit per IP (default 300 requests / 5 min window)
  2. AWS Managed - Common Rule Set (blocks known exploits)
  3. AWS Managed - Known Bad Inputs (blocks Log4j, etc.)
  4. AWS Managed - IP Reputation List (blocks known malicious IPs)

Options:
  --api-id         API Gateway HTTP API ID (required)
  --stage          API Gateway stage name, e.g. "$default" (required)
  --region         AWS region (default: eu-west-2)
  --name           WebACL name (default: domestique-waf)
  --rate-limit     Rate limit per IP per 5-min window (default: 300)
  --dry-run        Print the WebACL JSON without creating resources
EOF
}

API_ID=""
STAGE=""
AWS_REGION_ARG="eu-west-2"
ACL_NAME="domestique-waf"
RATE_LIMIT=300
DRY_RUN=false

while [[ "$#" -gt 0 ]]; do
  case "$1" in
    --api-id)
      API_ID="${2:-}"
      shift 2
      ;;
    --stage)
      STAGE="${2:-}"
      shift 2
      ;;
    --region)
      AWS_REGION_ARG="${2:-}"
      shift 2
      ;;
    --name)
      ACL_NAME="${2:-}"
      shift 2
      ;;
    --rate-limit)
      RATE_LIMIT="${2:-}"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if [[ -z "$API_ID" ]]; then
  echo "--api-id is required" >&2
  usage
  exit 2
fi

if [[ -z "$STAGE" ]]; then
  echo "--stage is required" >&2
  usage
  exit 2
fi

ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text --no-cli-pager)"
STAGE_ARN="arn:aws:apigateway:${AWS_REGION_ARG}::/apis/${API_ID}/stages/${STAGE}"

RULES=$(cat <<EOF
[
  {
    "Name": "RateLimitPerIP",
    "Priority": 1,
    "Statement": {
      "RateBasedStatement": {
        "Limit": ${RATE_LIMIT},
        "AggregateKeyType": "IP"
      }
    },
    "Action": { "Block": {} },
    "VisibilityConfig": {
      "SampledRequestsEnabled": true,
      "CloudWatchMetricsEnabled": true,
      "MetricName": "${ACL_NAME}-rate-limit"
    }
  },
  {
    "Name": "AWSManagedCommonRuleSet",
    "Priority": 2,
    "Statement": {
      "ManagedRuleGroupStatement": {
        "VendorName": "AWS",
        "Name": "AWSManagedRulesCommonRuleSet"
      }
    },
    "OverrideAction": { "None": {} },
    "VisibilityConfig": {
      "SampledRequestsEnabled": true,
      "CloudWatchMetricsEnabled": true,
      "MetricName": "${ACL_NAME}-common-rules"
    }
  },
  {
    "Name": "AWSManagedKnownBadInputs",
    "Priority": 3,
    "Statement": {
      "ManagedRuleGroupStatement": {
        "VendorName": "AWS",
        "Name": "AWSManagedRulesKnownBadInputsRuleSet"
      }
    },
    "OverrideAction": { "None": {} },
    "VisibilityConfig": {
      "SampledRequestsEnabled": true,
      "CloudWatchMetricsEnabled": true,
      "MetricName": "${ACL_NAME}-bad-inputs"
    }
  },
  {
    "Name": "AWSManagedIPReputationList",
    "Priority": 4,
    "Statement": {
      "ManagedRuleGroupStatement": {
        "VendorName": "AWS",
        "Name": "AWSManagedRulesAmazonIpReputationList"
      }
    },
    "OverrideAction": { "None": {} },
    "VisibilityConfig": {
      "SampledRequestsEnabled": true,
      "CloudWatchMetricsEnabled": true,
      "MetricName": "${ACL_NAME}-ip-reputation"
    }
  }
]
EOF
)

VISIBILITY_CONFIG=$(cat <<EOF
{
  "SampledRequestsEnabled": true,
  "CloudWatchMetricsEnabled": true,
  "MetricName": "${ACL_NAME}"
}
EOF
)

if [[ "$DRY_RUN" == "true" ]]; then
  echo "=== Dry Run: WebACL Configuration ==="
  echo "Name: ${ACL_NAME}"
  echo "Stage ARN: ${STAGE_ARN}"
  echo "Rate Limit: ${RATE_LIMIT} requests / 5 min"
  echo ""
  echo "Rules:"
  echo "$RULES" | jq .
  exit 0
fi

echo "Checking for existing WebACL: ${ACL_NAME}"

EXISTING_ACL=$(aws wafv2 list-web-acls \
  --scope REGIONAL \
  --region "$AWS_REGION_ARG" \
  --no-cli-pager \
  --query "WebACLs[?Name=='${ACL_NAME}'].{Id:Id,LockToken:LockToken}" \
  --output json | jq '.[0] // empty')

if [[ -n "$EXISTING_ACL" ]]; then
  ACL_ID=$(echo "$EXISTING_ACL" | jq -r '.Id')
  LOCK_TOKEN=$(aws wafv2 get-web-acl \
    --scope REGIONAL \
    --region "$AWS_REGION_ARG" \
    --name "$ACL_NAME" \
    --id "$ACL_ID" \
    --no-cli-pager \
    --query 'LockToken' --output text)

  echo "Updating existing WebACL: ${ACL_NAME} (${ACL_ID})"
  aws wafv2 update-web-acl \
    --scope REGIONAL \
    --region "$AWS_REGION_ARG" \
    --name "$ACL_NAME" \
    --id "$ACL_ID" \
    --lock-token "$LOCK_TOKEN" \
    --default-action '{"Allow":{}}' \
    --rules "$RULES" \
    --visibility-config "$VISIBILITY_CONFIG" \
    --no-cli-pager | jq .

  ACL_ARN="arn:aws:wafv2:${AWS_REGION_ARG}:${ACCOUNT_ID}:regional/webacl/${ACL_NAME}/${ACL_ID}"
else
  echo "Creating WebACL: ${ACL_NAME}"
  CREATE_RESULT=$(aws wafv2 create-web-acl \
    --scope REGIONAL \
    --region "$AWS_REGION_ARG" \
    --name "$ACL_NAME" \
    --default-action '{"Allow":{}}' \
    --rules "$RULES" \
    --visibility-config "$VISIBILITY_CONFIG" \
    --no-cli-pager)

  ACL_ARN=$(echo "$CREATE_RESULT" | jq -r '.Summary.ARN')
  echo "Created WebACL: ${ACL_ARN}"
fi

echo ""
echo "Associating WebACL with API Gateway stage: ${STAGE_ARN}"
aws wafv2 associate-web-acl \
  --web-acl-arn "$ACL_ARN" \
  --resource-arn "$STAGE_ARN" \
  --region "$AWS_REGION_ARG" \
  --no-cli-pager

echo ""
echo "Done. WAF WebACL '${ACL_NAME}' is now protecting API Gateway stage."
echo "  WebACL ARN: ${ACL_ARN}"
echo "  Stage ARN:  ${STAGE_ARN}"
echo ""
echo "Monitor blocked requests via CloudWatch metrics: ${ACL_NAME}-*"
