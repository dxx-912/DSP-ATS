# Build plan

Rush is in January 2027. Build one phase at a time. At the end of each phase: run the RLS tests, test with the seed data on a phone sized viewport, then stop and summarize.

Target: Phases 0 to 4 by early December, Phases 5 to 9 over winter break, Phase 10 plus a full dry run with real actives at least one week before rush.

## Phase 0: Foundation
- Next.js app, Supabase project, Vercel deploy, environment variables
- UCLA only sign in, enforced server side
- profiles and members, the "I'm rushing / I'm an active" choice, admin approval of actives, admin bootstrap
- RLS helper functions, test harness for policies, audit_log
- Seed script skeleton
- Done when: a non UCLA email cannot sign in, a pending active sees nothing, an admin can approve them, and the tests prove it.

## Phase 1: Cycles and registration
- Admin cycle setup: events, vote budgets, status templates
- Rushee registration with photo upload to the private bucket
- rushees, rushee_pipeline and rushee_releases split
- Rushee portal: profile, released status, next event
- Done when: a rushee can register and see only their own portal, and the seed creates 200 rushees.

## Phase 2: Check-in and gallery
- Event codes, self check-in with photo, manual check-in fallback
- Live check-in count for admins
- Active gallery and the first version of the rushee profile page
- Done when: a check-in at the door takes under 30 seconds on a phone, and the gallery loads 200 photos smoothly.

## Phase 3: Voting, cuts and release
- Voting screen with budget enforced in the database
- Open and close rounds, participation count, tallies after close
- Cut screen with combined rankings and ties
- Release step plus Resend "Application update" emails
- Done when: 50 seeded actives can vote at once without breaking the budget, and a rushee sees nothing until release.

## Phase 4: Comments and full profile
- Comments with edit and delete
- Profile timeline: attendance, votes per round, comments, re-rusher badge placeholder
- Done when: an active can find everything about a rushee from one page.

## Phase 5: Application
- Admin question setup, rushee application with autosave, resume and transcript upload, deadline, reopen
- Transcript restricted to admins, with access logged
- Done when: the tests prove an active cannot get a transcript by any route.

## Phase 6: Rooms and interview scheduling
- Rooms with reservation tracking
- Slot generation, interviewer signup, rushee booking and rescheduling
- Admin grid view
- Done when: double booking a room, an interviewer or a rushee is impossible.

## Phase 7: Evaluation
- Interview screen with questions, profile, notes and rubric
- Blind until submitted, scoring lock, missing evaluation dashboard
- Seed the rubric from docs/rubric.md
- Done when: an interviewer cannot see a co interviewer's scores before submitting.

## Phase 8: Live deliberation
- Session setup and ordering
- Presenter view, admin console, active phone voting, hidden results until reveal, revote
- Supabase Realtime
- Done when: a 50 person simulated vote updates live, and results stay hidden until reveal.

## Phase 9: Bids and rejection calls
- Bid list, bid called marking
- Caller assignment, "My calls" list, call logging, admin dashboard
- Final status release
- Done when: an admin can see at a glance every rushee who has not been contacted.

## Phase 10: Cross cycle and hardening
- Re-rusher matching
- Retention purge job (keep current plus two prior cycles), CSV export, audit log viewer
- Security review: every policy test passes, no service role key in client bundles, signed URL expiry checked
- Dry run of a full mini rush with a few real actives
