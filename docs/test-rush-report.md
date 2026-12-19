# Test rush report

Run a0422ab4, 12/18/2026, 10:51:43 PM Pacific.

**Result: PASS.** 121 of 121 checks passed, 0 problems found, 15 min 43 s.

| Setting | Value |
|---|---|
| Your seat | Rushee (empty: nobody played it, so it counts as a no-show and non-voter) |
| Rushee path | Let the votes decide |
| Pace | Fast: each event takes a few minutes |
| Seed | 2027 |
| Size | 200 rushees, 78 actives, plus 2 strangers and 1 late registrant |
| Bots | 281 personas, 12 of them on phone sized Chrome, plus the admin bot |
| App | Production build at http://localhost:3120, local Supabase and Mailpit only |

## Flow steps

| Step | Result | Checks | Problems |
|---|---|---|---|
| Registration | pass | 2 of 2 | 0 |
| Members | pass | 3 of 3 | 0 |
| Check-in | pass | 18 of 18 | 0 |
| Voting | pass | 52 of 52 | 0 |
| Totals | pass | 3 of 3 | 0 |
| Cuts | pass | 9 of 9 | 0 |
| Cut before release | pass | 2 of 2 | 0 |
| Release | pass | 7 of 7 | 0 |
| Emails | pass | 12 of 12 | 0 |
| Rushee access | pass | 2 of 2 | 0 |
| Active access | pass | 1 of 1 | 0 |
| Accounts | pass | 1 of 1 | 0 |
| Aftermath | pass | 1 of 1 | 0 |
| Audit log | pass | 3 of 3 | 0 |
| Your seat | pass | 3 of 3 | 0 |
| Your screens | pass | 1 of 1 | 0 |
| Phone screens | pass | 1 of 1 | 0 |

<details><summary>Every check</summary>

| Step | Check | Result |
|---|---|---|
| Registration | Registration opened | pass |
| Accounts | 4 non UCLA or unreserved emails were refused sign in | pass |
| Members | Every active who asked was approved (78 of 78) | pass |
| Members | Nobody outside the chapter was approved | pass |
| Registration | 199 rushees registered, 199 by the run's record | pass |
| Voting | Round 1: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 1: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 1: a vote for someone not checked in is refused | pass |
| Voting | Round 1: a vote for someone not checked in is refused | pass |
| Voting | Round 1: a vote for someone not checked in is refused | pass |
| Voting | Round 1: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 1: a vote for someone not checked in is refused | pass |
| Voting | Round 1: a vote for someone not checked in is refused | pass |
| Voting | Round 1: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 1: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 1: a vote for someone not checked in is refused | pass |
| Voting | Round 1: a vote one second after close is refused | pass |
| Voting | Round 2: a vote for someone not checked in is refused | pass |
| Voting | Round 2: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 2: a vote for someone not checked in is refused | pass |
| Voting | Round 2: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 2: a vote for someone not checked in is refused | pass |
| Voting | Round 2: a vote for someone not checked in is refused | pass |
| Voting | Round 2: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 2: a vote for someone not checked in is refused | pass |
| Voting | Round 2: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 2: a vote for someone not checked in is refused | pass |
| Voting | Round 2: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 2: a rushee with an admin exception can receive a vote | pass |
| Voting | Round 2: a vote one second after close is refused | pass |
| Cut before release | Cut 1: 199 rushees saw no change before the release | pass |
| Release | Cut 1 was released | pass |
| Voting | Round 3: a vote for someone not checked in is refused | pass |
| Voting | Round 3: a vote for someone not checked in is refused | pass |
| Voting | Round 3: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 3: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 3: a vote for someone not checked in is refused | pass |
| Voting | Round 3: a vote for someone not checked in is refused | pass |
| Voting | Round 3: a vote for someone not checked in is refused | pass |
| Voting | Round 3: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 3: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 3: a vote for someone not checked in is refused | pass |
| Voting | Round 3: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 3: a vote one second after close is refused | pass |
| Cut before release | Cut 2: 199 rushees saw no change before the release | pass |
| Release | Cut 2 was released | pass |
| Your seat | Round 1: the active seat's votes (bot) match the database (3) | pass |
| Voting | Round 1: every active's recorded votes match the database (77 actives) | pass |
| Voting | Round 1: nobody is over the vote budget | pass |
| Voting | Round 1: votes only went to rushees checked in or with an exception | pass |
| Voting | Round 1: actives who never vote have no votes | pass |
| Voting | Round 1: voting is closed | pass |
| Totals | Round 1: 78 actives saw totals after close, all equal to the database (198 votes) | pass |
| Your seat | Round 2: the active seat's votes (bot) match the database (3) | pass |
| Voting | Round 2: every active's recorded votes match the database (77 actives) | pass |
| Voting | Round 2: nobody is over the vote budget | pass |
| Voting | Round 2: votes only went to rushees checked in or with an exception | pass |
| Voting | Round 2: actives who never vote have no votes | pass |
| Voting | Round 2: voting is closed | pass |
| Totals | Round 2: 78 actives saw totals after close, all equal to the database (196 votes) | pass |
| Your seat | Round 3: the active seat's votes (bot) match the database (3) | pass |
| Voting | Round 3: every active's recorded votes match the database (77 actives) | pass |
| Voting | Round 3: nobody is over the vote budget | pass |
| Voting | Round 3: votes only went to rushees checked in or with an exception | pass |
| Voting | Round 3: actives who never vote have no votes | pass |
| Voting | Round 3: voting is closed | pass |
| Totals | Round 3: 78 actives saw totals after close, all equal to the database (198 votes) | pass |
| Check-in | Meet the Chapter: 173 recorded check-ins match the database | pass |
| Check-in | Meet the Chapter: every self check-in has a selfie | pass |
| Check-in | Meet the Chapter: nobody outside the round is checked in | pass |
| Check-in | Meet the Chapter: check-in is closed | pass |
| Check-in | Social Night: 188 recorded check-ins match the database | pass |
| Check-in | Social Night: every self check-in has a selfie | pass |
| Check-in | Social Night: nobody outside the round is checked in | pass |
| Check-in | Social Night: check-in is closed | pass |
| Check-in | Professional Night: 89 recorded check-ins match the database | pass |
| Check-in | Professional Night: every self check-in has a selfie | pass |
| Check-in | Professional Night: nobody outside the round is checked in | pass |
| Check-in | Professional Night: check-in is closed | pass |
| Check-in | Aftermath: 40 recorded check-ins match the database | pass |
| Check-in | Aftermath: nobody outside the round is checked in | pass |
| Check-in | Aftermath: check-in is closed | pass |
| Check-in | Bid Interviews: 0 recorded check-ins match the database | pass |
| Check-in | Bid Interviews: check-in is closed | pass |
| Cuts | Cut 1: the pool is everyone still in (199) | pass |
| Cuts | Cut 1: everyone advanced on votes outscored everyone cut on votes (1 > -Infinity) | pass |
| Cuts | Cut 1: the database holds exactly the admin bot's cut (90 advance) | pass |
| Cuts | Cut 1: the tie at 0 votes (180 rushees) was settled by hand | pass |
| Release | Cut 1 is released | pass |
| Cuts | Cut 2: the pool is everyone still in (90) | pass |
| Cuts | Cut 2: everyone advanced on votes outscored everyone cut on votes (1 > -Infinity) | pass |
| Cuts | Cut 2: the database holds exactly the admin bot's cut (40 advance) | pass |
| Cuts | Cut 2: the tie at 0 votes (72 rushees) was settled by hand | pass |
| Cuts | Cut 2: nobody cut at Cut 1 is in it | pass |
| Release | Cut 2 is released | pass |
| Release | Every rushee's released status follows both cuts (199) | pass |
| Release | Release 1: 199 rushees opened their portal after the release | pass |
| Release | Release 2: 90 rushees opened their portal after the release | pass |
| Emails | Release 1: 199 emails, one for each of the 199 rushees in the cut | pass |
| Emails | Release 1: every subject is "Application update" | pass |
| Emails | Release 1: no email hints at the result | pass |
| Emails | Release 1: every email is the same text | pass |
| Emails | Release 1: every email links to the portal | pass |
| Emails | Release 1: email_log has one sent row per rushee (199) | pass |
| Emails | Release 2: 90 emails, one for each of the 90 rushees in the cut | pass |
| Emails | Release 2: every subject is "Application update" | pass |
| Emails | Release 2: no email hints at the result | pass |
| Emails | Release 2: every email is the same text | pass |
| Emails | Release 2: every email links to the portal | pass |
| Emails | Release 2: email_log has one sent row per rushee (90) | pass |
| Aftermath | No email is sent after the last release | pass |
| Audit log | Both cuts are in the audit log | pass |
| Audit log | Both releases are in the audit log | pass |
| Audit log | Approvals and revokes are in the audit log | pass |
| Members | 7 pending or revoked members saw no rushee data | pass |
| Active access | 58 active looks found nothing from another cycle | pass |
| Rushee access | 2 snooping rushees tried every screen on their phones | pass |
| Rushee access | 796 rushee snapshots found nothing a rushee may not read | pass |
| Check-in | Phone check-in under 30 seconds (17 on phones, slowest 550 ms) | pass |
| Your screens | 0 of your screens showed only what the role may see | pass |
| Phone screens | 169 phone screens showed only what the role may see, at phone width | pass |

</details>

## Problems

None.

## Your seat

The seat was empty. The run waited for it at each step, up to the deadline, then went on.
Missed, so the run went on without you: Rushee: did not register before registration closed.
Cut 1 by the admin bot, Cut 2 by the admin bot.

## What the bots did

| Action | Done | Refused or failed (often on purpose) |
|---|---|---|
| approve | 78 | 0 |
| check in | 464 | 99 |
| closeVoting | 3 | 0 |
| create cycle | 1 | 0 |
| cut plan | 2 | 0 |
| door check in | 27 | 2 |
| edit profile | 10 | 10 |
| newCode | 4 | 0 |
| openVoting | 3 | 0 |
| participation | 3 | 0 |
| register | 199 | 1 |
| releaseCut | 2 | 0 |
| request access | 80 | 0 |
| revoke | 2 | 0 |
| saveCut | 2 | 0 |
| saveCycle | 2 | 0 |
| schedule events | 1 | 0 |
| setCheckInOpen | 8 | 0 |
| setDoorActive | 2 | 0 |
| setException | 1 | 0 |
| setNewInitiate | 14 | 0 |
| sign up | 281 | 0 |
| undoCheckIn | 1 | 0 |
| undo check in | 1 | 0 |
| vote | 229 | 36 |

Emails: 199 after release 1, 90 after release 2.

## Slowest actions

| Action | Count | Median | 95th percentile | Slowest |
|---|---|---|---|---|
| phone open /portal | 28 | 885 ms | 1.7 s | 1.7 s |
| db scope rushees | 58 | 36 ms | 1.7 s | 1.7 s |
| phone open /rushees | 14 | 1.1 s | 1.3 s | 1.3 s |
| db scope cycles | 58 | 39 ms | 1.2 s | 1.7 s |
| phone vote | 18 | 987 ms | 1.2 s | 1.2 s |
| phone open /vote | 5 | 1.1 s | 1.2 s | 1.2 s |
| phone open /rushees/:id | 17 | 901 ms | 1.1 s | 1.1 s |
| phone open /door | 2 | 1.0 s | 1.0 s | 1.0 s |
| phone open /admin/cuts/1 | 2 | 997 ms | 997 ms | 997 ms |
| phone open /admin/cuts/2 | 2 | 979 ms | 979 ms | 979 ms |
| page gallery | 15 | 142 ms | 584 ms | 584 ms |
| phone check in | 17 | 131 ms | 550 ms | 550 ms |
| page probe page | 5572 | 104 ms | 336 ms | 2.4 s |
| action checkIn (probe) | 796 | 99 ms | 329 ms | 536 ms |
| page portal | 324 | 137 ms | 328 ms | 1.1 s |

## Response times at peak

The busiest 10 seconds started at 11:03:56 PM: 920 requests, 92.0 a second.

| Action | Count | Median | 95th percentile | Slowest |
|---|---|---|---|---|
| page probe page | 716 | 97 ms | 209 ms | 299 ms |
| action checkIn (probe) | 101 | 73 ms | 105 ms | 120 ms |
| route votes (probe) | 103 | 22 ms | 55 ms | 82 ms |

Busiest 10 seconds of check-ins and voting, without the test's own probes: started at 11:00:52 PM, 200 requests, 20.0 a second.

| Action | Count | Median | 95th percentile | Slowest |
|---|---|---|---|---|
| phone open /portal | 6 | 1.7 s | 1.7 s | 1.7 s |
| page portal | 193 | 134 ms | 253 ms | 1.1 s |
| action setCheckInOpen | 1 | 92 ms | 92 ms | 92 ms |

## Errors

24 requests failed or timed out:
- action checkIn, signal dropped on purpose: 24

## Stages

- Registration: 2 min 11 s
- Meet the Chapter live: 2 min 44 s
- Social Night live: 2 min 46 s
- Cut 1 made, not released: 1 min 14 s
- Cut 1 released: 0 min 12 s
- Professional Night live: 2 min 46 s
- Cut 2 made, not released: 0 min 59 s
- Cut 2 released: 0 min 7 s
- Aftermath live: 2 min 37 s

## Notes

- Sign in limits: local Supabase Auth does not enforce its per address limits here, so the run needed no change. It refuses to run if a sign in is rate limited.
- The admin bot is a local only real admin account (rush.bot.admin@g.ucla.edu), because test personas can never be admins.
- Bots sign in with their own email code from Mailpit and act with their own session. The service role only reserves persona emails, links accounts, moves the test clock and reads at the end to compare.
