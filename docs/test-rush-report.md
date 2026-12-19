# Test rush report

Run 71084ed2, 12/18/2026, 3:24:12 PM Pacific, human seat check.

**Result: STOPPED.** 1 of 1 checks passed, 0 problems found, 0 min 37 s.

| Setting | Value |
|---|---|
| Your seat | Admin |
| Rushee path | Bid track: makes both cuts |
| Pace | Fast: each event takes a few minutes |
| Seed | 2027 |
| Size | 30 rushees, 15 actives, plus 2 strangers and 1 late registrant |
| Bots | 48 personas, 11 of them on phone sized Chrome, plus the admin bot |
| App | Production build at http://localhost:3120, local Supabase and Mailpit only |

## Flow steps

| Step | Result | Checks | Problems |
|---|---|---|---|
| Registration | pass | 1 of 1 | 0 |

<details><summary>Every check</summary>

| Step | Check | Result |
|---|---|---|
| Registration | Registration opened | pass |

</details>

## Problems

None.

## Your seat

Missed, so the run went on without you: Rushee: did not register before registration closed.

## What the bots did

| Action | Done | Refused or failed (often on purpose) |
|---|---|---|
| create cycle | 1 | 0 |
| register | 14 | 0 |
| request access | 12 | 0 |
| saveCycle | 1 | 0 |
| schedule events | 1 | 0 |
| sign up | 48 | 0 |

Emails: none.

## Slowest actions

| Action | Count | Median | 95th percentile | Slowest |
|---|---|---|---|---|
| action registerRushee | 9 | 117 ms | 278 ms | 278 ms |
| db sign in, send code | 49 | 123 ms | 173 ms | 197 ms |
| phone register | 5 | 134 ms | 152 ms | 152 ms |
| action saveCycle | 2 | 120 ms | 120 ms | 120 ms |
| action requestAccess | 8 | 69 ms | 102 ms | 102 ms |
| phone request access | 4 | 92 ms | 93 ms | 93 ms |
| action saveEvent | 5 | 26 ms | 36 ms | 36 ms |
| page pending page | 4 | 28 ms | 31 ms | 31 ms |
| page pending | 1 | 20 ms | 20 ms | 20 ms |
| db sign in, enter code | 49 | 8 ms | 16 ms | 19 ms |
| db create test cycle | 1 | 7 ms | 7 ms | 7 ms |
| db set admin view | 1 | 6 ms | 6 ms | 6 ms |
| db pending reads check_ins | 1 | 5 ms | 5 ms | 5 ms |
| db pending reads votes | 1 | 5 ms | 5 ms | 5 ms |
| db pending reads rushee_releases | 1 | 5 ms | 5 ms | 5 ms |

## Response times at peak

The busiest 10 seconds started at 3:24:12 PM: 110 requests, 11.0 a second.

| Action | Count | Median | 95th percentile | Slowest |
|---|---|---|---|---|
| db sign in, send code | 49 | 123 ms | 173 ms | 197 ms |
| action saveCycle | 2 | 120 ms | 120 ms | 120 ms |
| action requestAccess | 2 | 74 ms | 74 ms | 74 ms |
| action saveEvent | 5 | 26 ms | 36 ms | 36 ms |
| db sign in, enter code | 49 | 8 ms | 16 ms | 19 ms |
| db create test cycle | 1 | 7 ms | 7 ms | 7 ms |
| db set admin view | 1 | 6 ms | 6 ms | 6 ms |
| db events | 1 | 3 ms | 3 ms | 3 ms |

## Errors

No request failed or timed out.

## Stages

- Registration: 0 min 36 s

## Notes

- Sign in limits: local Supabase Auth does not enforce its per address limits here, so the run needed no change. It refuses to run if a sign in is rate limited.
- The admin bot is a local only real admin account (rush.bot.admin@g.ucla.edu), because test personas can never be admins.
- Bots sign in with their own email code from Mailpit and act with their own session. The service role only reserves persona emails, links accounts, moves the test clock and reads at the end to compare.
