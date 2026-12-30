# Access control

Every rule here is enforced with RLS policies, security definer functions or storage policies. UI hiding is an extra layer, never the only one. Each rule needs a test.

## Roles

- **Rushee**: a user with a rushees row in the active cycle.
- **Active**: a members row with role active and status approved.
- **Admin**: a members row with role admin and status approved.
- **Pending member**: signed in, has asked for active access, not approved. Sees nothing except their own pending status.
- **Anyone else**: sees only the sign in page and the "I'm rushing / I'm an active" choice.

Write helper SQL functions (for example is_active(), is_admin(), my_rushee_id()) and use them in every policy.

## Sign in

- UCLA domains only (allowlist in config). Reject other domains server side, in a Supabase auth hook or database trigger, not only in the client.
- Email confirmation must stay on (`enable_confirmations` in supabase/config.toml, "Confirm email" in the hosted dashboard). With it off, anyone can sign up with a password using a UCLA address they do not own.
- Role escalation: only admins can insert or update members.role or members.status. A user can only create their own members row with status pending.
- There must always be at least one approved admin. Block removing the last one.

## Rules by table

| Table | Rushee | Active | Admin |
|---|---|---|---|
| profiles | own row: read; update until Round 3 | read rows of rushees in the active cycle, and other members | all, except people who only rushed in older cycles |
| members | none | read approved members (name only) | all |
| cycles, events | read the active cycle and its events (no checkin_code) | read active cycle | all, current cycle and the two before it |
| rushees | own row: read; update until Round 3 | read rows in the active cycle | all, current cycle and the two before it |
| rushee_pipeline | none | read, active cycle | all |
| rushee_releases | own row: read | read, active cycle | all; insert and update only through the release function |
| check_ins | insert own through the check-in function with a valid code, plus a selfie in Rounds 1 to 3; read own | read, active cycle; door actives check in by name through a function | all |
| door_actives | none | own row only, active cycle | read; add and remove through `set_door_active` |
| votes | none | read own; write only through `cast_votes`, while the event is open | same as an active. No read of other people's rows |
| vote_ballots | none | own row only | own row only |
| vote tallies (function) | none | totals for closed events | totals for closed events; participation count for open events |
| comments | none | read all, active cycle, through `add_comment`, `edit_comment` and `delete_comment` only: write and edit own, delete own | read current and two past cycles; delete any (logged) |
| application_questions | read once the application is open to them | read, active cycle | all; locked after the first submission |
| applications | own: read; write through `save_application` and `submit_application` until submitted, or after a reopen | read once submitted, active cycle. Never a draft | read; reopen through `reopen_application` (logged) |
| application_files (resume) | own: upload and read | read once submitted | read |
| application_files (transcript) | own: upload and read | **none** | read (log every access to audit_log) |
| rooms, interview_slots | read slots open for booking (time and room only) | read | all |
| slot_interviewers | none | read; insert and delete own, enforced by function, at most 5 per slot | all |
| interview_bookings | own: insert, change and cancel until the deadline, enforced by function | read | all |
| evaluations, evaluation_scores | none | own: read and write. Others for the same rushee only after submitting own. All in the active cycle once scoring is locked | all |
| deliberation_* | none | read the current item; cast own vote while voting is open; totals only after reveal | all |
| bid_calls, rejection_calls | none | read and update calls assigned to self | all |
| cuts, cut_decisions | none | none | read; write only through `make_cut` and `release_cut` |
| email_log, audit_log | none | none | read |

## Past cycles

- Actives can only see the active cycle.
- Admins can see the current cycle and the two before it. `private.admin_cycle_ids()` decides which, by `cycles.activated_at`, and every admin policy on cycle data uses it. Drafts and test cycles are always included.
- Re-rusher badges for actives come from a function that returns only the furthest round reached in prior cycles, not the prior record itself.

## Storage

- All buckets are private. No public URLs.
- Signed URLs are generated server side after a role check, and expire within minutes.
- photos: no storage policies at all, so nobody can read, link, upload or delete with their own session. `src/lib/data/photos.ts` is the only code that touches the bucket. It asks `readable_photos()` as the signed in user, then makes 10 minute links. Build every new bucket the same way. A read policy would let that person make their own link for any length of time.
- resumes and transcripts: no storage policies either. `src/lib/data/application-files.ts` is the only code that touches them. Uploads use a one time link to a path the server picks, which cannot replace a stored file. Reads go through `/files/[id]`, which asks `open_application_file()` each time and redirects to a 2 minute link. That function logs every transcript an admin opens. Transcripts are linked only from the admin Applications screen, never from the rushee profile or presenter view.

## Things that must be impossible (write tests for each)

- A rushee reads another rushee's profile, photo, application or status.
- A rushee reads any vote, comment, evaluation, pipeline row or tally.
- A rushee sees their new status before an admin releases it.
- An active reads a transcript, by table or by storage path.
- An active sees a tally while a round is open.
- Anyone reads an individual vote row that is not their own.
- An active casts more votes than the event budget, or votes after close.
- A pending member reads any rushee data.
- A user approves themselves or makes themselves admin.
- An active reads data from a past cycle.
- An email body contains a decision.

## Test cycles

Fake rush cycles for trying every screen. Managed at /admin/test-cycles.

- A test cycle is a cycle with `is_test = true` and status active. The "one active cycle" rule covers real cycles only.
- Personas are fake accounts listed in `test_personas`, with reserved `@dsp.test` emails. The auth trigger accepts a `@dsp.test` address only if a persona row reserved it. The login form still accepts UCLA addresses only.
- `private.active_cycle_id()` resolves per user: a persona gets their own test cycle, an admin with admin view on gets that test cycle, everyone else gets the real active cycle. Every active cycle rule goes through it, so personas and real users never see each other's rushees, events, votes or photos.
- Real members and personas cannot read each other's profiles (`private.same_world`).
- Personas are never admins (trigger on members). Admins read every test cycle and manage real members.
- Only real admins can create, advance, simulate, delete, enter a persona (act-as) or turn on admin view. Each is a database function that writes audit_log before the server's service role engine runs.
- Act-as: the admin's own session is set aside in an httpOnly cookie, a persona session is minted on the server, and "Exit testing" restores the saved session. The Admin, Active and Rushee view buttons do the same steps: they restore the admin session first, then turn on admin view or enter a persona, so every switch is checked and logged as the admin.
- Admin view is stored per account in `private.admin_test_focus` and read only through `private.my_test_focus()`. It ends on "Exit testing", on the next sign in, or after 12 hours. A test rush playing on that cycle keeps it on until the run ends. The gold banner follows the database, not a cookie, so it shows in every browser, and an open tab reloads when admin view starts or ends elsewhere.
- Active personas use real names from the public chapter site (src/lib/test-cycles/roster.ts, server only). They are still `@dsp.test` accounts, not linked to the real person's account. Nothing but the name, NIB status and e-board position is real. Rushees are always generated.
- Test personas are hidden from the Members page and the pending count, except in admin view of a test cycle, where the Members page and the pending count show that cycle's personas only, with a note saying so.
- Test cycles run on the rush dates (January 11 to 15, 2027) with a simulated "now" in `test_config.now`. `private.cycle_now()` and `getActiveCycle()` both use it. Real cycles always use real time.

## Test rush

- A test rush (`pnpm test-rush`, tools/test-rush) plays a whole rush on its own test cycle, with bots in every seat but the one a real admin takes through the view switch. It runs only against local Supabase and Mailpit and refuses any other host. The control bar and the Testing screen section only appear when the app's Supabase URL is local.
- In a day by day run, `test_run_command` locks the day's seat in the database: another seat, Run today without a seat, and Next day past Bid Interviews are refused, and the view switch checks the same lock. Only real admins can send commands.
- `test_runs` and `test_run_screens` are readable by real admins only. They are written by the runner (service role) and by `request_test_run`, `test_run_command` and `record_test_screen`, which check the caller. `record_test_screen` stores what the person in the seat saw, so the run can check that a rushee or active screen showed only what that role may see.
- Bots sign in with their own `@dsp.test` email code from Mailpit and act through the same server actions, routes and database functions as people, with their own session. The admin bot is a local only real admin account, `rush.bot.admin@g.ucla.edu`, because personas can never be admins. The service role only reserves persona emails, links each new account to its persona, moves the test clock and reads at the end to compare.

## Voting

- One round is open at a time, opened and closed by admins. Closing is final, because totals show from then on.
- `cast_votes` saves a whole ballot in one transaction: it checks the voter, the open round, the budget and who can receive votes. The same save sent twice counts once. A save based on an old copy is refused.
- Only rushees checked in to that event can receive votes, or ones an admin added as an exception.
- While a round is open, admins see only how many have voted. Undoing a check-in returns the votes without saying how many there were.

## Cuts, releases and emails

- `make_cut` changes internal status only. It is refused until the rounds it ranks on are closed, when a tie at the cutoff is not settled by hand, and after the release.
- `release_cut` is the only way a decision reaches `rushee_releases`. The same transaction queues one email per person. Calling it twice changes nothing.
- The database hands each queued email to one sender only. Admins can send failed ones again. One that may have arrived keeps its key and is not sent again after 23 hours, because Resend forgets keys after 24.
- The email is one fixed text with no name and no result. `email_log` does not hold the result either.
- With local Supabase, email goes only to Mailpit. Anywhere else it goes through Resend, only to UCLA addresses, and test cycles are marked as skipped.

## Applications

- Open to anyone released into Round 4 and not finished. The check reads `rushee_releases`, never the pipeline, and every refusal before that says "The application is not open".
- Changes stop at submission or at `cycles.application_deadline`, by the cycle's clock. A reopened application can be changed and submitted after the deadline.
- Saves and submits name the rushee the page was opened as, and are refused if someone else is signed in now.
- The server checks that an upload is a PDF before it goes on the application. Only the service role can attach a file.

## Event changes

- Admin edits and deletions of events are written to audit_log with the old and new values.
- Once voting has opened for a round, its vote budget cannot change and it cannot be deleted.
- A cycle cannot be activated until Round 3 has a start time, and an active cycle cannot lose it.

## Check-in

- `check_in(code)` works only for a rushee, while an admin has check-in open for that event, in the rushee's own cycle, and only for a round they have been released into. It checks `rushee_releases`, not the pipeline, so a refusal never reveals an unreleased cut. Rounds 1 to 3 also need a selfie.
- The selfie must be a stored file in that rushee's own folder, named for that round. Only the server can put it there. A trigger on `check_ins` also refuses a self check-in without one, whoever writes it.
- Bid Interviews have no check-in. It cannot be opened, and the table refuses a row.
- Manual check-in (`door_search`, `manual_check_in`) is for admins and the actives in `door_actives` for this cycle, only for the event that is open. Every reason someone cannot check in gives the same message: "Not on the list for this event".
- `events.checkin_code` is not granted to anyone. Admins read it through `get_check_in_code`, only while check-in is open.
- Opening, closing, changing the code and picking door actives are admin only and written to audit_log. One event per cycle can be open at a time.
