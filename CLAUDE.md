# DSP ATS

Applicant tracking system for UCLA Delta Sigma Pi rush. It replaces the current mix of Airtable, Google Forms, Google Sheets and Kahoot with one platform. Every rushee has one profile that builds up across the five rush days. Every feature either adds to that profile or reads from it.

## Read before working

- docs/PRD.md: what to build and why
- docs/data-model.md: tables and relationships
- docs/access-control.md: security rules. Read this before touching any table, route or storage bucket.
- docs/rubric.md: interview scoring rubric (seed data)
- docs/design.md: design system (tokens, components, rushee vs member density). Build every screen on it.
- docs/build-plan.md: phases. Work one phase at a time, meet its acceptance checks, then stop and summarize what you built and what you need from me.

## Stack

- Next.js (App Router, TypeScript), deployed on Vercel
- Supabase: Postgres, Auth, Storage, Realtime
- Resend for email
- Styling and component library are your call. Keep it clean, fast and mobile first. Actives use this on their phones at events, often with poor signal.

## Non-negotiables

1. Applicant data is sensitive, and a past rush leaked a spreadsheet to rushees. Access is enforced in the database with Row Level Security, never only in the UI.
2. RLS is enabled on every table. No table ships without policies and a test for them.
3. The Supabase service role key is only used in server code (route handlers, server actions, cron jobs). Never in the browser, never in a NEXT_PUBLIC_ variable.
4. Only UCLA accounts can sign in. Domain allowlist lives in config (start with ucla.edu and g.ucla.edu, confirm with me). Enforce it server side, not only in the login form.
5. Storage buckets are private. Files are served through short lived signed URLs after a role check. Transcripts are admin only.
6. Rushees can only read their own profile, their own application and their own released status. Never votes, scores, comments, other rushees or internal pipeline status.
7. Individual votes are anonymous to everyone. Only totals are shown, and only after an admin closes the round.
8. Emails never contain decision content. Subject "Application update", body links to the portal.
9. Admin actions (advancing or cutting, releasing statuses, final decisions, exports, transcript access, role changes) are written to audit_log.

## Conventions

- Store timestamps in UTC, display in America/Los_Angeles.
- Writes that must stay consistent (vote budgets, slot booking, advancing rushees, deliberation votes) go in Postgres functions or transactions, not chained client calls.
- Schema changes are Supabase migrations committed to the repo. Generate TypeScript types from the schema.
- Keep a seed script with a realistic fake cycle: 200 rushees, 50 actives, 3 admins, events, votes, applications, interviews. Every screen should be tested at real scale.
- RLS tests: for each role, try to read and write things it should not be able to, and assert failure.
- UI copy is plain and short. No em dashes.
