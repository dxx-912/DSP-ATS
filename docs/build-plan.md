# Build plan

Rush is January 11 to 15, 2027. CLAUDE.md sets the order and wins over this file. Build one step at a time. At the end of each step: run the tests, try it with the seed data on a phone sized screen, then stop and summarize.

## Done

- **Foundation:** Next.js app, UCLA only sign in, profiles and members, approval, admin bootstrap, RLS helpers and tests, audit_log, seed.
- **Cycles and registration:** cycle setup, registration with a photo, the rushees, pipeline and releases split, rushee portal.
- **Test cycles:** fake cycles up to Aftermath, with view switching.
- **Check-in, gallery and profile:** step 1 below.
- **Voting, cuts, release and the update email:** step 2 below.

## Must ship before rush, in this order

### 1. Check-in, gallery and profile (done December 16, 2026)
- Event code plus selfie in Rounds 1 to 3, code only in Round 4, no check-in for Bid Interviews
- Manual check-in by name, for admins and the door actives an admin picks
- Live check-in count for admins
- Active gallery of the current round, with that event's selfie first, and the rushee profile page
- Done when: a check-in at the door takes under 30 seconds on a phone, the database refuses a code without a selfie in Rounds 1 to 3, the gallery loads 200 photos smoothly, and an active finds everything that exists about a rushee on one page.

### 2. Voting, cuts, release and the update email (done December 16, 2026)
- Voting screen with the budget enforced in the database
- Open and close rounds, participation count, tallies after close
- Cut screen with combined rankings, ties highlighted and never broken automatically
- Release as a separate step, plus the Resend "Application update" email
- Done when: 50 seeded actives can vote at once without breaking the budget, and a rushee sees nothing until release.

### 3. Application and file uploads
- Opens on the Cut 2 release for everyone moving on
- Admin question setup, autosave, resume and transcript upload, deadline, reopen
- Transcript restricted to admins, with access logged
- Done when: the tests prove an active cannot get a transcript by any route.

### 4. Interview evaluation
- Admins assign rushees and interviewers to slots by hand, so this works without self booking
- At least 3 and at most 5 interviewers per slot. Under 3 is flagged and the interview goes ahead.
- Interview screen with questions, profile, notes and rubric, seeded from docs/rubric.md
- Blind until submitted, scoring lock, missing evaluation dashboard
- Done when: an interviewer cannot see another interviewer's scores before submitting.

### 5. Bid marking and rejection call list
- Bid list, bid called marking
- Caller assignment, "My calls" list, call logging, admin dashboard. Only rushees who interviewed are called.
- Final status release
- Done when: an admin can see at a glance every interviewed rushee who has not been contacted.

### 6. Security review and dry run
- Every policy test passes, no secret key in client bundles, signed URL expiry checked
- Full dry run with real actives at least one week before Round 1

## Should ship before the dry run, if time allows, in this order

- **Comments:** edit and delete own, shown on the profile.
- **Interview booking and rooms:** rooms with reservation tracking, slot generation, interviewer signup, rushee booking and rescheduling, admin grid. Done when double booking a room, an interviewer or a rushee is impossible.
- **Live deliberation:** session setup and order, presenter view, admin console, phone voting, results hidden until reveal, revote, over Supabase Realtime. Done when a 50 person simulated vote updates live and stays hidden until reveal.

## After rush

- Re-rusher badge
- CSV export and audit log viewer
- Retention purge, keeping the current cycle and the two before it
