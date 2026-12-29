# Test rush report

Run d5230adb, 12/19/2026, 2:53:36 PM Pacific.

**Result: PASS.** 99 of 99 checks passed, 0 problems found, 8 min 5 s.

| Setting | Value |
|---|---|
| Your seat | Day by day: Admin on Sun, Admin on Mon, Admin on Tue, Admin on Wed, Admin on Thu |
| Rushee path | Bid track: makes both cuts |
| Pace | Day by day: Run today and Next day |
| Seed | 2027 |
| Size | 30 rushees, 15 actives, plus 2 strangers and 1 late registrant |
| Bots | 48 personas, 11 of them on phone sized Chrome, plus the admin bot |
| App | Production build at http://localhost:3120, local Supabase and Mailpit only |

## Flow steps

| Step | Result | Checks | Problems |
|---|---|---|---|
| Days | pass | 11 of 11 | 0 |
| Registration | pass | 2 of 2 | 0 |
| Members | pass | 3 of 3 | 0 |
| Check-in | pass | 16 of 16 | 0 |
| Notes | pass | 2 of 2 | 0 |
| Voting | pass | 23 of 23 | 0 |
| Totals | pass | 3 of 3 | 0 |
| Cuts | pass | 5 of 5 | 0 |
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
| Members | Every active who asked was approved (15 of 15) | pass |
| Members | Nobody outside the chapter was approved | pass |
| Registration | 30 rushees registered, 30 by the run's record | pass |
| Days | Next day to Mon, Jan 11, Meet the Chapter: the clock moved forward to 9 AM (2027-01-11T05:00 to 2027-01-11T17:00) | pass |
| Voting | Round 1: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 1: a vote for someone not checked in is refused | pass |
| Voting | Round 1: a vote one second after close is refused | pass |
| Days | Run today a second time on Mon, Jan 11, Meet the Chapter added nothing | pass |
| Days | Next day to Tue, Jan 12, Social Night: the clock moved forward to 9 AM (2027-01-12T05:15 to 2027-01-12T17:00) | pass |
| Voting | Round 2: a vote for someone not checked in is refused | pass |
| Voting | Round 2: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 2: a vote one second after close is refused | pass |
| Days | Next day to Wed, Jan 13, Professional Night: the clock moved forward to 9 AM (2027-01-13T05:45 to 2027-01-13T17:00) | pass |
| Cut before release | Cut 1: 30 rushees saw no change before the release | pass |
| Release | Cut 1 was released | pass |
| Voting | Round 3: 4 votes on a budget of 3 is refused | pass |
| Voting | Round 3: a vote one second after close is refused | pass |
| Days | Next day to Thu, Jan 14, Aftermath: the clock moved forward to 9 AM (2027-01-14T04:45 to 2027-01-14T17:00) | pass |
| Cut before release | Cut 2: 30 rushees saw no change before the release | pass |
| Release | Cut 2 was released | pass |
| Your seat | Round 1: the active seat's votes (bot) match the database (3) | pass |
| Voting | Round 1: every active's recorded votes match the database (14 actives) | pass |
| Voting | Round 1: nobody is over the vote budget | pass |
| Voting | Round 1: votes only went to rushees checked in or with an exception | pass |
| Voting | Round 1: actives who never vote have no votes | pass |
| Voting | Round 1: voting is closed | pass |
| Totals | Round 1: 15 actives saw totals after close, all equal to the database (36 votes) | pass |
| Your seat | Round 2: the active seat's votes (bot) match the database (3) | pass |
| Voting | Round 2: every active's recorded votes match the database (14 actives) | pass |
| Voting | Round 2: nobody is over the vote budget | pass |
| Voting | Round 2: votes only went to rushees checked in or with an exception | pass |
| Voting | Round 2: actives who never vote have no votes | pass |
| Voting | Round 2: voting is closed | pass |
| Totals | Round 2: 15 actives saw totals after close, all equal to the database (36 votes) | pass |
| Your seat | Round 3: the active seat's votes (bot) match the database (3) | pass |
| Voting | Round 3: every active's recorded votes match the database (14 actives) | pass |
| Voting | Round 3: nobody is over the vote budget | pass |
| Voting | Round 3: votes only went to rushees checked in or with an exception | pass |
| Voting | Round 3: actives who never vote have no votes | pass |
| Voting | Round 3: voting is closed | pass |
| Totals | Round 3: 15 actives saw totals after close, all equal to the database (36 votes) | pass |
| Check-in | Meet the Chapter: 26 recorded check-ins match the database | pass |
| Check-in | Meet the Chapter: every self check-in has a selfie | pass |
| Check-in | Meet the Chapter: nobody outside the round is checked in | pass |
| Check-in | Meet the Chapter: check-in is closed | pass |
| Check-in | Social Night: 28 recorded check-ins match the database | pass |
| Check-in | Social Night: every self check-in has a selfie | pass |
| Check-in | Social Night: nobody outside the round is checked in | pass |
| Check-in | Social Night: check-in is closed | pass |
| Check-in | Professional Night: 10 recorded check-ins match the database | pass |
| Check-in | Professional Night: every self check-in has a selfie | pass |
| Check-in | Professional Night: nobody outside the round is checked in | pass |
| Check-in | Professional Night: check-in is closed | pass |
| Check-in | Aftermath: 5 recorded check-ins match the database | pass |
| Check-in | Aftermath: nobody outside the round is checked in | pass |
| Check-in | Aftermath: check-in is closed | pass |
| Cuts | Cut 1: the pool is everyone still in (30) | pass |
| Cuts | Cut 1: everyone advanced on votes outscored everyone cut on votes (1 > -Infinity) | pass |
| Release | Cut 1 is released | pass |
| Cuts | Cut 2: the pool is everyone still in (10) | pass |
| Cuts | Cut 2: everyone advanced on votes outscored everyone cut on votes (3 > 1) | pass |
| Cuts | Cut 2: nobody cut at Cut 1 is in it | pass |
| Release | Cut 2 is released | pass |
| Release | Every rushee's released status follows the cuts released so far (30) | pass |
| Release | Release 1: 30 rushees opened their portal after the release | pass |
| Release | Release 2: 10 rushees opened their portal after the release | pass |
| Emails | Release 1: 30 emails, one for each of the 30 rushees in the cut | pass |
| Emails | Release 1: every subject is "Application update" | pass |
| Emails | Release 1: no email hints at the result | pass |
| Emails | Release 1: every email is the same text | pass |
| Emails | Release 1: every email links to the portal | pass |
| Emails | Release 1: email_log has one sent row per rushee (30) | pass |
| Emails | Release 2: 10 emails, one for each of the 10 rushees in the cut | pass |
| Emails | Release 2: every subject is "Application update" | pass |
| Emails | Release 2: no email hints at the result | pass |
| Emails | Release 2: every email is the same text | pass |
| Emails | Release 2: every email links to the portal | pass |
| Emails | Release 2: email_log has one sent row per rushee (10) | pass |
| Aftermath | No email is sent after the last release | pass |
| Audit log | Both cuts are in the audit log | pass |
| Audit log | Both releases are in the audit log | pass |
| Audit log | Approvals and revokes are in the audit log | pass |
| Members | 4 pending or revoked members saw no rushee data | pass |
| Active access | 11 active looks found nothing from another cycle | pass |
| Rushee access | 2 snooping rushees tried every screen on their phones | pass |
| Rushee access | 132 rushee snapshots found nothing a rushee may not read, comments included | pass |
| Check-in | Phone check-in under 30 seconds (13 on phones, slowest 15007 ms) | pass |
| Notes | 41 notes the bots wrote (38 kept, 3 edited, 3 deleted) match the database, tagged to their event | pass |
| Notes | No comment in the database that nobody wrote (0) | pass |
| Days | Sun, Jan 10, Registration: you were admin, and the admin bot opened, closed, cut and released nothing | pass |
| Days | Mon, Jan 11, Meet the Chapter: you were admin, and the admin bot opened, closed, cut and released nothing | pass |
| Days | Tue, Jan 12, Social Night: you were admin, and the admin bot opened, closed, cut and released nothing | pass |
| Days | Wed, Jan 13, Professional Night: you were admin, and the admin bot opened, closed, cut and released nothing | pass |
| Days | Thu, Jan 14, Aftermath: you were admin, and the admin bot opened, closed, cut and released nothing | pass |
| Days | The cycle's clock only moved forward (24 moves) | pass |
| Your screens | 45 of your screens showed only what the role may see | pass |
| Phone screens | 129 phone screens showed only what the role may see, at phone width | pass |

</details>

## Problems

None.

## Your seat

| Day | Seat | Played | Notes |
|---|---|---|---|
| 1. Sun, Jan 10, Registration | Admin | yes |  |
| 2. Mon, Jan 11, Meet the Chapter | Admin | yes | Run today pressed again 1 time: nothing new. |
| 3. Tue, Jan 12, Social Night | Admin | yes |  |
| 4. Wed, Jan 13, Professional Night | Admin | yes |  |
| 5. Thu, Jan 14, Aftermath | Admin | yes |  |
| 6. Fri, Jan 15, Bid Interviews | None | no |  |

Done in your seat: Open registration on the Cycle screen; Approve the actives on the Members screen. Deny Akeem Larson and Tomasa Jenkins, who are not in the chapter.; Close registration on the Cycle screen. Rush starts.; Open check-in for Meet the Chapter on the Check-in screen; Close check-in for Meet the Chapter on the Check-in screen once the late arrivals are in. The bots are done.; Open voting for Meet the Chapter on the Rounds screen; Close voting for Meet the Chapter on the Rounds screen when you are ready. The bots are done.; Open check-in for Social Night on the Check-in screen; Close check-in for Social Night on the Check-in screen once the late arrivals are in. The bots are done.; Open voting for Social Night on the Rounds screen; Close voting for Social Night on the Rounds screen when you are ready. The bots are done.; Make Cut 1 on the Cuts screen: set the cutoff, settle any tie by hand, then confirm. Your rushee seat, Lavinia Jerde-King, advances by your chosen path. Do not release it yet: the bar says when.; Release Cut 1: review who sees what, then release; Open check-in for Professional Night on the Check-in screen; Close check-in for Professional Night on the Check-in screen once the late arrivals are in. The bots are done.; Open voting for Professional Night on the Rounds screen; Close voting for Professional Night on the Rounds screen when you are ready. The bots are done.; Make Cut 2 on the Cuts screen: set the cutoff, settle any tie by hand, then confirm. Your rushee seat, Lavinia Jerde-King, advances by your chosen path. Do not release it yet: the bar says when.; Release Cut 2: review who sees what, then release; Open check-in for Aftermath on the Check-in screen; Close check-in for Aftermath on the Check-in screen once the late arrivals are in. The bots are done..
Cut 1 by you, Cut 2 by you.

## What the bots did

| Action | Done | Refused or failed (often on purpose) |
|---|---|---|
| check in | 64 | 31 |
| comment | 41 | 0 |
| create cycle | 1 | 0 |
| delete comment | 3 | 0 |
| door check in | 5 | 2 |
| edit comment | 3 | 0 |
| edit profile | 2 | 2 |
| participation | 3 | 0 |
| register | 30 | 1 |
| request access | 17 | 0 |
| schedule events | 1 | 0 |
| setDoorActive | 2 | 0 |
| setNewInitiate | 2 | 0 |
| sign up | 48 | 0 |
| vote | 42 | 8 |

Emails: 30 after release 1, 10 after release 2.
Notes by the bots: 41 written, 3 edited, 3 deleted.

## Slowest actions

| Action | Count | Median | 95th percentile | Slowest |
|---|---|---|---|---|
| phone check in | 13 | 130 ms | 15.0 s | 15.0 s |
| phone open /rushees | 11 | 1.0 s | 1.3 s | 1.3 s |
| phone open /portal | 22 | 893 ms | 1.2 s | 1.2 s |
| phone vote | 15 | 951 ms | 1.1 s | 1.1 s |
| phone open /rushees/:id | 14 | 932 ms | 1.1 s | 1.1 s |
| phone open /admin/cuts/1 | 2 | 992 ms | 992 ms | 992 ms |
| phone open /vote | 5 | 959 ms | 979 ms | 979 ms |
| phone open /door | 2 | 943 ms | 943 ms | 943 ms |
| phone open /admin/cuts/2 | 2 | 937 ms | 937 ms | 937 ms |
| action checkIn | 71 | 78 ms | 708 ms | 909 ms |
| page portal | 41 | 259 ms | 526 ms | 533 ms |
| page vote | 3 | 97 ms | 472 ms | 472 ms |
| page probe page | 924 | 90 ms | 272 ms | 1.5 s |
| action checkIn (probe) | 132 | 95 ms | 224 ms | 276 ms |
| page profile | 9 | 89 ms | 176 ms | 176 ms |

## Response times at peak

The busiest 10 seconds started at 2:58:41 PM: 303 requests, 30.3 a second.

| Action | Count | Median | 95th percentile | Slowest |
|---|---|---|---|---|
| phone open /portal | 7 | 1.1 s | 1.2 s | 1.2 s |
| phone open /admin/cuts/2 | 1 | 937 ms | 937 ms | 937 ms |
| phone open /admin/cuts/1 | 1 | 936 ms | 936 ms | 936 ms |
| page portal | 24 | 262 ms | 528 ms | 533 ms |
| page probe page | 210 | 98 ms | 201 ms | 279 ms |
| action checkIn (probe) | 30 | 89 ms | 127 ms | 132 ms |
| route votes (probe) | 30 | 32 ms | 65 ms | 74 ms |

Busiest 10 seconds of people using the app (check-ins, votes, portals, gallery), without the test's own probes: started at 3:00:05 PM, 36 requests, 3.6 a second.

| Action | Count | Median | 95th percentile | Slowest |
|---|---|---|---|---|
| phone open /rushees | 1 | 1.3 s | 1.3 s | 1.3 s |
| phone vote | 2 | 998 ms | 998 ms | 998 ms |
| phone open /vote | 1 | 959 ms | 959 ms | 959 ms |
| phone open /rushees/:id | 2 | 932 ms | 932 ms | 932 ms |
| page vote | 1 | 472 ms | 472 ms | 472 ms |
| page profile | 2 | 176 ms | 176 ms | 176 ms |
| db vote screen rushees | 9 | 25 ms | 170 ms | 170 ms |
| page gallery | 1 | 84 ms | 84 ms | 84 ms |
| db vote screen check-ins | 9 | 10 ms | 40 ms | 40 ms |
| route votes | 5 | 15 ms | 20 ms | 20 ms |
| db other votes | 2 | 10 ms | 10 ms | 10 ms |
| db admin reads votes | 1 | 3 ms | 3 ms | 3 ms |

## Errors

2 requests failed or timed out:
- action checkIn, signal dropped on purpose: 2

## Stages

- Registration: 1 min 7 s
- Meet the Chapter live: 1 min 55 s
- Social Night live: 1 min 48 s
- Cut 1 made, not released: 0 min 17 s
- Cut 1 released: 0 min 4 s
- Professional Night live: 1 min 45 s
- Cut 2 made, not released: 0 min 20 s
- Cut 2 released: 0 min 4 s
- Aftermath live: 0 min 41 s

## Notes

- Sign in limits: local Supabase Auth does not enforce its per address limits here, so the run needed no change. It refuses to run if a sign in is rate limited.
- The admin bot is a local only real admin account (rush.bot.admin@g.ucla.edu), because test personas can never be admins.
- Bots sign in with their own email code from Mailpit and act with their own session. The service role only reserves persona emails, links accounts, moves the test clock and reads at the end to compare.
