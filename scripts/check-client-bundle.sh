#!/usr/bin/env bash
# Fails if anything secret made it into the browser bundle. Run after `pnpm build`.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d .next/static ] || { echo "Run pnpm build first"; exit 1; }
patterns='sb_secret_|SUPABASE_SECRET_KEY|service_role'
if grep -rEl "$patterns" .next/static; then
  echo "FAIL: secret material found in client bundle (files above)"; exit 1
fi
if [ -f .env.local ]; then
  secret=$(grep -E '^SUPABASE_SECRET_KEY=' .env.local | cut -d= -f2- || true)
  if [ -n "$secret" ] && grep -rFl "$secret" .next/static; then
    echo "FAIL: SUPABASE_SECRET_KEY value found in client bundle"; exit 1
  fi
fi
echo "OK: no secrets in client bundle"
