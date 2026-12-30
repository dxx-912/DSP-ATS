# DSP ATS

One web app that runs the full UCLA Delta Sigma Pi rush cycle, from registration to bids and rejection calls. It replaces Airtable, Google Forms, Google Sheets and Kahoot. Target: January 2027 rush, with 150 to 200 rushees, about 50 actives and 3 admins (President, VP, Rush Chair).

Every rushee has one profile that builds up across five rounds. Every feature either adds to that profile or reads from it.

## How to use this file

- This file says what the product must do. If it disagrees with anything in `docs/` or with existing code, this file wins. Fix the other one in the same change. Known differences are listed under "Where this overrides docs/".
- Read before working:
  - `docs/access-control.md` before touching any table, route or storage bucket
  - `docs/data-model.md` for tables and relationships
  - `docs/design.md` before building any screen
  - `docs/rubric.md` for the interview rubric
  - `AGENTS.md` for the Next.js version rules
- Implementation choices are yours. The flows, permissions and acceptance checks here are not. If something is missing or contradictory, ask Daniel.
- Work on one build step at a time (see "Build order"). Meet its checks, then stop and summarize what you built and what you need from Daniel.

## Stack and commands

Next.js (App Router, TypeScript) on Vercel. Supabase for Postgres, Auth, Storage and Realtime. Resend for email.

- `pnpm dev:local`: app on local Supabase
- `pnpm db:reset`: reapply migrations and seed the demo cycle
- `pnpm db:types`: regenerate types after a migration
- `pnpm test`, `pnpm typecheck`, `pnpm lint`
- `pnpm test:phone`: browser checks at phone size, on local Supabase
- `pnpm build && pnpm check:bundle`: build, then fail if a secret is in the browser bundle

## The five rounds

These are defaults. Admins can change them per cycle.

| Round | Event | Voting | After the round |
|---|---|---|---|
| 1 | Meet the Chapter | 3 votes per active | No cut |
| 2 | Social Night | 3 votes per active | Cut 1: about 80 to 100 advance, ranked on Round 1 plus Round 2 votes |
| 3 | Professional Night | 3 votes per active | Cut 2: about 40 advance, ranked on Round 3 votes, earlier rounds shown |
| 4 | Aftermath | None | Everyone advances |
| 5 | Bid Interviews | Application and rubric | Deliberation, then 10 to 15 bids, then calls |

**Cutting and releasing are always two separate steps.** A cut changes internal status only. Rushees see nothing new, anywhere, until an admin releases it.

## Rushee flow

A rushee only ever sees their own profile, application, booking and released status.

1. **Sign in.** UCLA email only. Choose "I'm rushing".
2. **Register before rush starts.** Name, preferred name, pronouns (optional), year, major, phone and a photo. Editable until Round 3 starts. Registration is refused when an admin has closed it.
3. **Portal.** Shows their profile, released status and the next thing to do.
4. **Check in, Rounds 1 to 3.** In the portal at the door, enter the event code and take a selfie on the same screen. Both are required. Then a clear "You're checked in" state.
5. **Check in, Round 4.** Event code only. There is no check-in for Bid Interviews.
6. **After a release.** An "Application update" email links to the portal. The email never hints at the result. The portal shows one of:
   - **Moving on:** the next event with time and place.
   - **Not moving forward:** a short, kind message. No application, booking or check-in. No vote count, reason or names. No phone call if this happens before Bid Interviews.
7. **Apply.** The application opens the moment Cut 2 is released, for everyone moving on to Aftermath. Their portal then shows both the Aftermath details and the open application. Short answers, resume PDF, transcript PDF. Drafts save automatically. Submit before the deadline, 11:59 PM Pacific on the day of Aftermath by default. An admin can reopen it.
8. **Book an interview.** Pick exactly one open slot, reschedule until the booking deadline, then see time and room in the portal.
9. **Interview.** Nothing to do in the app.
10. **Final decision.** They get a phone call, bid or no bid. The portal shows the final status only after the call is logged, or after an admin releases in bulk past a deadline.

## Active flow

1. **Sign in and wait for approval.** UCLA email, choose "I'm an active". Until an admin approves them, they see only their own pending status and no rushee data.
2. **Browse.** A phone gallery of rushees in the current round, with photo, name and search. Show that event's check-in selfie, and fall back to the registration photo.
3. **Open a profile.** One page with photos, basic info, attendance, vote totals for closed rounds, comments, application and resume, locked interview scores and pipeline status. Never the transcript.
4. **Vote, Rounds 1 to 3.** While voting is open, split the vote budget however they like, including all 3 on one person. Change it until close. Each round has a fresh budget. Only rushees checked in to that event can receive votes, unless an admin makes an exception.
5. **See totals after close.** While a round is open, nobody sees tallies. After close, totals only. Nobody ever sees who voted for whom, except their own votes.
6. **Comment at any time** on any rushee in the current cycle, with their name shown. They can edit or delete their own. The box says "Visible to all actives. Keep it professional."
7. **Sign up to interview.** Take slots that do not overlap and are not full.
8. **Interview and score.** See the question list, the rushee's profile, notes and the rubric. Score Professionalism, Drive, Contribution, Brotherhood and Character from 1 to 5. A 1 or 5 needs a one line reason. Give one overall recommendation: Strong Bid, Bid, Unsure or No Bid. They see the other interviewers' evaluations for that rushee only after submitting their own. Editable until an admin locks scoring.
9. **Deliberate.** See the current rushee on their phone and vote Bid, No Bid or Abstain while voting is open. Results stay hidden until the admin reveals them.
10. **Make assigned calls.** "My calls" lists name, photo and phone. Log each attempt as Called, Voicemail or No answer, plus a note.

Actives use this on phones at crowded events with weak signal. Keep pages small and resize photos on the phone before upload.

## Admin flow

Admins can do everything an active can, plus run the cycle.

1. **Set up.** Create a cycle with events, dates, locations, vote budgets, status messages, application questions, interview questions and rubric criteria. Rubric criteria lock once the first evaluation is submitted. Only one real cycle is active at a time. A cycle cannot be activated until Round 3 has a start time, because profile edits close then.
2. **Manage members.** Approve or revoke actives, promote to admin, flag new initiates. The last admin cannot be removed.
3. **Open and close registration.** Close it when rush starts.
4. **Run the door.** Open check-in for one event, show the code, change the code at any time, watch a live count. An admin, or a door active they pick, can check someone in by name. Manual check-in does not need a selfie, because someone is looking at the person. If someone cannot check in, the door only sees "Not on the list for this event", whatever the reason.
5. **Run voting.** Open and close each round. While open, see only how many actives have voted.
6. **Make the cut.** See rushees ranked on the right rounds, with votes per round, attendance, comment count and ties highlighted. Set a cutoff or pick people one by one, then confirm.
7. **Release.** Review who will see what, then release. This updates portals and sends the emails. The Cut 2 release also opens the application for everyone moving on, with no extra step. Moving from Aftermath to Bid Interviews needs no release and no email.
8. **Review applications.** Admins can open transcripts. Every view is logged.
9. **Schedule interviews.** Enter rooms and who reserved them, then generate slots, 30 minutes each by default. Every slot needs at least 3 interviewers and holds at most 5. See rooms by time, with slots under 3 flagged. If someone drops out and a slot falls under 3, the booking stands, the interview goes ahead and the slot stays flagged so an admin can fill it.
10. **Track evaluations.** See which are missing and from whom. Lock scoring when all are in. Once locked, averages and recommendation counts show to all actives. Show the number of interviewers next to each average.
11. **Run deliberation.** Set the order. Control next, previous, skip, open vote, close vote, reveal, revote and record decision. The projector view shows one rushee at a time, with interviewer notes hidden by default and never a transcript.
12. **Run calls, only after Bid Interviews.** Mark each bid as called. Split rushees who interviewed and got no bid evenly among callers, new initiates by default, and adjust by hand. See every interviewed rushee not yet contacted. Target: all contacted within 48 hours of deliberation.

## Security rules, never break these

A past rush leaked a spreadsheet to rushees. Treat every item as a release blocker.

1. Access is enforced in the database with Row Level Security, never only in the UI. Every table has RLS, policies and tests.
2. Rushees can never read votes, tallies, scores, comments, other rushees, internal pipeline status or an unreleased decision. Error messages and refused actions must not reveal one either.
3. Individual votes are anonymous to everyone, admins included. A voter can read their own.
4. Transcripts are readable by the rushee who uploaded them and by admins only, by table and by storage path.
5. Storage buckets are private. Files open through signed URLs that expire within minutes, after a role check.
6. Only UCLA accounts can sign in (ucla.edu and g.ucla.edu), enforced server side.
7. The Supabase secret key stays in server code. Never in the browser or a `NEXT_PUBLIC_` variable.
8. Emails never contain decision content. Subject: "Application update". Body: a link to the portal.
9. Write to `audit_log`: cuts, releases, final decisions, exports, transcript views, role changes.
10. Actives see the active cycle only. Admins see the current cycle and the two before it. Older data is purged.

## Conventions

- Store times in UTC. Display in America/Los_Angeles.
- Vote budgets, slot booking, advancing rushees and deliberation votes go through Postgres functions or transactions, not chained client calls.
- Schema changes are migrations committed to the repo.
- Never use `'use cache'` on anything that reads user data.
- Get the cycle and the current time from `getActiveCycle()`, so test cycles keep working.
- Keep the seed and test cycles at real scale, and extend them with every feature.
- UI copy is plain and short. No em dashes.

## Build order

As of Dec 29, 2026. Check the code and `git status` before trusting this list.

**Exists:** sign in, roles, approval, cycle setup, registration, rushee portal, test cycles up to Aftermath, check-in by code and selfie, manual check-in and undo, the gallery of the current round, the rushee profile page, voting in Rounds 1 to 3, both cuts, releases and the "Application update" email, comments on the rushee profile, and the application: questions and deadline on the Cycle screen, the form with autosave, resume and transcript uploads, the admin Applications screen, and reopening. The test rush (`pnpm test-rush`, spec in `docs/test-rush-spec.md`) plays a whole rush with bots, or day by day with Run today and Next day and a seat locked per day. `docs/flow-audit.md` has the detail, step by step.

Must ship before rush, in this order:

1. Check-in, gallery and profile (done)
2. Voting, cuts, release and the "Application update" email (done)
3. Application and file uploads (done, except that test rush bots do not apply yet)
4. Interview evaluation
5. Bid marking and rejection call list
6. Security review, then a full dry run with real actives at least one week before Round 1

Should ship, in this order, before the dry run if time allows: interview booking and rooms, live deliberation. (Comments are done.) Evaluation must work even if self booking is not built, with an admin assigning rushees and interviewers to slots by hand.

After rush: re-rusher badge, CSV export, audit log viewer, retention purge.

Test cycle dates in the repo put rush on January 11 to 15, 2027.

## Acceptance checks

| Feature | Done when |
|---|---|
| Accounts | A non UCLA email is refused. A pending active sees no rushee data. |
| Registration | A rushee can register and sees only their own portal. |
| Check-in | Takes under 30 seconds on a phone. In Rounds 1 to 3 the database refuses a code without a selfie. A rushee not released into the round cannot check in. |
| Gallery and profile | 200 photos load smoothly. An active finds everything about a rushee on one page. |
| Voting | 50 actives can vote at once. Nobody can exceed the budget or vote after close. |
| Cuts and release | A rushee sees no change before release. No email contains a decision. |
| Comments | Every active sees a comment on the profile. No rushee can read it. |
| Application | It opens on the Cut 2 release, only for rushees moving on. An active cannot reach a transcript by any route. Every admin view is logged. |
| Scheduling | No room, interviewer or rushee can be double booked. A 6th interviewer is refused. Slots under 3 are flagged. |
| Evaluation | An interviewer cannot see other scores before submitting their own. |
| Deliberation | A simulated vote with 50 people updates live and stays hidden until reveal. |
| Calls | An admin sees at a glance every interviewed rushee not contacted. Rushees cut earlier never appear on a call list. |

### End to end walkthroughs

Extend test cycles through Round 5 and calls as those features land. Before the dry run, all four must pass on a phone sized screen.

1. **Rushee who gets a bid.** Registers, checks in to Rounds 1 to 4, is released after both cuts, applies, books, interviews, gets a bid call, then sees the final status.
2. **Rushee cut after Round 3.** Same as above through Round 3. Is cut at Cut 2 and sees no change. After release, gets the same email as everyone else and the portal says not moving forward. Cannot apply, book or check in again, and is on no call list.
3. **Active.** Is approved, browses, votes in three rounds, comments, interviews, scores blind, deliberates, logs a call. At no point can they open a transcript or see an open tally.
4. **Admin.** Runs the whole cycle above from setup to the last logged call, using only this app.

## Where this overrides docs/

No known differences as of December 16, 2026. If you find one, this file wins: fix the doc in the same change, or list it here until you can.

## Open decisions

Use the default and keep it easy to change. Do not treat these as settled.

| Question | Default for now |
|---|---|
| Who breaks a tie at the cutoff? | Highlight the tie and make an admin choose. Never break it automatically. |
| Is Cut 1 fair to someone who missed Round 1? | Rank on combined votes and show attendance beside them. |
| Interview questions | Admin editable, with placeholder text in the seed. |
| Is the rubric approved? | Seed `docs/rubric.md` as a draft. |
| What are rushees told at registration about their data? | Ask Daniel for the wording before launch. |

## Out of scope

Coffee chats, waitlists, declined bids, conflict of interest handling, national DSP reporting, native mobile apps, reminders to actives, and next steps after a bid is accepted.
