# Test rush spec

The spec Daniel gave for the test rush tool, saved verbatim so a future session can recover from it. Progress and run results live in `docs/test-rush-report.md`.

---

Build a test rush I can play from any seat: rushee, active or admin. Bots fill every other seat. Read CLAUDE.md first and reuse test cycles, personas and the Admin, Active and Rushee view switch.

Starting a run:
- From the Testing screen or one command, I pick a seat, a seed, a pace and the size: 200 rushees and 78 actives by default.
- My seat is a real persona in the cycle. I use the normal app through the view switch, with no special screens. Bots never act for my seat.
- When I play a rushee, I can pick my path: bid track, cut at Cut 1, cut at Cut 2, or let the votes decide. The admin bot's cuts must respect it.
- I can switch seats between stages, and the run continues.

The admin bot:
- When I am not admin, a bot runs the whole cycle: opens registration, check-in and voting, closes them, makes cuts, settles ties and releases.
- It makes these choices from the real votes, through the same functions the admin screens use. Never write results directly.

Pace and control:
- Three paces: real time, fast (each event takes a few minutes), and step, where nothing moves until I press Next.
- A small control bar on every screen during a run shows the stage, what is happening, how many bots have acted, and what I still need to do. It has pause, resume and Next.
- The admin bot waits for me to do my part, such as check in, vote or release, up to a deadline it shows. Then it goes on without me, and I count as a no show or non voter.

Bots:
- Each bot signs in as its own persona and uses only its own permissions, through the same server actions or database functions the app uses. Never use the service role to act for a bot.
- About 12 bots tap through real phone sized browsers. The rest are lightweight.
- Rushees vary: strong, average, no show, late, misses Round 1, wrong code, no selfie, double taps, drops connection mid check-in, tries to see others or their own result early.
- Actives vary: vote early, change votes, vote at the last second, never vote, try to overspend, vote for someone absent, work the door, try to see open tallies.
- Cover registration, active approval, all check-ins, voting, both cuts, both releases, emails and Aftermath.

Checks:
- Every seat keeps a record of what it did and saw, mine included. At the end, compare those records with the database. Every vote, check-in, total, cut and email must match.
- Before each release, every rushee bot checks that nothing it can reach has changed.
- Any broken rule in CLAUDE.md is a failure, even if nothing crashed.
- When I play a rushee or active, also check that my screens only ever showed what that role may see.
- Save a report to docs/test-rush-report.md: my seat and path, pass or fail per flow step, errors, slowest actions and response times at peak.

Safety:
- Local Supabase and Mailpit only. Refuse any other host. Run a production build. Raise sign in limits for this local run only.
- Leave room to add applications, interviews, deliberation and calls later.

Before handing it over:
- Run it in fast pace three times, with an empty seat standing in for me each time: once as admin, once as active, once as a rushee. Fix only the test tool.
- Prove the checks work by breaking a rule on purpose in a throwaway copy and confirming the run fails.
- Then stop and show me the app problems it found, and how to start a run from each seat.

---

## Progress (Dec 19, 2026)

Kept up to date as work lands. Check `git log` on the test-rush-wip branch too.

Done before Dec 19: everything under "Starting a run", "The admin bot", "Pace and control", "Bots" and "Checks", except the items below. Earlier full runs (Dec 18, 200/78, fast, empty seat): admin failed, active failed, rushee passed. A rule-break proof run failed as it should.

To do, in order:
1. Seat switching. The report showed only the last seat. Leaving a seat mid-stage left nobody to play it and logged a false "missed". Stopping a run needed the admin seat. Fix: seat history, the seat's bot takes over what is left when you leave, Stop on the bar.
2. Check the Rushee and Active view buttons on a run's cycle ("no account for that view" after a run ended).
3. Snooping rushees try on their phones too.
4. More CLAUDE.md rules as checks: storage privacy, non-UCLA sign-in refused, actives see the active cycle only.
5. Short runs (30/15) until clean, then three full fast runs with an empty seat (admin, active, rushee), then a rule break in a throwaway copy, then the summary.

Dec 19: steps 1 to 4 are done. A browser script played the person (.test-rush/scratch/seat-play.mts, not committed): it took the rushee seat, registered, switched to active, back to rushee to check in with the code on the bar, voted as active in Round 2, then sat idle. Quick 30/15 run passed, 98 checks. The "no account for that view" error did not come back. The old scripts' "I'm rushing" taps hit the bar's to-do text, not the link.

Hand-off runs, Dec 19 (200/78, fast, empty seat). Reports kept in .test-rush/200x78-<seat>-<run>.md:
- Admin: passed, 121 checks, 21 min. (A first try stopped in Aftermath when OrbStack quit and local Supabase went away.)
- Active: passed, 118 checks, 15 min.
- Rushee: passed, 121 checks, 16 min. Its report is docs/test-rush-report.md.

Rule-break proof, Dec 19: a copy of the code (not committed, in a temp folder) had the portal read the internal pipeline with the service role and show "Early look: not this time" after a cut was saved, and the email subject say "congratulations". A 30/15 run failed with exactly six checks: "Cut before release" at both cuts, and the email subject and hint checks at both releases. The proof found two test tool bugs, now fixed: the hint check missed word forms like "congratulations", and the audit check read only the first 1000 log rows. A clean 30/15 run after the fixes passed, 93 checks.

Sign-in limits: local Auth does not enforce `sign_in_sign_ups` (283 sign-ins in about a minute worked), so the run changes nothing and stops if a sign-in is rate limited.

---

# Day by day spec (Dec 19, 2026)

The second spec Daniel gave, saved verbatim.

---

Add two buttons to test cycles, on the Testing screen and on the test rush bar, plus a seat choice for each day. Read CLAUDE.md and docs/test-rush-spec.md first, and reuse the test rush bots.

First, build comments (notes), since the bots need them:
- Follow the Active flow and Comments rules in CLAUDE.md: any active can comment on any rushee in the current cycle, with their name shown, and can edit or delete their own. Admins can delete any.
- Show them on the rushee profile, newest first, tagged to the event if added during one. The box says "Visible to all actives. Keep it professional."
- Rushees can never read them, by any route. Add tests.

Seat for the day:
- Each day I pick one seat: admin, active or rushee. I play it through the normal app with the view switch.
- The seat locks for that day. The view switch cannot change it until I press Next day. It can be different every day.
- Bots play the other two roles. Other people in my own role are still bots: if I am an active, the other actives are bots. If I am a rushee, the other rushees are bots. Bots never act for me.
- When I am a rushee, keep the path choice from the test rush (bid track, cut at Cut 1, cut at Cut 2, or let the votes decide), set once per cycle.

Button 1, "Run today": Plays out the day's event with the bots, in three parts the bar shows as it goes: 1. Before: check-in opens and rushees check in, with code and selfie in Rounds 1 to 3, including late arrivals and mistakes. 2. During: actives write short, professional, fictional notes on rushees they met. 3. After: voting opens, actives vote, and voting closes.
- If I am admin, nothing opens or closes until I do it on the admin screens. The bar says what I need to do next, and the bots react when I do it.
- If I am an active or a rushee, the admin bot opens and closes everything. It waits for my part, up to a deadline shown on the bar, then goes on without me.
- Skip parts that do not apply. Aftermath has check-in only. On a day with no event, do nothing and say so.
- Running it twice the same day adds nothing new.

Button 2, "Next day": Moves the test cycle's simulated time to 9 AM the next day, closes anything still open, unlocks the seat and asks me to pick the next one. Does not cut or release. If a cut is due before the next event, the bar says so. If I pick admin that day, I make it on the admin screens. Otherwise the admin bot makes and releases it when I press Run today, before check-in. Refuse to go past Bid Interviews for now, and never go backwards.

Rules: Bots use only their own permissions, as the test rush does. Local Supabase only. Add both buttons to the test rush checks, so votes, check-ins and notes are compared with the database, and the report lists my seat each day. Test it on a 30 rushee and 15 active cycle from Registration to Aftermath, three times: admin every day, active every day, and a mix where the seat changes each day. Commit in small steps, update the spec and CLAUDE.md, then stop and summarize.

---

## Day by day progress (Dec 19, 2026)

Done:
- Comments on the rushee profile (table `comments`, functions `add_comment`, `edit_comment`, `delete_comment`, `rushee_comments`, `comment_counts`), with RLS tests in `tests/rls/comments.test.ts`. The cut board shows each rushee's comment count.
- Day by day runs: "How to play: Day by day" on the Testing screen. Days run from the day before Round 1 (Registration) to Bid Interviews. The seat lock, Run today and Next day are enforced by `test_run_command` in the database (tests in `tests/rls/test-rush-days.test.ts`), and the view switch refuses another seat while it is locked.
- The day's day 1 is Registration. Event days play Cut and release (when due), Before, During and After. Aftermath stops after check-in. Bid Interviews says it is not in the test rush yet. Run today twice adds nothing, and the check proves it.
- Checks: notes against the database (edits, deletes, event tags, nothing stray), each day's seat (no admin bot step on an admin day, no bot step for the seat persona on an active or rushee day), the clock never going back. The report has a table of days with the seat and what was played.

Runs, Dec 19, 30 rushees and 15 actives, quick, a browser script playing the person at phone size through the normal screens (.test-rush/scratch/days-play.mts, not committed):
- Admin every day: passed, 100 checks. Run again with cuts that really cut (Cut 1 kept 10 of 30, Cut 2 kept 5, the person's rushee kept in by hand): passed, 99 checks.
- Active every day (path: votes decide): passed, 105 checks.
- Mix (rushee, admin, active, admin, rushee; bid track): passed, 107 checks.

App problems the runs found, fixed:
- In admin view of a test cycle the Cycle screen listed only real cycles, so the test cycle's registration could not be opened there.
- After Next day the view switch stayed locked until a page reload. The bar now reloads the page when the day or seat changes.
- The cut to-do named the rushee seat by the bot's planned name, not the name the person registered with.

Not done: Bid Interviews and later days, since applications and interviews are not built.
