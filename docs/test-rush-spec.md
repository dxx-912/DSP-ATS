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
