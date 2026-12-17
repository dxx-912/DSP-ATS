#!/usr/bin/env bash
# Puts the Supabase secret keys where they belong, without printing them.
#   vercel_prod -> Vercel (with the project URL and publishable key)
#   local_dev   -> .env.local
# First create both secret keys in Supabase: Project Settings > API Keys.
# Afterwards redeploy, check sign in, then revoke the old keys in Supabase.
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT_REF="czpqlodqsqtrgnqulzsa"
VERCEL_PROJECT="dsp-ats"
SUPABASE_URL="https://$PROJECT_REF.supabase.co"

fail() { echo "FAIL: $1" >&2; exit 1; }

for tool in supabase vercel node curl; do
  command -v "$tool" >/dev/null || fail "$tool is not installed or not in PATH"
done
[ -f .env.local ] || fail ".env.local not found"
grep -q "^NEXT_PUBLIC_SUPABASE_URL=[\"']\{0,1\}$SUPABASE_URL" .env.local || fail ".env.local points at a different Supabase project"
grep -q '^SUPABASE_SECRET_KEY=' .env.local || fail ".env.local has no SUPABASE_SECRET_KEY line"

keys=$(supabase projects api-keys --project-ref "$PROJECT_REF" --reveal -o json </dev/null 2>/dev/null) \
  || fail "could not read keys from Supabase. Run: supabase login"

# Keys travel through stdin or the environment, never as command arguments.
pick() {
  printf '%s' "$keys" | node -e '
    const raw = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const list = Array.isArray(raw) ? raw : raw.keys ?? raw.api_keys ?? [];
    const key = list.find((k) => k.type === process.argv[1] && k.name === process.argv[2])?.api_key ?? "";
    if (!new RegExp(`^sb_${process.argv[1]}_[A-Za-z0-9_-]{20,}$`).test(key)) process.exit(1);
    process.stdout.write(key);
  ' "$1" "$2"
}
http_status() {
  printf 'header = "apikey: %s"\n' "$1" | curl -sS -m 20 -o /dev/null -w '%{http_code}' --config - "$SUPABASE_URL$2"
}

vercel_key=$(pick secret vercel_prod) || fail "no usable secret key named vercel_prod in Supabase"
local_key=$(pick secret local_dev) || fail "no usable secret key named local_dev in Supabase"
publishable=$(pick publishable default) || fail "no usable publishable key named default in Supabase"

# Test everything before changing anything.
[ "$(http_status "$vercel_key" '/rest/v1/cycles?select=id&limit=0')" = 200 ] || fail "Supabase rejected vercel_prod"
[ "$(http_status "$local_key" '/rest/v1/cycles?select=id&limit=0')" = 200 ] || fail "Supabase rejected local_dev"
[ "$(http_status "$publishable" '/auth/v1/settings')" = 200 ] || fail "Supabase rejected the publishable key"
echo "ok: all keys work"

# Each variable covers Production and Preview, so one update changes both.
set_vercel() {
  printf '%s' "$2" | vercel env update "$1" --environment production --project "$VERCEL_PROJECT" --yes >/dev/null 2>&1 \
    || fail "could not update $1 in Vercel. It is safe to run this again."
  echo "ok: Vercel $1"
}
set_vercel NEXT_PUBLIC_SUPABASE_URL "$SUPABASE_URL"
set_vercel NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY "$publishable"
set_vercel SUPABASE_SECRET_KEY "$vercel_key"

NEW_KEY="$local_key" node -e '
  const fs = require("fs");
  const text = fs.readFileSync(".env.local", "utf8").replace(/^SUPABASE_SECRET_KEY=.*$/m, () => "SUPABASE_SECRET_KEY=" + process.env.NEW_KEY);
  fs.writeFileSync(".env.local.tmp", text, { mode: 0o600 });
  fs.renameSync(".env.local.tmp", ".env.local");
'
echo "ok: .env.local"
echo "Done. Vercel uses the new values after the next deploy. Do not revoke the old keys before that."
