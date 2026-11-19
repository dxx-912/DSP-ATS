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
- Role escalation: only admins can insert or update members.role or members.status. A user can only create their own members row with status pending.
- There must always be at least one approved admin. Block removing the last one.

## Rules by table

| Table | Rushee | Active | Admin |
|---|---|---|---|
| profiles | own row: read and update | read rows of rushees in the active cycle, and other members | all |
| members | none | read approved members (name only) | all |
| cycles, events | read the active cycle and its events (no checkin_code) | read active cycle | all |
| rushees | own row: read; update until Round 3 | read rows in the active cycle | all, every cycle |
| rushee_pipeline | none | read, active cycle | all |
| rushee_releases | own row: read | read, active cycle | all; insert and update only through the release function |
| check_ins | insert own through the check-in function with a valid code; read own | read, active cycle | all |
| votes | none | insert, update and delete own while the event is open; read own | no direct read of individual rows |
| vote tallies (function) | none | totals for closed events | totals for closed events; participation count for open events |
| comments | none | read all, active cycle; insert own; update and delete own | all, including delete |
| applications | own: read and write until submitted or reopened | read, active cycle | all |
| application_files (resume) | own: upload and read | read | all |
| application_files (transcript) | own: upload and read | **none** | read (log every access to audit_log) |
| rooms, interview_slots | read slots open for booking (time and room only) | read | all |
| slot_interviewers | none | read; insert and delete own, enforced by function | all |
| interview_bookings | own: insert, change and cancel until the deadline, enforced by function | read | all |
| evaluations, evaluation_scores | none | own: read and write. Others for the same rushee only after submitting own. All in the active cycle once scoring is locked | all |
| deliberation_* | none | read the current item; cast own vote while voting is open; totals only after reveal | all |
| bid_calls, rejection_calls | none | read and update calls assigned to self | all |
| email_log, audit_log | none | none | read |

## Past cycles

- Actives can only see the active cycle.
- Admins can see the current cycle and the two before it.
- Re-rusher badges for actives come from a function that returns only the furthest round reached in prior cycles, not the prior record itself.

## Storage

- All buckets are private. No public URLs.
- Signed URLs are generated server side after a role check, and expire within minutes.
- photos: rushee uploads own; actives and admins read, active cycle only.
- resumes: rushee uploads and reads own; actives and admins read.
- transcripts: rushee uploads and reads own; admins only read. Never rendered on presenter view.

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
