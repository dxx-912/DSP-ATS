# Data model

Starting point, not a final schema. Adjust names and types as needed, but keep the separations marked IMPORTANT, because access control depends on them. Every table gets id (uuid), created_at and updated_at unless noted.

## People and roles

**profiles**: one per auth user
- user_id (references auth.users), email, full_name, preferred_name, pronouns, phone

**members**: actives and admins
- user_id, role (active | admin), status (pending | approved | revoked), is_new_initiate (bool), approved_by, approved_at
- A user cannot be both a member and a rushee in the same cycle.

## Cycles and events

**cycles**
- name, status (draft | active | closed), registration_open (bool), scoring_locked (bool), settings (jsonb for defaults like slot length, and 3 to 5 interviewers per slot)
- Only one active cycle at a time.

**events**
- cycle_id, round_number (1 to 5), name, starts_at, ends_at, location
- voting_enabled, vote_budget (default 3), voting_state (not_started | open | closed)
- checkin_open (bool), checkin_code (rotatable)

## Rushees

IMPORTANT: split into three tables so a rushee can read their own record without seeing internal status.

**rushees**: profile data the rushee can see and edit
- cycle_id, user_id, year, major, registration_photo_path, prior_rushee_ids (array, for re-rushers)

**rushee_pipeline**: internal, never readable by rushees
- rushee_id, current_round, internal_status (active | cut | bid | no_bid), cut_after_round, votable_overrides (event ids)

**rushee_releases**: what the rushee sees
- rushee_id, released_status, released_round, message (rendered from template), released_at, released_by
- One status is not enough after Cut 2: the portal shows Aftermath and the open application together. The application is open for anyone released into Round 4, whatever the status label says.

**status_templates**
- cycle_id, status key, title, body

## Check-in

**check_ins**
- event_id, rushee_id, checked_in_by (null if self check-in), method (self | manual), photo_path (the selfie, required for self check-in in Rounds 1 to 3, null for manual check-in and Round 4)
- Unique on (event_id, rushee_id)
- A trigger refuses a self check-in without a selfie in Rounds 1 to 3, and any check-in for Bid Interviews

**door_actives**: actives an admin picked to check people in by name
- cycle_id, member_id, added_by

## Voting

**votes**
- event_id, voter_member_id, rushee_id, count (1 to budget)
- Unique on (event_id, voter_member_id, rushee_id)
- Enforced in a Postgres function: the sum of count per voter per event is at most vote_budget, voting_state is open, the rushee is votable for that event.

**vote_ballots**: one per voter and event, so a save repeated on weak signal counts once
- event_id, voter_member_id, revision, save_id, voted

Tallies come from a security definer function that returns totals only when the event is closed (and participation only, for admins, while open).

## Cuts

**cuts**: one row per cut, kept after release
- cycle_id, cut_number (1 | 2), revision, made_by, made_at, released_by, released_at
- Unique on (cycle_id, cut_number)

**cut_decisions**
- cut_id, rushee_id, advance, by_hand (an admin chose this person instead of following the ranking)

## Comments

**comments**
- rushee_id, author_member_id, event_id (nullable: set when added while an event is on, by the cycle's clock), body (1 to 1000 characters), created_at, edited_at, deleted_at and deleted_by_member_id (soft delete)
- Read only by table. Written through `add_comment`, `edit_comment` (author only) and `delete_comment` (author, or any admin, which is logged). `rushee_comments` lists them with the author's name, `comment_counts` counts them per rushee.

## Applications

**application_questions**
- cycle_id, prompt, char_limit, sort_order
- All are required. The chapter's two questions come with every new cycle. Locked once any application is submitted.
- The deadline is `cycles.application_deadline`. It follows Round 4: 11:59 PM Pacific that day, unless an admin sets another time.

**applications**
- rushee_id, answers (jsonb keyed by question id), status (draft | submitted | reopened), submitted_at (kept when reopened)

IMPORTANT: files live in their own table so the transcript can be restricted by row.

**application_files**
- application_id, kind (resume | transcript), storage_path, file_name, size_bytes, uploaded_at
- Unique on (application_id, kind)

## Interviews

**rooms**
- cycle_id, name, building, reserved_by_member_id, reservation_confirmed (bool), available_from, available_to, notes

**interview_slots**
- cycle_id, room_id, starts_at, ends_at, interviewer_capacity (at most 5; under 3 is flagged, not blocked)
- No two slots overlap in the same room.

**slot_interviewers**
- slot_id, member_id
- An active cannot hold overlapping slots. Capacity is enforced.

**interview_bookings**
- slot_id, rushee_id
- Unique on slot_id and unique on rushee_id per cycle.

**interview_questions**
- cycle_id, prompt, sort_order

**rubric_criteria**
- cycle_id, name, description, anchors (jsonb: text for 1, 3 and 5), sort_order
- Locked once any evaluation is submitted.

**evaluations**
- slot_id, rushee_id, interviewer_member_id, notes, recommendation (strong_bid | bid | unsure | no_bid), submitted_at

**evaluation_scores**
- evaluation_id, criterion_id, score (1 to 5), justification (required for 1 or 5)

## Deliberation

**deliberation_sessions**
- cycle_id, status (setup | live | ended), current_item_id

**deliberation_items**
- session_id, rushee_id, sort_order, state (queued | discussing | voting | closed | revealed | decided), vote_round (starts at 1, increments on revote), decision (bid | no_bid), decided_by

**deliberation_votes**
- item_id, vote_round, voter_member_id, choice (bid | no_bid | abstain)
- Unique on (item_id, vote_round, voter_member_id). Only accepted while the item state is voting.

## Bids and calls

**bid_calls**
- rushee_id, called_by_member_id, called_at

**rejection_calls**
- rushee_id, assignee_member_id, status (not_called | called | voicemail | no_answer), attempts (jsonb log with time, status and note), reached_at

## System

**email_log**
- cut_id, rushee_id, to_email, status (queued | sending | sent | failed | skipped), attempts, send_key, unsure_since, claimed_at, sent_at, provider_id, error
- Unique on (cut_id, rushee_id). Queued in the same transaction as the release.

**audit_log**
- actor_user_id, action, target_table, target_id, details (jsonb), created_at
- Insert only. No updates or deletes, except through the retention purge.

## Storage buckets (all private)

- photos: registration photos and check-in selfies, each with a small copy for lists
- resumes
- transcripts
- resumes and transcripts: PDF only, 10 MB. Files are `{kind}-{uuid}.pdf`.
- Path convention: {cycle_id}/{rushee_id}/{file}. Photos are `registration-*.jpg` and `checkin-{round}-*.jpg`, and the small copy ends in `-sm.webp`
