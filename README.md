# DSP ATS

Applicant tracking for UCLA Delta Sigma Pi rush. See CLAUDE.md and docs/.

## Local development

Needs Node 24, pnpm, the Supabase CLI and Docker (OrbStack).

```bash
pnpm install
supabase start        # local stack on ports 5532x (another project uses 5432x)
pnpm db:reset         # reapply migrations and seed 3 admins, 50 actives, 5 pending
pnpm dev --port 3100
```

Sign in as any seed user (for example `seed.admin001@g.ucla.edu`). The code lands in
Mailpit at http://127.0.0.1:55324.

| Command | What it does |
|---|---|
| `pnpm test` | RLS and access tests. Local stack only, refuses any other host. |
| `pnpm db:types` | Regenerate `src/lib/database.types.ts` after a migration |
| `pnpm typecheck`, `pnpm lint` | |
| `pnpm build && pnpm check:bundle` | Build, then fail if any secret is in the browser bundle |

## Rules for new tables

1. Write a migration in `supabase/migrations/`.
2. `alter table ... enable row level security`, revoke all from anon and authenticated, then grant only what is needed.
3. Use the helpers `private.is_admin()`, `private.is_member()`, `private.my_member_id()` in policies.
4. Add tests in `tests/rls/`. The suite fails if any public table has RLS off or no policies, and checks that pending members see nothing in every table.
5. Never use `'use cache'` on anything that reads user data.

## Hosted Supabase setup

1. Create the project, then `supabase login` and `supabase link --project-ref <ref>`.
2. `supabase db push` to apply migrations.
3. Auth > Email Templates: in **Magic Link** and **Confirm signup**, show the code with `{{ .Token }}` (copy `supabase/templates/otp.html`).
4. Auth > Providers > Email: OTP expiry 600 seconds.
5. Auth > SMTP: use Resend. The built in sender only allows a few emails an hour, far too few for rush.
6. Auth > URL Configuration: Site URL is the Vercel URL.
7. Fill `.env.local` from `.env.example` with the hosted values, including `BOOTSTRAP_ADMIN_EMAIL`. That person signs in once and becomes the first admin.

## Vercel

Import the GitHub repo and set the four variables from `.env.example`. `SUPABASE_SECRET_KEY` must not start with `NEXT_PUBLIC_`.
