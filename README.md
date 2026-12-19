# DSP ATS

Applicant tracking for UCLA Delta Sigma Pi rush. See CLAUDE.md and docs/.

## Local development

Needs Node 24, pnpm, the Supabase CLI and Docker (OrbStack).

```bash
pnpm install
supabase start        # local stack on ports 5532x (another project uses 5432x)
pnpm db:reset         # reapply migrations and seed the demo cycle (about 90 seconds)
pnpm dev:local        # the app on http://localhost:3100, pointed at local Supabase
```

`pnpm dev:local` overrides `.env.local` with the local stack's keys. Plain `pnpm dev` uses
`.env.local` (the hosted project), where the seed users do not exist.

### Switching accounts

In `pnpm dev:local`, a **DEV** pill sits in the bottom left corner. Open it to sign in instantly
as a seeded admin, active, new initiate, pending member, rushee (with and without a photo) or a
new user with no role. You can also type any seed email, like `seed.rushee042@g.ucla.edu`.
It only renders when `NODE_ENV=development` and Supabase is local, accepts `seed.*` emails only,
and is removed from production builds (`pnpm check:bundle` fails if it ships).

### Email

The "Application update" email goes to Mailpit, at http://127.0.0.1:55324, never to a real inbox.
Away from local Supabase it goes through Resend, to UCLA addresses only. Test cycles send nothing there.

### The demo cycle

Winter 2027 is active and mid rush. Dates are relative to when you seed:
Meet the Chapter was two days ago (voting closed), Social Night is tonight (check-in and voting
open), Professional Night, Aftermath and Bid Interviews are upcoming. 200 rushees (190 with
photos), 172 and 96 check-ins with selfies, votes from 49 and 31 members. Winter 2026 is a closed past cycle.
Photos come from randomuser.me on first seed and are cached in `.seed-cache/`. `seed.active001` and `seed.active002` work the door, so they have the Door tab.

The RLS tests share the local database and add `test.*` users and rushees. Run `pnpm db:reset`
for a clean demo.

| Command | What it does |
|---|---|
| `pnpm test` | RLS and access tests. Local stack only, refuses any other host. |
| `pnpm test:phone` | Builds the app, then checks the event screens in Chrome at phone size. Local stack only, needs Google Chrome. Uses port 3110. |
| `pnpm db:types` | Regenerate `src/lib/database.types.ts` after a migration |
| `pnpm typecheck`, `pnpm lint` | |
| `pnpm build && pnpm check:bundle` | Build, then fail if any secret is in the browser bundle |

## Test rush

A whole rush, registration through Aftermath, with bots in every seat but yours. Local
Supabase and Mailpit only: the runner refuses any other host.

```bash
pnpm test-rush                                   # serve the app on :3120, then start runs from Testing
pnpm test-rush --seat rushee --path bid          # or start one run now
pnpm test-rush --seat active --pace step
pnpm test-rush --seat admin --empty-seat         # nobody in the seat: a no-show admin, bots carry on
```

Options: `--seat admin|active|rushee`, `--path bid|cut1|cut2|votes` (rushee seat), `--pace real|fast|step`,
`--seed`, `--rushees` (200), `--actives` (78), `--empty-seat`, `--port`, `--no-build`, `--reuse-app`.

The runner makes a production build with local keys, serves it on http://localhost:3120 and makes a
new test cycle for the run. Sign in there as an admin, open **Testing** and use the Admin, Active or
Rushee view button to take your seat. A bar on every screen shows the stage, what the bots are doing,
what you still need to do and by when, with Pause, Resume, Next and Stop. Next means "go on
without me": you count as a no-show or non-voter for that step. You can switch seats at any time
with the view buttons. The seat you leave goes back to its bot, which does whatever that seat still
had to do in the stage, and the report lists every seat you held. The rushee seat's path decides
your cuts when the admin bot makes them. Codes and emails are in Mailpit, http://127.0.0.1:55324.

**Day by day.** On the Testing screen choose "How to play: Day by day". Each day, pick your seat
with the view buttons: it locks until Next day. **Run today** plays the day's event with the bots:
check-in, then actives writing notes, then voting. As admin you open and close everything on the
admin screens and the bar says what is next. In the other seats the admin bot does it and waits for
your part up to the deadline on the bar. **Next day** moves the clock to 9 AM the next day and
closes what is open. A due cut is made on Run today, by you as admin or by the admin bot. Runs go
from Registration to Aftermath for now. Same from the command line: `pnpm test-rush --days`.

At the end the run compares what every seat did and saw with the database and writes
`docs/test-rush-report.md` (copies in `.test-rush/`). See tools/test-rush/ for the bots.

## Rules for new tables

1. Write a migration in `supabase/migrations/`.
2. `alter table ... enable row level security`, revoke all from anon and authenticated, then grant only what is needed.
3. Use the helpers `private.is_admin()`, `private.is_member()`, `private.my_member_id()` in policies.
4. Add tests in `tests/rls/`. The suite fails if any public table has RLS off or no policies, and checks that pending members see nothing in every table.
5. Never use `'use cache'` on anything that reads user data.
6. `events.checkin_code` is not granted to anyone. Select events with `EVENT_COLUMNS`, never `*`.
7. Buckets get no storage policies. Photos go through `src/lib/data/photos.ts`: the database checks the viewer, then the server makes a 10 minute link. Lists use `signSmallPhotos()`, never the full file.

## Hosted Supabase setup

1. Create the project, then `supabase login` and `supabase link --project-ref <ref>`.
2. `supabase db push` to apply migrations. Run it again after every new migration.
3. Auth > Email Templates: in **Magic Link** and **Confirm signup**, show the code with `{{ .Token }}` (copy `supabase/templates/otp.html`).
4. Auth > Providers > Email: OTP expiry 600 seconds.
5. Auth > SMTP: use Resend. The built in sender only allows a few emails an hour, far too few for rush.
6. Auth > URL Configuration: Site URL is the Vercel URL.
7. Fill `.env.local` from `.env.example` with the hosted values, including `BOOTSTRAP_ADMIN_EMAIL`. That person signs in once and becomes the first admin.

## Vercel

Import the GitHub repo and set the variables from `.env.example`. `SUPABASE_SECRET_KEY` and `RESEND_API_KEY` must not start with `NEXT_PUBLIC_`.

Releases need `RESEND_API_KEY` (sending access only) and `APP_URL` (the live https address). `EMAIL_FROM` is optional.
Resend's free plan stops at 100 emails a day, sign in codes included, so a full release needs a paid plan.
