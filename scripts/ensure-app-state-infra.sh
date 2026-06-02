#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage:
  scripts/ensure-app-state-infra.sh --table <name> [--region <aws-region>] [--execution-role <iam-role-name>]

Options:
  --table            DynamoDB table name to ensure exists (required)
  --region           AWS region (default: eu-west-2)
  --execution-role   Lambda execution role name to grant table access (default: lambda-cli-role)
EOF
}

TABLE_NAME=""
AWS_REGION_ARG="eu-west-2"
EXECUTION_ROLE_NAME="lambda-cli-role"

while [[ "$#" -gt 0 ]]; do
  case "$1" in
    --table)
      TABLE_NAME="${2:-}"
      shift 2
      ;;
    --region)
      AWS_REGION_ARG="${2:-}"
      shift 2
      ;;
    --execution-role)
      EXECUTION_ROLE_NAME="${2:-}"
      shift 2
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

if [[ -z "$TABLE_NAME" ]]; then
  echo "--table is required" >&2
  usage
  exit 2
fi

ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
TABLE_ARN="arn:aws:dynamodb:${AWS_REGION_ARG}:${ACCOUNT_ID}:table/${TABLE_NAME}"
INDEX_ARN="${TABLE_ARN}/index/*"
POLICY_NAME="domestique-app-state-${TABLE_NAME}"

echo "Ensuring DynamoDB table ${TABLE_NAME} in ${AWS_REGION_ARG}"
if aws dynamodb describe-table --region "$AWS_REGION_ARG" --table-name "$TABLE_NAME" >/dev/null 2>&1; then
  echo "Table already exists: ${TABLE_NAME}"
else
  aws dynamodb create-table \
    --region "$AWS_REGION_ARG" \
    --table-name "$TABLE_NAME" \
    --attribute-definitions AttributeName=userId,AttributeType=S \
    --key-schema AttributeName=userId,KeyType=HASH \
    --billing-mode PAY_PER_REQUEST >/dev/null
  aws dynamodb wait table-exists --region "$AWS_REGION_ARG" --table-name "$TABLE_NAME"
  echo "Created table: ${TABLE_NAME}"
fi

policy_file="$(mktemp)"
trap 'rm -f "$policy_file"' EXIT

cat > "$policy_file" <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DomestiqueAppStateTableAccess",
      "Effect": "Allow",
      "Action": [
        "dynamodb:GetItem",
        "dynamodb:PutItem",
        "dynamodb:UpdateItem",
        "dynamodb:DeleteItem",
        "dynamodb:Query",
        "dynamodb:Scan"
      ],
      "Resource": [
        "${TABLE_ARN}",
        "${INDEX_ARN}"
      ]
    },
    {
      "Sid": "DomestiqueAppStateTableDescribe",
      "Effect": "Allow",
      "Action": [
        "dynamodb:DescribeTable"
      ],
      "Resource": "${TABLE_ARN}"
    }
  ]
}
EOF

echo "Ensuring inline IAM policy ${POLICY_NAME} on role ${EXECUTION_ROLE_NAME}"
aws iam put-role-policy \
  --role-name "$EXECUTION_ROLE_NAME" \
  --policy-name "$POLICY_NAME" \
  --policy-document "file://${policy_file}"

echo "Infrastructure ensured for table ${TABLE_NAME}"