# GitHub Actions Deploy Setup (Dev + Prod)

This repo now includes a single deploy workflow at `.github/workflows/deploy.yml`.
It uses GitHub OIDC + IAM role assumption, takes a target environment (`dev` or `prod`) as a workflow input, and deploys the Lambda function by uploading a zipped artifact.

## 1. AWS IAM setup

Create one deploy role per environment (recommended):

- `domestique-github-deploy-dev`
- `domestique-github-deploy-prod`

Use trust policy template:

- `docs/aws/github-oidc-trust-policy.json`

Use permissions policy templates:

- `docs/aws/deploy-role-policy-dev.json`
- `docs/aws/deploy-role-policy-prod.json`

Current account-scoped values are already materialized in these files for account `563013134599`.

If your function names differ from the defaults below, edit the Lambda and log group ARNs in the env-specific policy files before creating IAM policy versions.

## 2. GitHub environment model

Create two GitHub environments:

- `dev`
- `prod`

Use protection rules on `prod` (required reviewers).

## 3. Environment variables and secrets

Set these in each GitHub environment.

### Shared variable keys

- `AWS_ACCOUNT_ID`
- `AWS_REGION` (for this repo: `eu-west-2`)
- `AWS_GITHUB_DEPLOY_ROLE_NAME` (environment-specific role name)
- `LAMBDA_FUNCTION_NAME` (environment-specific function name)
- `HEALTHCHECK_URL` (environment-specific URL)
- `DOMESTIQUE_ENV` (`dev` or `prod`)
- `DOMESTIQUE_AWS_REGION` (`eu-west-2`)
- `DOMESTIQUE_LAMBDA_EXECUTION_ROLE_NAME` (optional, defaults to `lambda-cli-role`)
- `LLM_PROVIDER` (`openai` by default)
- `OPENAI_MODEL` (for example `gpt-4.1-mini`)
- `BEDROCK_MODEL_ID` (optional fallback)
- `DOMESTIQUE_APP_STATE_TABLE` (if using DynamoDB)
- `RWGPS_REDIRECT_URI`
- `RWGPS_AUTHORIZE_URL`
- `RWGPS_TOKEN_URL`

### Shared secret keys

- `TELEGRAM_BOT_TOKEN`
- `OPENAI_API_KEY`
- `APP_DATA_ENCRYPTION_KEY`
- `RWGPS_AUTH_TOKEN` (if still used)
- `RWGPS_CLIENT_ID` (for RWGPS OAuth broker)
- `RWGPS_CLIENT_SECRET` (for RWGPS OAuth broker)
- `APP_SESSION_SECRET` (for app session token signing)

## 4. Suggested values per environment

| Key | dev | prod |
| --- | --- | --- |
| `AWS_GITHUB_DEPLOY_ROLE_NAME` | `domestique-github-deploy-dev` | `domestique-github-deploy-prod` |
| `LAMBDA_FUNCTION_NAME` | `domestique-dev` | `domestique-prod` |
| `HEALTHCHECK_URL` | `https://api.problemsolver.co.uk/dev/health` | `https://api.problemsolver.co.uk/prod/health` |
| `DOMESTIQUE_ENV` | `dev` | `prod` |
| `TELEGRAM_BOT_TOKEN` | `@FullValueDevBot` token | `@FullValueBot` token |

## 5. DNS and custom domain prerequisites

You can create DNS alias records as soon as API Gateway custom domain is created and ACM certificate is issued.
A full app deployment is not required first.

Order:

1. ACM certificate in the API Gateway region
2. API Gateway custom domain + base path mappings
3. Route 53 alias records for `api.problemsolver.co.uk`
4. Deploy and smoke test

## 6. Workflow notes

`deploy.yml` performs:

1. checkout, install, lint, test, build
2. OIDC role assumption
3. ensures app-state infrastructure (creates DynamoDB table if missing, updates Lambda execution role inline policy for table access)
4. Lambda package zip creation
5. `update-function-code`
6. `update-function-configuration` with environment variables
7. `/health` smoke test

Run it from GitHub Actions using `workflow_dispatch` and choose `environment = dev` or `environment = prod`.

`env-check.yml` (manual `workflow_dispatch`) performs environment preflight checks for either `dev` or `prod`:

1. required variables and secrets are present
2. AWS OIDC role assumption works and Lambda is visible
3. health endpoint responds with JSON
4. Telegram token resolves via `getMe`
5. OpenAI key can list models
6. RWGPS OAuth authorize/token endpoints are reachable and client credentials are not rejected

## 7. Security and operations notes

- Prefer GitHub OIDC role assumption over long-lived AWS keys.
- Keep deploy-time secrets in GitHub environment secrets.
- Use AWS Secrets Manager later if you need rotation/governance controls at runtime.
- The deploy workflow currently updates the full Lambda env var set; maintain all keys in GitHub env config to avoid accidental key removal.
