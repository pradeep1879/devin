#!/usr/bin/env bash
set -euo pipefail
: "${PORT:?Render supplies PORT}"
: "${SITE_URL:?Set SITE_URL to your Vercel production origin}"
SITE_URL="${SITE_URL%/}"
if [[ ! "$SITE_URL" =~ ^https://[a-zA-Z0-9.-]+$ ]]; then
  echo 'SITE_URL must be the HTTPS Vercel production origin without a path.' >&2
  exit 1
fi
export CLIENT_URL="$SITE_URL"
export BETTER_AUTH_URL="$SITE_URL"
case "${1:-}" in
  api)
    # The optional private-demo.patch reads this value. "setup" permits no user IDs.
    export CLOUD_AGENT_USER_IDS="${CLOUD_AGENT_USER_IDS:-setup}"
    export GITHUB_APP_CALLBACK_URL="$SITE_URL/api/github/authorize/callback"
    # Render Free has no pre-deploy command. Only the API applies migrations.
    (cd packages/db && DATABASE_URL="${MIGRATION_DATABASE_URL:-$DATABASE_URL}" bun run migrate-deploy)
    cd apps/backend
    ;;
  agent)
    : "${BACKEND_URL:?Set BACKEND_URL to the Render API origin}"
    if [[ ! "$BACKEND_URL" =~ ^https://[a-zA-Z0-9.-]+\.onrender\.com/?$ ]]; then
      echo 'BACKEND_URL must use the Render API HTTPS URL.' >&2
      exit 1
    fi
    bun deploy/hosted/wait-for-schema.ts
    cd apps/agent
    ;;
  *) echo 'Expected api or agent' >&2; exit 2 ;;
esac
exec bun index.ts
