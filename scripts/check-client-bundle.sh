#!/usr/bin/env bash
# Fails if anything secret made it into the browser bundle. Run after `pnpm build`.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d .next/static ] || { echo "Run pnpm build first"; exit 1; }
patterns='sb_secret_|SUPABASE_SECRET_KEY|service_role|RESEND_API_KEY|api\.resend\.com'
if grep -rEl "$patterns" .next/static; then
  echo "FAIL: secret material found in client bundle (files above)"; exit 1
fi
if [ -f .env.local ]; then
  secret=$(grep -E '^SUPABASE_SECRET_KEY=' .env.local | cut -d= -f2- || true)
  if [ -n "$secret" ] && grep -rFl "$secret" .next/static; then
    echo "FAIL: SUPABASE_SECRET_KEY value found in client bundle"; exit 1
  fi
fi
# The dev role switcher must never ship.
if grep -rl "data-dev-switcher\|devSignIn" .next/static .next/server/app 2>/dev/null; then
  echo "FAIL: dev role switcher found in production build (files above)"; exit 1
fi
echo "OK: no secrets or dev tools in the production build"
