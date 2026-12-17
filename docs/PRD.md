# PRD: DSP ATS

## Problem

DSP rush runs across five days and at least five tools. Rushees fill out a new Airtable form with a photo on Days 1 and 2. Each voting round is a new Google Form piped into a new Google Sheet. Votes from Days 1 and 2 do not carry into Day 3. Applications land somewhere nobody can find. Interviews use two separate signup sheets, room bookings are confirmed verbally, and each rushee gets a separate notes doc that nobody reads. Evaluation has no rubric. Deliberation runs off yet another spreadsheet plus a Kahoot. Rejection calls are handed to new initiates and often never happen. A past rush showed rushees the wrong spreadsheet.

## Goal

One platform where every active can see everything about a rushee in one place, every decision is recorded, and rushees only ever see their own status.

Success for the January rush:
- No Google Forms, Sheets, Airtable or Kahoot used during rush
- Every interviewer submits a rubric before deliberation
- Every rejected rushee is contacted, and tracked, within 48 hours of deliberation
- Zero incidents of a rushee seeing internal data

## Users

- Rushee: any UCLA student rushing. 150 to 200 per cycle.
- Active: approved chapter member. About 50 at rush.
- Admin: President, VP and Rush Chair. They run the cycle.

## Rush structure (defaults, configurable per cycle)

| Round | Event | Voting | After the round |
|---|---|---|---|
| 1 | Meet the Chapter (open house) | 3 votes per active | none |
| 2 | Social Night (open house) | 3 votes per active | Cut 1: about 80 to 100 advance, ranked on Round 1 plus Round 2 votes |
| 3 | Professional Night | 3 votes per active | Cut 2: about 40 advance, ranked on Round 3 votes with earlier rounds shown |
| 4 | Aftermath | no voting | everyone advances |
| 5 | Bid Interviews | application plus interviews | deliberation |
| | Deliberation | live Bid or No Bid vote | 10 to 15 bids |

There is no waitlist, and bids are never declined.

## Features

### F1. Accounts and roles
- Sign in with a UCLA email only.
- After first sign in, the user chooses "I'm rushing" or "I'm an active".
- "I'm rushing" creates a rushee record in the current cycle, only while registration is open. Prospective rushees are told on Instagram and by email to register before rush starts.
- "I'm an active" creates a pending membership. An admin must approve it before the user sees any rushee data.
- Admins can promote actives to admin, revoke access and flag actives as new initiates (used for rejection calls).
- The first admin is set by a seed or environment variable.

### F2. Cycle setup (admin)
- Create a cycle (for example "Winter 2027") with its events, dates, locations and vote budget per event.
- Configure application questions, interview questions and rubric criteria.
- Edit status message templates (what rushees see in the portal for each status).
- Only one cycle is active at a time. A cycle cannot be activated until Round 3 has a start time.

### F3. Rushee registration and profile
- All info and the photo are collected before rush starts. Admins turn registration off when rush begins.
- Fields: full name, preferred name, pronouns (optional), year, major, phone, UCLA email (from auth), registration photo.
- Rushees can edit their own profile until Round 3.
- The rushee portal shows their profile, their released status, and next steps (event details, application, interview booking).

### F4. Event check-in
- Primary flow, Rounds 1 to 3: at the door, the rushee enters the event code shown at the entrance and takes a selfie on the same screen. Both are required, and the database refuses one without the other. The selfie is stored on the check-in.
- Round 4: the event code only. Bid Interviews have no check-in.
- Event codes are short, only valid while an admin has check-in open for that event, and an admin can rotate them.
- Fallback flow: an admin, or a door active an admin picks, finds the rushee by name and checks them in. No selfie is needed, because someone is looking at the person.
- Only rushees released into a round can check in to it. If someone cannot, the door only sees "Not on the list for this event", whatever the reason.
- Admin view: live count of who has checked in.

### F5. Gallery and rushee profile (active view)
- Mobile gallery of rushees in the current round with photo and name, searchable by name. It shows that event's check-in selfie first and falls back to the registration photo. Small images are loaded, not the full upload.
- The profile page has everything in one place: photos, basic info, attendance per event, vote totals per closed round, comments, application (minus transcript), interview evaluations once scoring is locked, re-rusher badge, and pipeline status.
- Admins also see the transcript and the audit history for that rushee.

### F6. Voting (Rounds 1 to 3)
- Admin opens and closes voting per event.
- While voting is open, each active has a fixed budget (default 3) to split however they want: three rushees, or all three on one. The budget is enforced in the database.
- By default, only rushees checked in to that event are votable. Admins can override this for an individual rushee.
- Actives can change their votes until the round closes.
- While a round is open, nobody sees tallies. Admins see participation only (how many actives have voted).
- After close, totals are visible to actives and admins. Individual votes are never shown to anyone.

### F7. Comments
- Any active can comment on any rushee in the current cycle at any time, optionally tagged to an event.
- The author's name is shown. Authors can edit or delete their own comments, and admins can delete any.
- A small note on the comment box: "Visible to all actives. Keep it professional."

### F8. Cuts and status release (admin)
- Cut screen: rushees in the current round, ranked by the relevant vote total, with per round vote columns, attendance, comment count and re-rusher badge. Ties are highlighted.
- Admins set an advance count or toggle rushees individually, then confirm. This only changes internal status.
- A separate "Release" step publishes statuses to rushee portals and sends an "Application update" email through Resend to everyone whose status changed. Nothing is visible to rushees until release.
- Released statuses: Registered, Invited to next round (with event details), Not moving forward, Application open, Interview booked, Final decision. After the Cut 2 release the portal shows the Aftermath details and the open application together.
- Moving from Aftermath to Bid Interviews needs no release and no email.

### F9. Application
- Opens automatically on the Cut 2 release, before Aftermath, for everyone moving on.
- Short answer questions configured by admins (with character limits), a resume PDF and a transcript PDF.
- Autosave drafts. Submit before the deadline. Admins can reopen an application.
- Actives see answers and resume. Only admins see the transcript.

### F10. Interview scheduling and rooms
- Rooms: name, building, who on the team reserved it, whether the reservation is confirmed, available time window, notes. This replaces verbal confirmation of room bookings.
- Admins generate slots from rooms and a time range (default 30 minutes, at least 3 interviewers per slot and at most 5). If someone drops out and a slot falls under 3, the interview goes ahead and the slot is flagged.
- Actives sign up as interviewers on slots. No overlapping signups.
- Rushees book exactly one slot and can reschedule until the booking deadline. Double booking is blocked in the database.
- Admin grid view: rooms by time, with booked rushees, interviewers and empty interviewer seats flagged.
- Booking a slot updates the rushee's released status to Interview booked and shows time and room in their portal.

### F11. Interview evaluation
- The interview screen shows the question list, the rushee's profile (no transcript for non admins), a notes field and the rubric (see docs/rubric.md).
- Each interviewer scores independently. They can see the other interviewers' evaluations for that rushee only after submitting their own.
- Evaluations stay editable until an admin locks scoring for the cycle. Once locked, averages and recommendation counts appear on the profile for all actives.
- Admin dashboard: which interviews are missing evaluations, and by whom.

### F12. Live deliberation
- An admin creates a session from the rushees who interviewed and sets the order.
- Presenter view, for the projector: photo, name, year and major, attendance, vote history, average rubric scores per criterion, recommendation counts, selected comments and application answers. Never the transcript.
- Admin console: next, previous, skip, open vote, close vote, reveal, record decision, revote.
- Active phone view: the current rushee, with Bid, No Bid and Abstain buttons while voting is open.
- Results stay hidden until the admin reveals them, then show as counts. Updates are live (Supabase Realtime).
- The admin records the final decision for each rushee. The decided count and bid count stay visible on the console.

### F13. Bids and rejection calls
- After deliberation, the bid list and no bid list are generated from recorded decisions.
- Bids are called on the spot. The admin marks each "Bid called".
- No bid rushees are assigned to callers (default: new initiates, distributed evenly, adjustable by admins).
- Callers get a "My calls" list with name, photo and phone, and log each attempt: Called, Voicemail, No answer, plus a note.
- Admin dashboard: counts by call status and a list of rushees not yet reached.
- Final statuses are released once a call is logged, or in bulk by an admin after a deadline, with the "Application update" email.

### F14. Re-rushers
- On registration, match the rushee's email against the last two cycles.
- Actives see a re-rusher badge with the furthest round they reached before. Admins can open the full prior record.

### F15. Data retention, export and audit
- Keep the current cycle and the two before it. Older cycles, including their storage files, are purged by a scheduled job. Admins get a warning a week ahead.
- Admin only CSV export of a cycle (no transcripts).
- Audit log viewer for admins.

## Out of scope

- Conflict of interest handling
- Coffee chats
- Waitlists and declined bids
- National DSP reporting
- Native mobile apps (responsive web only)
