// docs/test-rush-report.md: the seat and path, pass or fail per flow step, the problems,
// the slowest actions and the response times at peak.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PACE_LABEL, PATH_LABEL, SEAT_LABEL } from "@/lib/test-rush/config";
import { notes } from "./bots/notes";
import { ledger } from "./conductor";
import { peakWindow, summarize } from "./metrics";
import type { World } from "./world";

const STEP_ORDER = [
  "Setup", "Days", "Registration", "Members", "Check-in", "Door", "Notes", "Voting", "Totals", "Cuts", "Cut before release", "Release", "Emails",
  "Rushee access", "Active access", "Accounts", "Aftermath", "Audit log", "Your seat", "Your screens", "Phone screens", "Admin", "Errors",
];

const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);
const dur = (n: number) => `${Math.floor(n / 60_000)} min ${Math.round((n % 60_000) / 1000)} s`;
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function writeReport(w: World, opts: { started: number; outcome: "passed" | "failed" | "stopped" | "error"; error?: string; label?: string }) {
  const failed = w.checks.filter((c) => !c.ok);
  const steps = new Map<string, { pass: number; fail: number; problems: number }>();
  const step = (name: string) => steps.get(name) ?? steps.set(name, { pass: 0, fail: 0, problems: 0 }).get(name)!;
  for (const c of w.checks) step(c.step)[c.ok ? "pass" : "fail"]++;
  for (const p of w.problems) step(p.area).problems++;
  const ordered = [...steps.keys()].sort((a, b) => (STEP_ORDER.indexOf(a) + 1 || 99) - (STEP_ORDER.indexOf(b) + 1 || 99));

  const samples = w.metrics.samples;
  const slow = summarize(samples).slice(0, 15);
  const peak = peakWindow(samples);
  const errors = samples.filter((s) => !s.ok);
  // Every seat the person held, in order. The run starts in the first.
  const seats = w.seatLog.filter((x, i, a) => i === 0 || x.seat !== a[i - 1].seat || x.empty !== a[i - 1].empty);
  const seatRole = seats[0].seat;
  const heldRushee = seats.some((x) => x.seat === "rushee");
  const dayMode = w.run.mode === "days";
  const seatText = dayMode
    ? `Day by day: ${(w.days ?? []).filter((d) => d.seat).map((d) => `${SEAT_LABEL[d.seat!]} on ${d.label.split(",")[0]}`).join(", ") || "no seat picked"}`
    : seats
    .map((x, i) => `${SEAT_LABEL[x.seat]}${x.empty ? " (empty: nobody played it, so it counts as a no-show and non-voter)" : ""}${i ? ` from ${x.stage}` : ""}`)
    .join(", then ");
  const L: string[] = [];
  const p = (s = "") => L.push(s);

  p("# Test rush report");
  p();
  p(`Run ${w.run.id.slice(0, 8)}, ${new Date(opts.started).toLocaleString("en-US", { timeZone: "America/Los_Angeles" })} Pacific${opts.label ? `, ${opts.label}` : ""}.`);
  p();
  p(`**Result: ${opts.outcome === "passed" ? "PASS" : opts.outcome === "failed" ? "FAIL" : opts.outcome.toUpperCase()}.** ${w.checks.length - failed.length} of ${w.checks.length} checks passed, ${w.problems.length} problems found, ${dur(Date.now() - opts.started)}.`);
  if (opts.error) p(`\nThe run ended early: ${opts.error}`);
  p();
  p("| Setting | Value |");
  p("|---|---|");
  p(`| Your seat | ${seatText} |`);
  p(`| Rushee path | ${heldRushee || w.run.path !== "votes" ? PATH_LABEL[w.run.path] : "Not used"} |`);
  p(`| Pace | ${dayMode ? "Day by day: Run today and Next day" : PACE_LABEL[w.run.pace]} |`);
  p(`| Seed | ${w.seed} |`);
  p(`| Size | ${w.sizes.rushees} rushees, ${w.sizes.actives} actives, plus 2 strangers and 1 late registrant |`);
  p(`| Bots | ${w.bots.length} personas, ${w.bots.filter((b) => b.person.browser).length} of them on phone sized Chrome, plus the admin bot |`);
  p(`| App | Production build at ${w.appUrl}, local Supabase and Mailpit only |`);
  p();

  p("## Flow steps");
  p();
  p("| Step | Result | Checks | Problems |");
  p("|---|---|---|---|");
  for (const s of ordered) {
    const v = steps.get(s)!;
    p(`| ${s} | ${v.fail || v.problems ? "FAIL" : "pass"} | ${v.pass} of ${v.pass + v.fail} | ${v.problems} |`);
  }
  p();
  p("<details><summary>Every check</summary>");
  p();
  p("| Step | Check | Result |");
  p("|---|---|---|");
  for (const c of w.checks) p(`| ${c.step} | ${cell(c.name)} | ${c.ok ? "pass" : `**FAIL**${c.detail ? `: ${cell(c.detail)}` : ""}`} |`);
  p();
  p("</details>");
  p();

  p("## Problems");
  p();
  if (w.problems.length === 0) p("None.");
  const shown = new Map<string, number>();
  for (const x of w.problems) {
    const k = `${x.area}|${x.message.replace(/^[^:]+'s /, "")}`;
    shown.set(k, (shown.get(k) ?? 0) + 1);
    if (shown.get(k)! > 3) continue;
    p(`- **${x.area}.** ${x.message}${x.detail ? `\n  \`${cell(x.detail).slice(0, 300)}\`` : ""}`);
  }
  const hidden = [...shown.values()].reduce((a, n) => a + Math.max(0, n - 3), 0);
  if (hidden) p(`- And ${hidden} more like the above.`);
  p();

  p("## Your seat");
  p();
  if (dayMode) {
    p("| Day | Seat | Played | Notes |");
    p("|---|---|---|---|");
    for (const d of w.days ?? []) {
      const repeats = d.repeats?.length ? `Run today pressed again ${d.repeats.length} time${d.repeats.length > 1 ? "s" : ""}: ${d.repeats.every((r) => !Object.keys(r.added).length) ? "nothing new" : "something changed"}.` : "";
      p(`| ${d.index + 1}. ${d.label} | ${d.seat ? SEAT_LABEL[d.seat] : "None"} | ${d.played ? "yes" : d.startedAt ? "partly" : "no"} | ${cell([d.note, repeats].filter(Boolean).join(" ") || "")} |`);
    }
    p();
  }
  if (seats.some((x) => x.empty)) p(`The seat was empty. The run waited for it at each step, up to the deadline, then went on.`);
  if (seats.length > 1) p(`You switched seats ${seats.length - 1} time${seats.length > 2 ? "s" : ""}. The seat you left went back to its bot.`);
  if (ledger.youDid.length) p(`Done in your seat: ${ledger.youDid.join("; ")}.`);
  if (ledger.seatLeft.length) p(`Left to the bot when you switched: ${ledger.seatLeft.join("; ")}.`);
  if (ledger.seatMissed.length) p(`Missed, so the run went on without you: ${ledger.seatMissed.join("; ")}.`);
  const cutsBy = [...ledger.cuts].map(([n, c]) => `Cut ${n} by ${c.by === "you" ? "you" : "the admin bot"}`).join(", ");
  if (cutsBy) p(`${cutsBy}.`);
  p();

  p("## What the bots did");
  p();
  const kinds = new Map<string, { ok: number; no: number }>();
  for (const b of [w.admin, ...w.bots]) for (const d of b.did) {
    const k = kinds.get(d.kind) ?? { ok: 0, no: 0 };
    k[d.ok ? "ok" : "no"]++;
    kinds.set(d.kind, k);
  }
  p("| Action | Done | Refused or failed (often on purpose) |");
  p("|---|---|---|");
  for (const [k, v] of [...kinds].sort()) p(`| ${k.replace(/_/g, " ")} | ${v.ok} | ${v.no} |`);
  p();
  p(`Emails: ${[...ledger.emails].map(([n, m]) => `${m.length} after release ${n}`).join(", ") || "none"}.`);
  if (notes.length) p(`Notes by the bots: ${notes.length} written, ${notes.filter((n) => n.edited).length} edited, ${notes.filter((n) => n.deleted).length} deleted.`);
  p();

  p("## Slowest actions");
  p();
  p("| Action | Count | Median | 95th percentile | Slowest |");
  p("|---|---|---|---|---|");
  for (const r of slow) p(`| ${cell(r.label)} | ${r.count} | ${ms(r.p50)} | ${ms(r.p95)} | ${ms(r.max)} |`);
  p();
  p("## Response times at peak");
  p();
  if (peak) {
    p(`The busiest 10 seconds started at ${new Date(peak.from).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles" })}: ${peak.count} requests, ${peak.perSecond.toFixed(1)} a second.`);
    p();
    p("| Action | Count | Median | 95th percentile | Slowest |");
    p("|---|---|---|---|---|");
    for (const r of peak.rows.slice(0, 12)) p(`| ${cell(r.label)} | ${r.count} | ${ms(r.p50)} | ${ms(r.p95)} | ${ms(r.max)} |`);
  }
  // The same, for what people do: check-ins, votes, portals and the screens around them.
  // The rushee probes are left out, since they are the test's own traffic.
  const live = peakWindow(samples.filter((x) => /check ?in|vote|door|gallery|profile|portal|totals|rushees/i.test(x.label) && !/probe|snapshot/i.test(x.label)));
  if (live) {
    p();
    p(`Busiest 10 seconds of people using the app (check-ins, votes, portals, gallery), without the test's own probes: started at ${new Date(live.from).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles" })}, ${live.count} requests, ${live.perSecond.toFixed(1)} a second.`);
    p();
    p("| Action | Count | Median | 95th percentile | Slowest |");
    p("|---|---|---|---|---|");
    for (const r of live.rows.slice(0, 12)) p(`| ${cell(r.label)} | ${r.count} | ${ms(r.p50)} | ${ms(r.p95)} | ${ms(r.max)} |`);
  }
  p();
  p("## Errors");
  p();
  p(errors.length ? `${errors.length} requests failed or timed out:` : "No request failed or timed out.");
  const byLabel = new Map<string, number>();
  for (const e of errors) byLabel.set(e.label, (byLabel.get(e.label) ?? 0) + 1);
  for (const [k, n] of byLabel) p(`- ${k}: ${n}`);
  p();
  p("## Stages");
  p();
  for (let i = 0; i < w.stageLog.length; i++) {
    const s = w.stageLog[i];
    const end = w.stageLog[i + 1]?.at ?? Date.now();
    p(`- ${s.note}: ${dur(end - s.at)}`);
  }
  p();
  p("## Notes");
  p();
  p("- Sign in limits: local Supabase Auth does not enforce its per address limits here, so the run needed no change. It refuses to run if a sign in is rate limited.");
  p("- The admin bot is a local only real admin account (rush.bot.admin@g.ucla.edu), because test personas can never be admins.");
  p("- Bots sign in with their own email code from Mailpit and act with their own session. The service role only reserves persona emails, links accounts, moves the test clock and reads at the end to compare.");
  p();

  const text = L.join("\n");
  const root = w.root;
  writeFileSync(path.join(root, "docs/test-rush-report.md"), text);
  mkdirSync(path.join(root, ".test-rush"), { recursive: true });
  const copy = path.join(root, ".test-rush", `report-${new Date(opts.started).toISOString().replace(/[:.]/g, "-")}-${seatRole}.md`);
  writeFileSync(copy, text);
  // Everything every seat did and saw, for digging into a failure.
  const records = { run: w.run, days: w.days, notes, seats: w.seatLog, parts: ledger.parts, problems: w.problems, checks: w.checks, admin: { did: w.admin.did, saw: w.admin.saw }, bots: w.bots.map((b) => ({ who: b.person.local, name: b.person.fullName, label: b.person.label, rusheeId: b.rusheeId, memberId: b.memberId, did: b.did, saw: b.saw })) };
  writeFileSync(copy.replace(/\.md$/, ".json"), JSON.stringify(records, null, 1));
  return { text, copy };
}
