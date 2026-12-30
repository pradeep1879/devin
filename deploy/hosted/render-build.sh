#!/usr/bin/env bash
set -euo pipefail
command -v git >/dev/null
# Prisma CLI is a dev dependency in packages/db.
env -u NODE_ENV bun install --frozen-lockfile --ignore-scripts
cd packages/db
bun run generate
