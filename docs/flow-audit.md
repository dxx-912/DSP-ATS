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

**Status:** Pass, Partial, Fail, Not built, Could not test. A Pass means a test covered it or it was done by hand and the result was seen.

**How it was tested**

- Local Supabase only. The hosted project was never contacted and no real email was sent. Sign in codes went to Mailpit.
- The app ran from a copy of the repo, because a dev server for this folder was already running on port 3000.
- Browser checks used Chrome at 390 x 844 with touch. Three admin checks used a desktop width and say so.
- "Probe" means a direct call to the local API, storage or database as that role, skipping the app.
- A 200 rushee, 79 active test cycle was made on the Testing screen and moved from Registration to Professional Night.

## Automated checks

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
| 3. Portal | Pass | Saw profile, released status, next event and check-in card in Rounds 1 to 3. | Next steps for application and booking come with those features. |
| 4. Check in, Rounds 1 to 3 | Fail | Checked in on screen in all three rounds with the code alone. Probes in Rounds 2 and 3 also worked, and the saved row had no photo. Wrong codes were refused. | The selfie, on screen and as a database rule. |
| 5. Check in, Round 4 | Partial | In a rolled back database transaction, a rushee set to Round 4 by hand checked in with the code only. | In the app nobody can be released past Round 3. With Aftermath check-in open, an advanced rushee had no check-in card. |
| 6. After a release | Partial | After the test cycle's Cut 1, an advanced rushee saw the next event with time and place. A cut rushee saw the kind message, with no check-in card or next event. | No release feature and no email. Mailpit held no "Application update" messages. The test cycle tool wrote these statuses itself. |
| 7. Apply | Not built | `/apply` is a 404. The application tables do not exist. | All of it. |
| 8. Book an interview | Not built | No slot or booking tables. | All of it. |
| 9. Interview | Could not test | Nothing for the rushee to do, and the app cannot reach Round 5. | |
| 10. Final decision | Not built | No calls or final release. | All of it. |

## Active flow

| Step | Status | Evidence | What is missing |
|---|---|---|---|
| 1. Sign in and wait | Pass | A new active landed on the pending page from all 11 URLs tried. Probes returned only their own profile and member row. After an admin approved them on screen, they reached Home. | |
| 2. Browse | Partial | 200 rushees listed with photo and name. Search found the right person. | Cut rushees stay in the list: it still showed all 200 in Round 3. Only the registration photo is ever shown. |
| 3. Open a profile | Not built | Rows have no links. `/rushees/x` is a 404. | All of it. |
| 4. Vote | Not built | No vote buttons and no voting function. A direct insert into `votes` was refused. Home shows "0 of 3" with no way to vote. | All of it. |
| 5. See totals after close | Partial | Probe: totals returned for a closed round, nothing for the open one. `phase1.test.ts` "votes and tallies". | No screen shows totals. |
| 6. Comment | Not built | No comments table. | All of it. |
| 7. Sign up to interview | Not built | `/interviews` is a 404. | All of it. |
| 8. Interview and score | Not built | No evaluation tables. | All of it. |
| 9. Deliberate | Not built | `/deliberation` is a 404. | All of it. |
| 10. Make assigned calls | Not built | `/calls` is a 404. | All of it. |

## Admin flow

| Step | Status | Evidence | What is missing |
|---|---|---|---|
| 1. Set up | Partial | Created a draft cycle (5 events, 6 messages), then edited an event and a status message, at desktop width. Tests cover one active cycle at a time. | Application questions, interview questions and rubric criteria. |
| 2. Manage members | Pass | Approved at phone width. Flagged as new initiate, promoted, demoted and revoked at desktop width. The revoked member's open session lost access. `phase0.test.ts` "cannot remove the last admin". | |
| 3. Open and close registration | Partial | Worked at desktop width, and a new user was then refused. | The Cycle screen is 545px wide on a 390px phone, so it scrolls sideways. Automated taps on Save kept hitting the element beside it. Try this on a real phone. |
| 4. Run the door | Partial | Opened check-in, saw the code and count, changed the code, switched events. | Manual check-in by name, and letting an admin pick a door active. |
| 5. Run voting | Partial | While voting was open, Home showed "36 / 79 voted" and no tallies. | No way to open or close a round. Only the seed and the test cycle tool can. |
| 6. Make the cut | Not built | No cut screen or function. | All of it. |
| 7. Release | Not built | No release screen, function or email code. | All of it. |
| 8. Review applications | Not built | No applications or transcripts. | All of it. |
| 9. Schedule interviews | Not built | No rooms or slots. | All of it. |
| 10. Track evaluations | Not built | No evaluations. | All of it. |
| 11. Run deliberation | Not built | No deliberation tables or screens. | All of it. |
| 12. Run calls | Not built | No call tables or screens. | All of it. |

## End to end walkthroughs

None of the four can be finished yet.

| Walkthrough | Status | How far it got |
|---|---|---|
| 1. Rushee who gets a bid | Partial | Registration through Round 3 check-in, without selfies. Stops at Cut 2. |
| 2. Rushee cut after Round 3 | Partial | There is no Cut 2. The test cycle's rushee cut at Cut 1 saw the right message and could not check in or edit. |
| 3. Active | Partial | Approval and browsing only. Never saw an open tally. |
| 4. Admin | Partial | Setup, members, registration and the door. Everything from voting onward is missing. |

## Security rules

| Rule | Status | Evidence | What is missing |
|---|---|---|---|
| 1. Access enforced in the database | Pass | Every table has RLS and a policy (`phase0.test.ts`). Signed out visitors were refused on all 12 tables. Rushee, pending and active writes to protected tables were refused. **Fixed:** the Round 3 edit lock now holds against direct updates. | Repeat for each new table. |
| 2. Rushees cannot read internal data | Pass | A rushee read only their own rows. Joins, filters and other people's IDs returned nothing internal. Everything they could read, and five refusal messages, were identical before and after an unreleased cut. So was the portal text. `check-in.test.ts` covers the check-in refusal. | Repeat for each new table. Two small items are listed under "Leak risks". |
| 3. Votes are anonymous | Pass | Another active and an admin each read 0 of other people's votes. `phase1.test.ts` "everyone reads only their own vote rows, admins included". | |
| 4. Transcripts | Not built | No transcript table or bucket. | All of it. |
| 5. Private files, links expire in minutes | Pass | **Fixed.** Nobody can make their own link, whatever their role. Links come from the server after a role check and last 10 minutes. A link made just before someone is revoked still works for up to 10 minutes. | Repeat for the resume and transcript buckets. |
| 6. UCLA accounts only | Partial | Gmail, lookalike domains, subdomains and `@dsp.test` were refused. Changing an account to Gmail failed at confirmation. | The running local stack let someone sign up with a password using a UCLA address they had not proved they own. `config.toml` now has `enable_confirmations = true`, but the local containers are older than that change. The hosted setting was not checked. |
| 7. Secret key stays on the server | Pass | `check:bundle` and a separate search of the browser files. | |
| 8. Emails never contain decisions | Not built | The only email is the sign in code. | The "Application update" email and a test for it. |
| 9. Audit log | Partial | Role changes, approvals, revokes and check-in changes were logged. | Cuts, releases, final decisions, exports and transcript views do not exist yet. The test cycle's cut was logged only as a stage change. |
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
| Check-in | Fail | The database accepts a code without a selfie. A rushee not released into the round was refused. With no selfie step, check-in took 2.4 seconds on a throttled connection with scripted typing. |
| Gallery and profile | Partial | With 275 rushees on a throttled connection, the list showed in 0.6 seconds and all 197 photos loaded within about 8 seconds of opening, none failed. The seed photos are only 128px and 5.5 KB. Real uploads can be 1000px, and the list loads that full file for a 48px picture, so real photos will be slower. There is no profile page. |
| Voting | Not built | |
| Cuts and release | Not built | The portal did not change when a cut was set by SQL, but there is no cut, release or email to test. |
| Comments | Not built | |
| Application | Not built | |
| Scheduling | Not built | |
| Evaluation | Not built | |
| Deliberation | Not built | |
| Calls | Not built | |

## Recent decisions

| Decision | Status | What was found |
|---|---|---|
| Rounds 1 to 3 need code and selfie, in the database | Fail | `check_in(code)` takes no photo. |
| Gallery shows that event's selfie first | Not built | In Round 2, the "At Social Night" filter still showed the registration photo. |
| Application opens on the Cut 2 release | Not built | No Cut 2, release or application. |
| 3 to 5 interviewers per slot, interview goes ahead under 3 | Not built | No slots. Every cycle's saved settings still say `interviewers_per_slot: 2`. |
| Calls only for rushees who interviewed | Not built | No calls. |
| Update emails never hint at the result | Not built | No update email. |

## Disagreements

**Docs fixed.** The docs now match CLAUDE.md on every row below. The code still differs where the row says so, until that feature is built.

| Topic | CLAUDE.md | Docs or code |
|---|---|---|
| Selfie | Required in Rounds 1 to 3 | PRD F4 and F5, build plan Phase 2, the data model ("not used") and access-control.md all describe code only. The code matches them. |
| Application opening | On the Cut 2 release | PRD F9 says on release into Round 5. |
| Interviewers per slot | 3 to 5 | PRD F10 and the database default say 2. |
| Cut and release | Always two steps | The test cycle tool does both at once and breaks ties by itself. Test cycles therefore cannot show the time between a cut and its release. |
| Past cycles for admins | Current and two before | access-control.md says this in one section and "all, every cycle" in its table. The code allows every cycle. |
| Portal after Cut 2 | Shows Aftermath and the open application together | The database holds one released status per rushee, so it is either "invited" or "application open". |
| Final decision message | Shown after the call is logged | The default text says a member "will reach out to you directly", which would be out of date by then. |
| Build order | The order in CLAUDE.md | The build plan lists Phases 2 to 10 in sequence. |
| Check-in is "not committed" | Says it is in the working tree | It is committed in `1ca87e9`. CLAUDE.md is out of date here. |

## Unclear in CLAUDE.md

All four were answered on December 16, 2026 and added to CLAUDE.md: no release or email between Aftermath and Bid Interviews, no check-in for Bid Interviews, one door message whatever the reason, and no activation without a Round 3 start time.

## Risks to check before launch

- **Sign in limits.** `config.toml` allows 30 emails an hour, and 30 sign ins and 30 code checks per 5 minutes from one IP address. The app sends these from its own server, so many users may share one address. With 150 to 200 rushees this could block registration or the door. The hosted values were not checked.
- **Hosted site URL.** The hosted block in `config.toml` still says `http://localhost:3000`.
- **Unlogged event edits.** Fixed. Edits and deletions are logged, and the vote budget locks once voting opens.

## Local data after this audit

The accounts, photos and test cycle made for this audit were removed. The test suite also leaves `test.*` users and sandbox cycles behind each time it runs, and those are still there. `pnpm db:reset` would clear them. It was not run.
