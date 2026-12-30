# Flow audit

First checked on December 16, 2026 against CLAUDE.md, at commit `1ca87e9`. Rows marked **Fixed** were updated later the same day. Everything else is as first found.

## Fix log

**Step 1, security** (migration `20261216000003_access_fixes.sql`, tests in `tests/rls/access-fixes.test.ts`)

| Item | Now | Proof |
|---|---|---|
| Storage links | The photos bucket has no access policies, so no signed in user can read, link, upload or delete. The server asks the database whether this person may see the photo, then makes a 10 minute link. | The 1 year link attempt is refused for signed out, no role, the rushee in the photo, another rushee, pending, revoked, approved active, new initiate and admin. The test fails if the old policy is put back. |
| Past cycles | Admins read the current cycle and the two before it, across every table, the vote totals and photos. Drafts and test cycles stay readable. | Four closed cycles: the first two are readable, the older two are not, in 11 separate checks. |
| Round 3 edit lock | A trigger on `profiles` refuses direct updates too, and stays on after the cycle closes. | Each of the four fields is refused directly, and so is the function. |
| Event edits | Edits and deletions are logged with old and new values. Once voting has opened, the vote budget is fixed and the round cannot be deleted. | Tests for open and closed voting, plus a save on the Cycle screen that wrote one log row. |
| Activation | Refused until Round 3 has a start time. An active cycle cannot lose it. | Tests, and the message seen on screen. |

**Step 2, check-in, gallery and profile** (migration `20261216000004_selfie_and_door.sql`, tests in `tests/rls/check-in.test.ts`, `door.test.ts`, `gallery.test.ts` and the browser suite in `tests/phone`)

| Item | Now | Proof |
|---|---|---|
| Code and selfie | Rounds 1 to 3 need both, in the function and in the table. The selfie must be their own, stored, and from that round. Round 4 takes the code only. Bid Interviews have no check-in. | Database tests for each round and each wrong selfie. Done in a browser at phone size. |
| Manual check-in | Admins and the door actives they pick search by name. No selfie. | Database tests for every role, and five reasons that all give the same message. Done in a browser as a door active. |
| Gallery | Only rushees in the current round, this event's selfie first, then the registration photo. Lists load a 256px copy. | In a 200 rushee test cycle at Round 3, it showed the 90 who made Cut 1: 40 with that night's selfie, 47 with their registration photo, 3 with no photo, and none from another round. Checked again in `pnpm test:phone`. |
| Profile page | Photos, details, attendance, vote totals for closed rounds and pipeline status on one page. | Opened from the gallery in a browser. |
| Cycle screen | Fits a 390px phone. The same page with the old layout was 548px. | Every member, admin and rushee screen is measured by `pnpm test:phone`, and Save and the registration switch are tapped. |

Speed, on the production build with a throttled phone (1.6 Mbps down, 0.75 up, 150 ms delay, 4x slower processor), nothing else running, two runs each:

- **Check-in:** 3.3 seconds from opening the portal to "You're checked in", with scripted typing and a 1.3 MB photo. Taking the photo is extra.
- **Gallery:** 200 people. Names in 0.6 seconds, the first screen of photos in 1.1 seconds, and all 196 photos by 7 seconds after a full scroll. None failed. The small copies average 4 KB. The demo portraits are enlarged from 128px, so real photos will be somewhat bigger.

Not tested: a real phone's camera. The automated browser picks a file instead.

**Step 3, voting, cuts, release and the update email** (migrations `20261216000005_undo_check_in.sql`, `20261216000006_voting.sql` and `20261216000007_cuts_and_release.sql`, tests in `undo-check-in.test.ts`, `voting.test.ts`, `cuts.test.ts`, `release-emails.test.ts`, `test-cycles.test.ts`, `tests/ballot.test.ts`, `tests/cuts.test.ts` and `tests/phone/rounds.phone.ts`)

| Item | Now | Proof |
|---|---|---|
| Door undo | Admins can undo a check-in after a confirm. Votes for that person in that round go back to the voters. Refused once voting has closed. Logged. | Database tests for every role and voting state. Done in a browser with the confirm. |
| Voting | Admins open and close each round, one at a time, and closing is final. The database enforces the budget, the open round and who can receive votes, with admin exceptions. | 50 actives voted at the same moment, and 25 votes raced a close. No budget was passed and no late vote was kept. |
| Weak signal | Each save replaces the whole ballot and can be repeated safely. The screen says "saved" only after the database answers. | In a browser: no signal, and a reply lost after the save. Neither double counted or showed a false "saved". |
| Tallies | Nothing while a round is open, totals only after close, never who voted. | Database tests for every role. Admins see only how many have voted. |
| Cuts | Cut 1 ranks on Rounds 1 plus 2, Cut 2 on Round 3 with earlier rounds shown. Refused until those rounds are closed. A tie at the cutoff has to be settled by hand. Can be changed until released. | Database tests for each refusal. In a browser, "Save the cut" stayed off until each tied person was chosen. |
| Release | A separate step: preview of both messages, the names and the email, then a confirm. Cut 2 shows Aftermath and the open application together, with "The form is coming soon". | In a browser, the portals of a rushee staying and one leaving did not change after the cut, after changing it, or before the confirm. |
| Rushee probe | Nothing a rushee can reach changes before release. | Two rushees read every table, tried joins and other people's IDs, and called every function they may call except the one that edits their own profile. Answers and errors were identical before and after an unreleased cut, and after changing it. After release only their own release changed, plus the check-in answer for the one moving on. |
| Email | Everyone in a release gets the same email. Local goes to Mailpit. Elsewhere goes through Resend, only to UCLA addresses, never to test personas. | All copies in Mailpit were identical, one each, after three senders ran at once and after a retry. |
| Email failures | The release stands. Admins see who was missed and can send again. An email that may have arrived is sent again only while Resend still remembers its key, so it cannot arrive twice. | Tests with no mail server, lost replies, a server error, too many requests, a bad key and the daily limit. Resend was a stand-in, so a real Resend send has not been tried. |
| Test cycles | Cut and release are separate stages, through the Cut 2 release and Aftermath. Cuts made by hand are kept. | A 200 rushee, 79 active cycle went through every stage. Cut 1 moved on 90 and Cut 2 moved on 41, with 200 and then 90 emails in Mailpit, one each. |

Checks after this step: `pnpm test` 217 of 217 in 14 files, `pnpm test:phone` 16 of 16, `pnpm typecheck`, `pnpm lint`, the production build and `pnpm check:bundle` all pass.

**Status:** Pass, Partial, Fail, Not built, Could not test. A Pass means a test covered it or it was done by hand and the result was seen.

**How it was tested**

- Local Supabase only. The hosted project was never contacted and no real email was sent. Sign in codes went to Mailpit.
- The app ran from a copy of the repo, because a dev server for this folder was already running on port 3000.
- Browser checks used Chrome at 390 x 844 with touch. Three admin checks used a desktop width and say so.
- "Probe" means a direct call to the local API, storage or database as that role, skipping the app.
- A 200 rushee, 79 active test cycle was made on the Testing screen and moved from Registration to Professional Night.

## Automated checks

As first found. The current results are at the end of the fix log.

| Check | Result |
|---|---|
| `pnpm typecheck` | Pass |
| `pnpm lint` | Pass |
| `pnpm test` | Pass, 116 of 116 in 5 files |
| `pnpm build` | Pass, run in the copy with local keys |
| `pnpm check:bundle` | Pass. A separate search for the local secret key also found nothing. |

There were no failures. The suite has no browser tests and no tests for features that are not built.

## Rushee flow

| Step | Status | Evidence | What is missing |
|---|---|---|---|
| 1. Sign in | Pass | Gmail was refused on screen. A UCLA address got a code and reached the "I'm rushing" choice. `phase0.test.ts` "sign in is UCLA only". | See security rule 6 about proving the address. |
| 2. Register | Pass | Registered on screen with every field. Refused without a photo. Edited the major before Round 3. With registration closed, a new user saw "Registration is not open". **Fixed:** after Round 3 starts, edits are refused through the function and directly. | |
| 3. Portal | Pass | Saw profile, released status, next event and check-in card in Rounds 1 to 3. **Fixed:** after the Cut 2 release it shows Aftermath and the open application together. | The application form and booking come with those features. |
| 4. Check in, Rounds 1 to 3 | Pass | **Fixed.** Code and selfie on one screen, and the database refuses either alone. Done in a browser for Round 2, and in the database for Rounds 1, 2 and 3. | Try the camera on real phones. |
| 5. Check in, Round 4 | Pass | **Fixed.** A rushee released into Round 4 checked in on screen with the code only. |  |
| 6. After a release | Pass | **Built.** Both releases done on screen. Someone moving on saw the next event with time and place. Someone cut saw the kind message and nothing else. Each got one identical email in Mailpit. | Send one real release through Resend before launch. |
| 7. Apply | Pass | **Built.** On a phone screen: typed with no signal, saved when it came back, uploaded both PDFs, submitted, and an admin reopened it. A file that is not a PDF is refused. `applications.test.ts`. | Try uploads on real phones. |
| 8. Book an interview | Not built | No slot or booking tables. | All of it. |
| 9. Interview | Could not test | Nothing for the rushee to do, and the app cannot reach Round 5. | |
| 10. Final decision | Not built | No calls or final release. | All of it. |

## Active flow

| Step | Status | Evidence | What is missing |
|---|---|---|---|
| 1. Sign in and wait | Pass | A new active landed on the pending page from all 11 URLs tried. Probes returned only their own profile and member row. After an admin approved them on screen, they reached Home. | |
| 2. Browse | Pass | **Fixed.** Shows only rushees in the current round, with that event's selfie first. | |
| 3. Open a profile | Partial | **Built.** Photos, details, attendance, vote totals for closed rounds, comments and pipeline status. | Application, resume and interview scores come with those features. |
| 4. Vote | Pass | **Built.** Voted on a phone screen, changed it, lost signal and saved again. The database refuses everything over budget, after close or for someone not checked in. | |
| 5. See totals after close | Pass | **Built.** The Vote tab shows totals for closed rounds and nothing while open. `voting.test.ts` covers every role. | |
| 6. Comment | Pass | **Built.** On the rushee profile, newest first, with the author's name and the event if added during one. Authors edit and delete their own, admins delete any (logged). `comments.test.ts` checks no rushee, pending member or anon can read one by table, function or count. | |
| 7. Sign up to interview | Not built | `/interviews` is a 404. | All of it. |
| 8. Interview and score | Not built | No evaluation tables. | All of it. |
| 9. Deliberate | Not built | `/deliberation` is a 404. | All of it. |
| 10. Make assigned calls | Not built | `/calls` is a 404. | All of it. |

## Admin flow

| Step | Status | Evidence | What is missing |
|---|---|---|---|
| 1. Set up | Partial | Created a draft cycle (5 events, 6 messages), then edited an event and a status message, at desktop width. Tests cover one active cycle at a time. | Application questions, interview questions and rubric criteria. |
| 2. Manage members | Pass | Approved at phone width. Flagged as new initiate, promoted, demoted and revoked at desktop width. The revoked member's open session lost access. `phase0.test.ts` "cannot remove the last admin". | |
| 3. Open and close registration | Pass | Worked at desktop width, and a new user was then refused. **Fixed:** the Cycle screen fits a phone, and the switch and Save work by tapping. | |
| 4. Run the door | Pass | Opened check-in, saw the code and count, changed the code, switched events. **Fixed:** manual check-in by name, and an admin can pick door actives. | |
| 5. Run voting | Pass | **Built.** Opened and closed a round on the Rounds screen, with a live count of who has voted and no tallies. | |
| 6. Make the cut | Pass | **Built.** Made Cut 1 with a tie, changed it, then made Cut 2, all at phone size. Each row shows its comment count. | |
| 7. Release | Pass | **Built.** Reviewed and released both cuts at phone size. Double release and retries sent nothing twice. | Send one real release through Resend before launch. |
| 8. Review applications | Pass | **Built.** The Applications screen lists who has submitted. Opening a transcript wrote one log row each time. | |
| 9. Schedule interviews | Not built | No rooms or slots. | All of it. |
| 10. Track evaluations | Not built | No evaluations. | All of it. |
| 11. Run deliberation | Not built | No deliberation tables or screens. | All of it. |
| 12. Run calls | Not built | No call tables or screens. | All of it. |

## End to end walkthroughs

None of the four can be finished yet.

| Walkthrough | Status | How far it got |
|---|---|---|
| 1. Rushee who gets a bid | Partial | Registration through Round 3 check-in, without selfies. **Updated:** now through both releases and the Aftermath check-in. Stops at the application form. |
| 2. Rushee cut after Round 3 | Partial | **Updated:** cut at Cut 2, saw no change, then got the same email and the right message. The application, booking and call list do not exist yet. |
| 3. Active | Partial | **Updated:** approval, browsing and voting. Never saw an open tally. |
| 4. Admin | Partial | **Updated:** setup through the Cut 2 release. Everything from applications onward is missing. |

## Security rules

| Rule | Status | Evidence | What is missing |
|---|---|---|---|
| 1. Access enforced in the database | Pass | Every table has RLS and a policy (`phase0.test.ts`). Signed out visitors were refused on all 12 tables. Rushee, pending and active writes to protected tables were refused. **Fixed:** the Round 3 edit lock now holds against direct updates. | Repeat for each new table. |
| 2. Rushees cannot read internal data | Pass | A rushee read only their own rows. Joins, filters and other people's IDs returned nothing internal. Everything they could read, and five refusal messages, were identical before and after an unreleased cut. So was the portal text. `check-in.test.ts` covers the check-in refusal. **Updated:** `cuts.test.ts` now repeats the whole probe on every table and function. | Repeat for each new table. Two small items are listed under "Leak risks". |
| 3. Votes are anonymous | Pass | Another active and an admin each read 0 of other people's votes. `phase1.test.ts` "everyone reads only their own vote rows, admins included". **Updated:** undoing a check-in does not say how many votes went back, since that would be an open tally. | |
| 4. Transcripts | Pass | **Built.** Actives, other rushees and people with no role were refused by table, function, page and storage path, with the same answer as for a missing file. | |
| 5. Private files, links expire in minutes | Pass | **Fixed.** Nobody can make their own link, whatever their role. Links come from the server after a role check and last 10 minutes. A link made just before someone is revoked still works for up to 10 minutes. | **Updated:** resumes and transcripts work the same way, with 2 minute links. |
| 6. UCLA accounts only | Partial | Gmail, lookalike domains, subdomains and `@dsp.test` were refused. Changing an account to Gmail failed at confirmation. | The running local stack let someone sign up with a password using a UCLA address they had not proved they own. `config.toml` now has `enable_confirmations = true`, but the local containers are older than that change. The hosted setting was not checked. |
| 7. Secret key stays on the server | Pass | `check:bundle` and a separate search of the browser files. | |
| 8. Emails never contain decisions | Pass | **Built.** One fixed text with no name in it, checked for words that could hint at a result. `release-emails.test.ts`. | |
| 9. Audit log | Partial | Role changes, approvals, revokes and check-in changes were logged. **Built:** voting open and close, exceptions, cuts, changes to a cut, releases, email retries and check-in undo are logged. | Final decisions, exports and transcript views do not exist yet. Cuts made by the test cycle tool are logged the same way, without a person's name. |
| 10. Cycle limits and purge | Partial | **Fixed:** admins read the current cycle and the two before it, nothing older. Actives read the active cycle only. | The purge, planned for after rush. |

### Leak risks

No way was found for a rushee to see votes, scores, other rushees, internal status or an unreleased cut.

1. **Long lived photo links.** Fixed. See rule 5 above.
2. **Unproved UCLA addresses.** If "Confirm email" is off on the hosted project, anyone could sign up as someone else. If no admin exists yet, that includes the `BOOTSTRAP_ADMIN_EMAIL` address, which becomes admin automatically.
3. **Admins can read every past cycle.** Fixed. See rule 10 above.
4. **Small:** through the API, a released cut rushee can still read the name and place of Aftermath and Bid Interviews. Rushees can also read each round's voting state and the cycle's `scoring_locked` flag. None of these reveal a decision about a person.

## Acceptance checks

| Feature | Status | Evidence |
|---|---|---|
| Accounts | Pass | Gmail refused. A pending active saw no rushee data on screen or by probe. |
| Registration | Pass | Registered on screen. All other pages sent the rushee back to their portal. |
| Check-in | Pass | **Fixed.** Code and selfie are both required. A rushee not released into the round was refused. 3.3 seconds on a throttled phone, plus taking the photo. |
| Gallery and profile | Pass | **Fixed.** 200 people load smoothly from small copies. The profile holds everything that exists so far. |
| Voting | Pass | **Built.** 50 actives at once, none over budget, none after close. |
| Cuts and release | Pass | **Built.** No change before release by probe or on screen, and the email holds no decision. |
| Comments | Not built | |
| Application | Pass | **Built.** Opens on the Cut 2 release only, for people moving on. See rule 4 for transcripts. |
| Scheduling | Not built | |
| Evaluation | Not built | |
| Deliberation | Not built | |
| Calls | Not built | |

## Recent decisions

| Decision | Status | What was found |
|---|---|---|
| Rounds 1 to 3 need code and selfie, in the database | Pass | **Fixed.** Refused by the function and by the table. |
| Gallery shows that event's selfie first | Pass | **Fixed.** |
| Application opens on the Cut 2 release | Partial | **Built** up to the form: the release marks it open with no extra step, only for people moving on. |
| 3 to 5 interviewers per slot, interview goes ahead under 3 | Not built | No slots. Every cycle's saved settings still say `interviewers_per_slot: 2`. |
| Calls only for rushees who interviewed | Not built | No calls. |
| Update emails never hint at the result | Pass | **Built.** |

## Disagreements

**Docs fixed.** The docs now match CLAUDE.md on every row below. The code still differs where the row says so, until that feature is built.

| Topic | CLAUDE.md | Docs or code |
|---|---|---|
| Selfie | Required in Rounds 1 to 3 | PRD F4 and F5, build plan Phase 2, the data model ("not used") and access-control.md all describe code only. The code matches them. |
| Application opening | On the Cut 2 release | PRD F9 says on release into Round 5. |
| Interviewers per slot | 3 to 5 | PRD F10 and the database default say 2. |
| Cut and release | Always two steps | The test cycle tool does both at once and breaks ties by itself. **Fixed:** they are now two stages. |
| Past cycles for admins | Current and two before | access-control.md says this in one section and "all, every cycle" in its table. The code allows every cycle. |
| Portal after Cut 2 | Shows Aftermath and the open application together | The database holds one released status per rushee, so it is either "invited" or "application open". **Fixed:** the portal shows both for anyone released into Round 4. |
| Final decision message | Shown after the call is logged | The default text says a member "will reach out to you directly", which would be out of date by then. |
| Build order | The order in CLAUDE.md | The build plan lists Phases 2 to 10 in sequence. |
| Check-in is "not committed" | Says it is in the working tree | It is committed in `1ca87e9`. CLAUDE.md is out of date here. |

## Unclear in CLAUDE.md

All four were answered on December 16, 2026 and added to CLAUDE.md: no release or email between Aftermath and Bid Interviews, no check-in for Bid Interviews, one door message whatever the reason, and no activation without a Round 3 start time.

## Risks to check before launch

- **Sign in limits.** `config.toml` allows 30 emails an hour, and 30 sign ins and 30 code checks per 5 minutes from one IP address. The app sends these from its own server, so many users may share one address. With 150 to 200 rushees this could block registration or the door. The hosted values were not checked.
- **Email limits.** Resend's free plan sends 100 emails a day and 3,000 a month, and sign in codes count too. A release to 200 rushees needs a paid plan. On the free plan the rest would show as not sent, and an admin could send them the next day.
- **Hosted site URL.** The hosted block in `config.toml` still says `http://localhost:3000`.
- **Unlogged event edits.** Fixed. Edits and deletions are logged, and the vote budget locks once voting opens.

## Local data after this audit

The accounts, photos and test cycle made for this audit were removed. The test suite also leaves `test.*` users and sandbox cycles behind each time it runs, and those are still there. `pnpm db:reset` would clear them. It was not run.
