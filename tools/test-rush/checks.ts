// The checks at the end: what every seat recorded against what the database holds. The
// service role reads here only to compare. It never acts.
import { RELEASED } from "@/lib/status";
import { savedBallot, totalShownFor } from "./bots/active";
import { notes } from "./bots/notes";
import { ledger } from "./conductor";
import { checkDays } from "./days";
import { activeBots, check, problem, rusheeBots, seatBot, type Bot, type World } from "./world";

type Vote = { event_id: string; voter_member_id: string; rushee_id: string; count: number };

async function allRows<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await fetchPage(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
const same = (a: Record<string, number>, b: Record<string, number>) => {
  const ka = Object.keys(a).filter((k) => a[k]);
  const kb = Object.keys(b).filter((k) => b[k]);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
};

export async function runChecks(w: World) {
  const svc = w.svc;
  // Day by day, only what was played is checked: a run can finish on any day.
  const days = w.run.mode === "days";
  const playedRound = (r: number) => !days || w.played.has(r);
  const cutDone = (n: 1 | 2) => !days || ledger.cuts.has(n);
  const registered = !days || Boolean(w.days?.[0]?.played);
  const events = [...w.events.entries()].sort(([a], [b]) => a - b);
  const votingEvents = events.filter(([r]) => r <= 3 && playedRound(r));
  const eventIds = events.map(([, e]) => e.id);
  const votes = await allRows<Vote>((f, t) => svc.from("votes").select("event_id, voter_member_id, rushee_id, count").in("event_id", eventIds).range(f, t));
  const checkIns = await allRows<{ event_id: string; rushee_id: string; method: string; photo_path: string | null }>((f, t) =>
    svc.from("check_ins").select("event_id, rushee_id, method, photo_path").in("event_id", eventIds).range(f, t),
  );
  const { data: evRows } = await svc.from("events").select("id, vote_budget, voting_state, checkin_open").in("id", eventIds);
  const budgetOf = new Map((evRows ?? []).map((e) => [e.id, e.vote_budget]));
  const byId = new Map<string, Bot>();
  for (const b of w.bots) if (b.rusheeId) byId.set(b.rusheeId, b);
  const seatActive = seatBot(w, "active");
  const seatRushee = seatBot(w, "rushee");
  // Who played a seat persona's part: you, its bot, or nobody in time.
  const playedBy = (key: string) => [...ledger.parts].reverse().find((p) => p.key === key)?.by;
  const screens = await yourScreens(w);

  // ---- Votes: every saved ballot matches the database, vote for vote.
  for (const [round, e] of votingEvents) {
    let match = 0;
    let wrong = 0;
    for (const b of activeBots(w).filter((x) => x.memberId)) {
      const db = Object.fromEntries(votes.filter((v) => v.event_id === e.id && v.voter_member_id === b.memberId).map((v) => [v.rushee_id, v.count]));
      if (b === seatActive) {
        // Your seat: its bot's record, your own vote screen, or no votes if nobody voted.
        const by = playedBy(`vote:${round}`);
        const shown = lastVoteScreen(w, screens, round, b.userId);
        const total = sum(db);
        const ok = (by === "bot" && same(savedBallot(b, e.id)?.votes ?? {}, db)) || (shown !== null && shown === total) || (by === "missed" && total === 0);
        check(w, "Your seat", `Round ${round}: the active seat's votes (${by ?? "nobody"}${shown !== null ? `, your screen said ${shown} used` : ""}) match the database (${total})`, ok);
        continue;
      }
      const mine = savedBallot(b, e.id)?.votes ?? {};
      if (same(mine, db)) match++;
      else {
        wrong++;
        if (wrong <= 3) problem(w, "Voting", `${b.person.fullName}'s Round ${round} votes differ from the database`, { recorded: mine, database: db });
      }
    }
    check(w, "Voting", `Round ${round}: every active's recorded votes match the database (${match} actives)`, wrong === 0);
    const perVoter = new Map<string, number>();
    for (const v of votes.filter((x) => x.event_id === e.id)) perVoter.set(v.voter_member_id, (perVoter.get(v.voter_member_id) ?? 0) + v.count);
    const over = [...perVoter.values()].filter((n) => n > (budgetOf.get(e.id) ?? 3)).length;
    check(w, "Voting", `Round ${round}: nobody is over the vote budget`, over === 0, over ? `${over} over` : undefined);
    const here = new Set(checkIns.filter((c) => c.event_id === e.id).map((c) => c.rushee_id));
    const allowed = new Set(ledger.exceptions.filter((x) => x.round === round).map((x) => x.rusheeId));
    const toAbsent = votes.filter((v) => v.event_id === e.id && !here.has(v.rushee_id) && !allowed.has(v.rushee_id)).length;
    check(w, "Voting", `Round ${round}: votes only went to rushees checked in or with an exception`, toAbsent === 0, toAbsent ? `${toAbsent} votes` : undefined);
    const never = activeBots(w).filter((b) => b.person.active?.style === "never" && b.memberId && !b.person.key);
    const neverVoted = never.filter((b) => votes.some((v) => v.event_id === e.id && v.voter_member_id === b.memberId)).length;
    check(w, "Voting", `Round ${round}: actives who never vote have no votes`, neverVoted === 0);
    const state = evRows?.find((x) => x.id === e.id)?.voting_state;
    check(w, "Voting", `Round ${round}: voting is closed`, state === "closed", state ?? undefined);

    // ---- Totals: what every active saw after close is the true sum.
    const truth: Record<string, number> = {};
    for (const v of votes.filter((x) => x.event_id === e.id)) truth[v.rushee_id] = (truth[v.rushee_id] ?? 0) + v.count;
    let seen = 0;
    let off = 0;
    for (const b of activeBots(w)) {
      for (const s of b.saw.filter((x) => x.kind === "totals" && x.data?.eventId === e.id)) {
        seen++;
        if (!same(s.data!.totals as Record<string, number>, truth)) off++;
      }
    }
    check(w, "Totals", `Round ${round}: ${seen} actives saw totals after close, all equal to the database (${sum(truth)} votes)`, seen > 0 && off === 0, off ? `${off} differ` : undefined);
  }

  // ---- Check-ins: the run's record against the database.
  for (const [round, e] of events.filter(([r]) => playedRound(r))) {
    const recorded = new Set<string>();
    for (const b of rusheeBots(w)) {
      if (b.did.some((d) => d.kind === "check_in" && d.ok && d.data?.round === round)) recorded.add(b.rusheeId!);
    }
    for (const b of w.bots) {
      for (const d of b.did.filter((x) => x.kind === "door_check_in" && x.ok && x.data?.eventId === e.id)) recorded.add(d.data!.rusheeId as string);
    }
    for (const d of w.admin.did.filter((x) => x.kind === "undo_check_in" && x.ok && x.data?.eventId === e.id)) recorded.delete(d.data!.rusheeId as string);
    const inDb = checkIns.filter((c) => c.event_id === e.id);
    const dbSet = new Set(inDb.map((c) => c.rushee_id));
    // Your seat's check-in, if you made it: your portal said so.
    if (seatRushee.rusheeId && playedBy(`checkin:${round}`) === "you") {
      const said = screens.some((x) => x.view === "rushee" && x.user_id === seatRushee.userId && x.body.includes(`You're checked in to ${e.name}`));
      check(w, "Your seat", `${e.name}: you checked in, your portal said so and the database has it`, said && dbSet.has(seatRushee.rusheeId));
      recorded.add(seatRushee.rusheeId);
    }
    const missing = [...recorded].filter((id) => !dbSet.has(id));
    const extra = [...dbSet].filter((id) => !recorded.has(id));
    check(w, "Check-in", `${e.name}: ${recorded.size} recorded check-ins match the database`, missing.length === 0 && extra.length === 0, missing.length || extra.length ? `missing ${missing.length}, extra ${extra.length}` : undefined);
    if (round <= 3) {
      const noSelfie = inDb.filter((c) => c.method === "self" && !c.photo_path).length;
      check(w, "Check-in", `${e.name}: every self check-in has a selfie`, noSelfie === 0);
    }
    const invited = ledger.invited.get(round);
    if (invited) {
      const uninvited = inDb.filter((c) => !invited.has(c.rushee_id)).length;
      check(w, "Check-in", `${e.name}: nobody outside the round is checked in`, uninvited === 0, uninvited ? `${uninvited}` : undefined);
    }
    const open = evRows?.find((x) => x.id === e.id)?.checkin_open;
    check(w, "Check-in", `${e.name}: check-in is closed`, open === false);
  }

  // ---- Cuts: decided from the real votes, ties settled by hand, your path kept.
  const { data: cuts } = await svc.from("cuts").select("id, cut_number, revision, released_at, cut_decisions(rushee_id, advance, by_hand)").eq("cycle_id", w.cycleId);
  const advancedAt = new Map<number, Set<string>>();
  for (const n of ([1, 2] as const).filter(cutDone)) {
    const c = cuts?.find((x) => x.cut_number === n);
    if (!c) {
      check(w, "Cuts", `Cut ${n} was made`, false);
      continue;
    }
    const rounds = n === 1 ? [1, 2] : [3];
    const ids = rounds.map((r) => w.events.get(r)!.id);
    const score = new Map<string, number>();
    for (const v of votes.filter((x) => ids.includes(x.event_id))) score.set(v.rushee_id, (score.get(v.rushee_id) ?? 0) + v.count);
    const ds = c.cut_decisions;
    const expectPool = n === 1 ? ledger.registered : advancedAt.get(1) ?? new Set();
    const pool = new Set(ds.map((d) => d.rushee_id));
    check(w, "Cuts", `Cut ${n}: the pool is everyone still in (${pool.size})`, pool.size === expectPool.size && [...pool].every((id) => expectPool.has(id)));
    // Without the by hand rows, everyone who advanced scored more than everyone who did not.
    const auto = ds.filter((d) => !d.by_hand).map((d) => ({ id: d.rushee_id, advance: d.advance, score: score.get(d.rushee_id) ?? 0 }));
    const lowestIn = Math.min(...auto.filter((d) => d.advance).map((d) => d.score));
    const highestOut = Math.max(...auto.filter((d) => !d.advance).map((d) => d.score));
    check(w, "Cuts", `Cut ${n}: everyone advanced on votes outscored everyone cut on votes (${lowestIn} > ${highestOut})`, auto.length === 0 || lowestIn > highestOut || !isFinite(lowestIn) || !isFinite(highestOut));
    const advanced = new Set(ds.filter((d) => d.advance).map((d) => d.rushee_id));
    advancedAt.set(n, advanced);
    const entry = ledger.cuts.get(n);
    if (entry?.by === "bot" && entry.plan) {
      const p = entry.plan;
      const planned = new Set(p.advance);
      const differs = [...advanced].filter((id) => !planned.has(id)).length + p.advance.filter((id) => !advanced.has(id)).length;
      check(w, "Cuts", `Cut ${n}: the database holds exactly the admin bot's cut (${advanced.size} advance)`, differs === 0, differs ? `${differs} differ` : undefined);
      for (const t of p.ties) {
        const handled = t.ids.every((id) => ds.find((d) => d.rushee_id === id)?.by_hand);
        check(w, "Cuts", `Cut ${n}: the tie at ${t.score} votes (${t.ids.length} rushees) was settled by hand`, handled);
      }
    }
    // The admin bot's cuts follow your rushee path. A cut you made yourself is yours.
    for (const f of entry?.by === "bot" ? (entry.plan?.forced ?? []) : []) {
      const d = ds.find((x) => x.rushee_id === f.id);
      check(w, "Cuts", `Cut ${n}: your rushee seat ${f.advance ? "advanced" : "was cut"} as the path "${w.run.path}" says`, Boolean(d && d.advance === f.advance));
    }
    if (n === 2) {
      const cutEarlier = [...ledger.registered].filter((id) => !(advancedAt.get(1) ?? new Set()).has(id));
      const inPool = cutEarlier.filter((id) => pool.has(id)).length;
      check(w, "Cuts", "Cut 2: nobody cut at Cut 1 is in it", inPool === 0);
    }
    check(w, "Release", `Cut ${n} is released`, Boolean(c.released_at));
  }

  // ---- Releases: what every rushee can now see.
  const releases = await allRows<{ rushee_id: string; released_status: string; released_at: string | null }>((f, t) =>
    svc.from("rushee_releases").select("rushee_id, released_status, released_at").in("rushee_id", [...ledger.registered]).range(f, t),
  );
  const a1 = advancedAt.get(1) ?? new Set();
  const a2 = advancedAt.get(2) ?? new Set();
  let wrongStatus = 0;
  const c1 = cuts?.some((c) => c.cut_number === 1 && c.released_at);
  const c2 = cuts?.some((c) => c.cut_number === 2 && c.released_at);
  for (const id of ledger.registered) {
    const want = !c1 ? "registered" : !a1.has(id) ? "not_moving_forward" : !c2 ? "invited_next_round" : !a2.has(id) ? "not_moving_forward" : "application_open";
    const got = releases.find((r) => r.rushee_id === id)?.released_status;
    if (got !== want) {
      wrongStatus++;
      if (wrongStatus <= 3) problem(w, "Release", `${byId.get(id)?.person.fullName ?? id} has status ${got}, expected ${want}`);
    }
  }
  check(w, "Release", `Every rushee's released status follows the cuts released so far (${ledger.registered.size})`, wrongStatus === 0);
  // The last status your rushee portal showed is the one in the database.
  const yourPortal = screens.filter((x) => x.view === "rushee" && x.user_id === seatRushee.userId && x.path.startsWith("/portal") && /Your status/.test(x.body)).at(-1);
  if (yourPortal && seatRushee.rusheeId) {
    const label = Object.values(RELEASED).map((r) => r.label).find((l) => new RegExp(`Your status\\s+${l}`).test(yourPortal.body));
    const db = releases.find((r) => r.rushee_id === seatRushee.rusheeId)?.released_status;
    const changedSince = db && db !== "registered" && new Date(yourPortal.created_at).getTime() < new Date(releases.find((r) => r.rushee_id === seatRushee.rusheeId)?.released_at ?? 0).getTime();
    const dbLabel = db ? RELEASED[db as keyof typeof RELEASED].label : "none";
    check(
      w,
      "Your seat",
      changedSince ? `Your portal last showed "${label ?? "none"}", before a release changed it to "${dbLabel}"` : `Your portal's last status (${label ?? "none"}) matches the database (${dbLabel})`,
      Boolean(changedSince) || label === dbLabel,
    );
  }
  // The portal statuses the bots saw after each release.
  for (const n of ([1, 2] as const).filter(cutDone)) {
    const seen = rusheeBots(w).filter((b) => b.saw.some((s) => s.kind === "portal" && s.data?.why === `after release ${n}`)).length;
    const pool = ledger.cuts.get(n)?.pool.length ?? 0;
    check(w, "Release", `Release ${n}: ${seen} rushees opened their portal after the release`, seen > 0 && seen <= pool);
  }

  // ---- Emails: one per rushee per release, the same for everyone, no result in it.
  const { data: emailLog } = await svc.from("email_log").select("cut_id, rushee_id, status, to_email").eq("cycle_id", w.cycleId);
  // Word stems, so "congratulations", "invitation" and "advancing" count as well.
  const DECISION = /\b(moving on|moving forward|not moving|invit\w*|congrat\w*|sorry|unfortunate\w*|advanc\w*|cuts?|reject\w*|bids?|accept\w*|application (is )?open|next (round|event)|select\w*|made it|did not make|not this time|good news|bad news)\b/i;
  const emailOf = new Map(rusheeBots(w).filter((b) => b.rusheeId).map((b) => [b.rusheeId!, b.email]));
  for (const n of ([1, 2] as const).filter(cutDone)) {
    const mails = ledger.emails.get(n) ?? [];
    const pool = ledger.cuts.get(n)?.pool ?? [];
    const want = new Set(pool.map((id) => emailOf.get(id)));
    const to = mails.map((m) => m.to);
    const dupes = to.length - new Set(to).size;
    const missing = [...want].filter((e) => e && !to.includes(e)).length;
    const stray = to.filter((e) => !want.has(e)).length;
    check(w, "Emails", `Release ${n}: ${mails.length} emails, one for each of the ${pool.length} rushees in the cut`, dupes === 0 && missing === 0 && stray === 0, `duplicates ${dupes}, missing ${missing}, to others ${stray}`);
    const badSubject = mails.filter((m) => m.subject !== "Application update").length;
    check(w, "Emails", `Release ${n}: every subject is "Application update"`, badSubject === 0);
    const leaky = mails.filter((m) => DECISION.test(m.text) || DECISION.test(m.subject) || DECISION.test(m.html.replace(/<[^>]+>/g, " ")));
    check(w, "Emails", `Release ${n}: no email hints at the result`, leaky.length === 0, leaky[0] ? `${leaky[0].subject} | ${leaky[0].text.slice(0, 140)}` : undefined);
    const bodies = new Set(mails.map((m) => m.text.trim()));
    check(w, "Emails", `Release ${n}: every email is the same text`, bodies.size <= 1, `${bodies.size} different bodies`);
    const noLink = mails.filter((m) => !m.text.includes(`${w.appUrl}/portal`)).length;
    check(w, "Emails", `Release ${n}: every email links to the portal`, noLink === 0);
    const cutId = cuts?.find((c) => c.cut_number === n)?.id;
    const logged = (emailLog ?? []).filter((l) => l.cut_id === cutId);
    check(w, "Emails", `Release ${n}: email_log has one sent row per rushee (${logged.filter((l) => l.status === "sent").length})`, logged.length === pool.length && logged.every((l) => l.status === "sent"));
  }
  const afterAftermath = (await w.mail.updatesTo(`.${w.code}@dsp.test`)).length;
  check(w, "Aftermath", "No email is sent after the last release", afterAftermath === 0, `${afterAftermath} emails`);

  // ---- The audit log.
  // Only this run's rows: the log keeps every run, far more than one read returns.
  const cutIds = (cuts ?? []).map((c) => c.id);
  const memberIds = [...activeBots(w), ...w.bots.filter((b) => b.person.role === "stranger")].map((b) => b.memberId).filter(Boolean) as string[];
  const { data: strangerMembers } = await svc.from("members").select("id").in("user_id", w.bots.filter((b) => b.person.role === "stranger").map((b) => b.userId));
  const targets = [...cutIds, ...memberIds, ...(strangerMembers ?? []).map((m) => m.id)];
  const audit = await allRows<{ action: string; target_id: string | null }>((f, t) => svc.from("audit_log").select("action, target_id").in("target_id", targets).range(f, t));
  const has = (a: string, n: number) => audit.filter((x) => x.action === a).length >= n;
  const cutsMade = ([1, 2] as const).filter((n) => cutDone(n)).length;
  if (cutsMade) {
    check(w, "Audit log", `${cutsMade === 2 ? "Both cuts are" : "The cut is"} in the audit log`, has("cut.make", cutsMade));
    check(w, "Audit log", `${cutsMade === 2 ? "Both releases are" : "The release is"} in the audit log`, has("cut.release", cutsMade));
  }
  const approvals = activeBots(w).filter((b) => b.memberId).length;
  if (registered) check(w, "Audit log", "Approvals and revokes are in the audit log", has("member.approve", Math.min(1, approvals)) && has("member.revoke", 1));

  // ---- Pending members saw nothing.
  const probes = w.bots.flatMap((b) => b.saw.filter((s) => s.kind === "pending_probe"));
  if (registered) check(w, "Members", `${probes.length} pending or revoked members saw no rushee data`, probes.length > 0 && probes.every((p) => (p.data!.leaks as string[]).length === 0));

  // ---- Actives see the active cycle only.
  const scopes = w.bots.flatMap((b) => b.saw.filter((s) => s.kind === "cycle_scope"));
  if (votingEvents.length) check(w, "Active access", `${scopes.length} active looks found nothing from another cycle`, scopes.length > 0 && scopes.every((s) => (s.data!.leaks as string[]).length === 0));
  const snoops = rusheeBots(w).flatMap((b) => b.saw.filter((s) => s.kind === "snoop"));
  if (cutsMade) check(w, "Rushee access", `${snoops.length} snooping rushees tried every screen on their phones`, snoops.length > 0);

  // ---- Rushee access, from every snapshot.
  const snaps = rusheeBots(w).flatMap((b) => b.saw.filter((s) => s.kind === "probe"));
  if (snaps.length || !days) check(w, "Rushee access", `${snaps.length} rushee snapshots found nothing a rushee may not read, comments included`, snaps.length > 0 && snaps.every((s) => (s.data!.leaks as string[]).length === 0));

  // ---- Check-in takes under 30 seconds on a phone, from tapping Check in to "You're checked in".
  const phone = w.metrics.samples.filter((x) => x.label === "phone check in" && x.ok).map((x) => x.ms);
  if (!days || [1, 2, 3, 4].some((r) => w.played.has(r))) {
    check(w, "Check-in", `Phone check-in under 30 seconds (${phone.length} on phones, slowest ${Math.round(Math.max(0, ...phone))} ms)`, phone.length > 0 && Math.max(...phone) < 30_000);
  }

  await checkNotes(w);
  if (days) checkDays(w);
  await checkScreens(w);
}

// ---------------------------------------------------------------------------
// Notes: every comment a bot wrote, edited or deleted, against the database.
// ---------------------------------------------------------------------------

async function checkNotes(w: World) {
  const { data: rushees } = await w.svc.from("rushees").select("id").eq("cycle_id", w.cycleId);
  const ids = (rushees ?? []).map((r) => r.id);
  if (!ids.length) return;
  const rows = await allRows<{ id: string; rushee_id: string; author_member_id: string; event_id: string | null; body: string; deleted_at: string | null; edited_at: string | null }>((f, t) =>
    w.svc.from("comments").select("id, rushee_id, author_member_id, event_id, body, deleted_at, edited_at").in("rushee_id", ids).range(f, t),
  );
  if (!rows.length && !notes.length) return;
  const byId = new Map(rows.map((r) => [r.id, r]));
  let wrong = 0;
  for (const n of notes) {
    const r = n.id ? byId.get(n.id) : undefined;
    const want = w.events.get(n.round)?.id;
    const ok = Boolean(r && r.body === n.body && r.author_member_id === n.memberId && r.rushee_id === n.rusheeId && Boolean(r.deleted_at) === Boolean(n.deleted) && r.event_id === want && Boolean(r.edited_at) === Boolean(n.edited));
    if (!ok) {
      wrong++;
      if (wrong <= 3) problem(w, "Notes", `A note by ${n.by} differs from the database`, { recorded: n, database: r ?? null });
    }
  }
  const live = notes.filter((n) => !n.deleted).length;
  check(w, "Notes", `${notes.length} notes the bots wrote (${live} kept, ${notes.filter((n) => n.edited).length} edited, ${notes.length - live} deleted) match the database, tagged to their event`, wrong === 0);
  // Every comment in the database is one a bot recorded, or yours.
  const you = seatBot(w, "active").memberId;
  const known = new Set(notes.map((n) => n.id));
  const yours = rows.filter((r) => r.author_member_id === you && !known.has(r.id));
  const stray = rows.filter((r) => !known.has(r.id) && r.author_member_id !== you);
  check(w, "Notes", `No comment in the database that nobody wrote (${stray.length})`, stray.length === 0);
  if (yours.length) {
    const tagged = yours.filter((r) => r.event_id).length;
    check(w, "Your seat", `Your ${yours.length} notes as the active seat are in the database under your name, ${tagged} tagged to an event`, true);
  }
}

// ---------------------------------------------------------------------------
// Your screens, recorded by the bar while you played.
// ---------------------------------------------------------------------------

type Screen = { view: string; user_id: string; path: string; body: string; created_at: string };

async function yourScreens(w: World): Promise<Screen[]> {
  const { data } = await w.svc.from("test_run_screens").select("view, user_id, path, body, created_at").eq("run_id", w.run.id).order("id");
  return data ?? [];
}

// "2 of 3 votes used" on your last saved vote screen while that round's voting was open.
function lastVoteScreen(w: World, screens: Screen[], round: number, userId: string): number | null {
  const win = ledger.votingOpen.get(round);
  if (!win) return null;
  const last = screens
    .filter((x) => x.view === "active" && x.user_id === userId && x.path.startsWith("/vote"))
    .filter((x) => {
      const t = new Date(x.created_at).getTime();
      return t >= win.from && (!win.to || t <= win.to);
    })
    .filter((x) => /\bSaved\b/.test(x.body))
    .at(-1);
  const m = last ? /(\d+) of \d+ votes used/.exec(last.body) : null;
  return m ? Number(m[1]) : null;
}

async function checkScreens(w: World) {
  const screens = await yourScreens(w);
  const browserScreens = w.bots.filter((b) => b.person.browser).flatMap((b) => b.saw.filter((s) => s.kind === "screen").map((s) => ({ b, s })));
  // released_at is on the test cycle's simulated clock. Screens are stamped in real time,
  // so compare with the real time the release was logged.
  const { data: cuts } = await w.svc.from("cuts").select("id, cut_number").eq("cycle_id", w.cycleId);
  const { data: logged } = await w.svc.from("audit_log").select("target_id, created_at").eq("action", "cut.release").in("target_id", (cuts ?? []).map((c) => c.id));
  const released = (n: number) => logged?.find((l) => l.target_id === cuts?.find((c) => c.cut_number === n)?.id)?.created_at;
  const { data: rushees } = await w.svc.from("rushees").select("id, user_id, profiles(full_name)").eq("cycle_id", w.cycleId);
  const names = (rushees ?? []).map((r) => ({ user: r.user_id, name: r.profiles?.full_name ?? "" })).filter((r) => r.name.length > 5);

  const rusheeRule = (userId: string, text: string, at: string) => {
    const broken: string[] = [];
    const other = names.find((n) => n.user !== userId && text.includes(n.name));
    if (other) broken.push(`showed another rushee's name (${other.name})`);
    if (/\b\d+ votes?\b|\bvote totals?\b|\btall(y|ies)\b|\bIn pipeline\b|\bcutoff\b/i.test(text)) broken.push("showed votes, tallies or pipeline status");
    const r1 = released(1);
    const r2 = released(2);
    const t = new Date(at).getTime();
    if (/Not moving forward|Invited|Application open/.test(text) && !(r1 && t >= new Date(r1).getTime() - 2_000)) broken.push("showed a result before Cut 1 was released");
    if (/Application open/.test(text) && !(r2 && t >= new Date(r2).getTime() - 2_000)) broken.push("showed Application open before Cut 2 was released");
    return broken;
  };
  // While a round's voting is open, no total for it shows anywhere. Your own "2 of 3 votes
  // used" is fine.
  const activeRule = (text: string, at: number) => {
    const broken: string[] = [];
    if (/transcript/i.test(text)) broken.push("mentioned a transcript");
    for (const [round, win] of ledger.votingOpen) {
      if (at < win.from || (win.to && at > win.to)) continue;
      const name = w.events.get(round)!.name;
      if (/Vote totals(?! show)/.test(text) || totalShownFor(text, name, [...w.events.values()].map((e) => e.name))) broken.push(`showed a total for ${name} while its voting was open`);
    }
    return broken;
  };
  let bad = 0;
  for (const s of screens ?? []) {
    const broken = s.view === "rushee" ? rusheeRule(s.user_id, s.body, s.created_at) : s.view === "active" ? activeRule(s.body, new Date(s.created_at).getTime()) : [];
    if (broken.length) {
      bad++;
      problem(w, "Your screens", `Your ${s.view} screen ${s.path} ${broken.join("; ")}`, s.body.slice(0, 200));
    }
  }
  check(w, "Your screens", `${screens?.length ?? 0} of your screens showed only what the role may see`, bad === 0);
  let badBots = 0;
  for (const { b, s } of browserScreens) {
    const text = String(s.data!.text ?? "");
    const broken = b.person.role === "rushee" ? rusheeRule(b.userId, text, new Date(s.at).toISOString()) : activeRule(text, s.at);
    if ((s.data!.width as number) > 392) broken.push(`was wider than the phone (${s.data!.width}px)`);
    if (broken.length) {
      badBots++;
      if (badBots <= 5) problem(w, "Phone screens", `${b.person.fullName}'s phone screen "${s.data!.label}" ${broken.join("; ")}`, text.slice(0, 200));
    }
  }
  check(w, "Phone screens", `${browserScreens.length} phone screens showed only what the role may see, at phone width`, badBots === 0);
}
