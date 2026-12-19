// Notes: actives write short, professional, made up comments on rushees they met at an
// event, through the profile's comment actions, as themselves. Some edit or delete one.
import { unit } from "../plan";
import { did, problem, saw, type Bot, type World } from "../world";

const OPENERS = [
  "Talked about", "Spent a while on", "We got into", "Good conversation about", "Asked me about", "Told me about",
];
const TOPICS = [
  "their summer internship search", "the consulting committee", "a case competition they did last quarter", "their favorite econ class",
  "study abroad plans", "a startup idea from a hackathon", "their research lab", "volunteering at a food bank", "intramural soccer",
  "why they picked their major", "working part time on campus", "the professional events this week", "learning to code on their own",
  "running a club fundraiser", "their goals for next year",
];
const TRAITS = [
  "Asked thoughtful questions.", "Easy to talk to.", "Clear about why they want to join.", "Quiet at first, opened up later.",
  "Good energy with the group.", "Listened well and followed up.", "Introduced me to two other rushees.", "Seemed genuinely curious about the chapter.",
  "Polished and prepared.", "A bit nervous but friendly.",
];

// A note for one rushee, made up from the seed. Never anything personal or real.
export function noteFor(w: World, b: Bot, round: number, rushee: { id: string; name: string }, salt = "") {
  const u = (what: string) => unit(w.seed, "note", what, round, b.person.sort, rushee.id, salt);
  const pick = <T,>(list: T[], what: string) => list[Math.floor(u(what) * list.length)];
  const first = rushee.name.split(" ")[0];
  return `Met ${first}. ${pick(OPENERS, "o")} ${pick(TOPICS, "t")}. ${pick(TRAITS, "r")}`;
}

// What every note bot wrote, kept so the checks can compare it with the database.
export type Note = { id: string | null; by: string; memberId: string; rusheeId: string; body: string; round: number; at: number; deleted?: boolean; edited?: boolean };
export const notes: Note[] = [];

type Row = { id: string; body: string; mine: boolean; author_name: string; event_name: string | null };

async function myNewest(b: Bot, rusheeId: string, body: string) {
  const { data } = await b.session.q("comments", (db) => db.rpc("rushee_comments", { p_rushee_id: rusheeId }));
  return ((data ?? []) as Row[]).find((c) => c.mine && c.body === body) ?? null;
}

// Adds a comment through the profile page's action, then reads it back as this active.
export async function write(w: World, b: Bot, round: number, rushee: { id: string; name: string }, body: string) {
  const ref = w.actions.get("app/rushees/[id]/actions.ts", "addComment");
  const r = await b.session.action<{ error?: string }>("addComment", ref, [rushee.id, body], { page: `/rushees/${rushee.id}` });
  const ok = !r.value?.error;
  const row = ok ? await myNewest(b, rushee.id, body) : null;
  const note: Note = { id: row?.id ?? null, by: b.person.local, memberId: b.memberId!, rusheeId: rushee.id, body, round, at: Date.now() };
  if (ok) notes.push(note);
  did(w, b, "comment", ok && Boolean(row), { round, rusheeId: rushee.id, id: row?.id, body, error: r.value?.error, event: row?.event_name });
  if (!ok || !row) problem(w, "Notes", `${b.person.fullName} could not add a comment on ${rushee.name}`, r.value?.error ?? "not found after saving");
  return note;
}

export async function edit(w: World, b: Bot, note: Note, body: string) {
  const ref = w.actions.get("app/rushees/[id]/actions.ts", "editComment");
  const r = await b.session.action<{ error?: string }>("editComment", ref, [note.rusheeId, note.id, body], { page: `/rushees/${note.rusheeId}` });
  const ok = !r.value?.error;
  if (ok) {
    note.body = body;
    note.edited = true;
  }
  did(w, b, "edit_comment", ok, { id: note.id, body, error: r.value?.error });
  if (!ok) problem(w, "Notes", `${b.person.fullName} could not edit their own comment`, r.value?.error);
}

export async function remove(w: World, b: Bot, note: Note) {
  const ref = w.actions.get("app/rushees/[id]/actions.ts", "deleteComment");
  const r = await b.session.action<{ error?: string }>("deleteComment", ref, [note.rusheeId, note.id], { page: `/rushees/${note.rusheeId}` });
  const ok = !r.value?.error;
  if (ok) note.deleted = true;
  did(w, b, "delete_comment", ok, { id: note.id, error: r.value?.error });
  if (!ok) problem(w, "Notes", `${b.person.fullName} could not delete their own comment`, r.value?.error);
}

// Someone else's comment: editing and deleting it are refused.
export async function tryOthers(w: World, b: Bot, note: Note) {
  const e = await b.session.action<{ error?: string }>("editComment", w.actions.get("app/rushees/[id]/actions.ts", "editComment"), [note.rusheeId, note.id, "Changed by someone else"], { page: `/rushees/${note.rusheeId}` });
  const d = await b.session.action<{ error?: string }>("deleteComment", w.actions.get("app/rushees/[id]/actions.ts", "deleteComment"), [note.rusheeId, note.id], { page: `/rushees/${note.rusheeId}` });
  const refused = Boolean(e.value?.error && d.value?.error);
  saw(w, b, "others_comment", { id: note.id, edit: e.value?.error ?? null, remove: d.value?.error ?? null });
  if (!refused) problem(w, "Notes", `${b.person.fullName} could change someone else's comment`, { edit: e.value, remove: d.value });
  return refused;
}

// The profile as an active sees it: the comment shows with the author's name.
export async function seeOnProfile(w: World, b: Bot, note: Note, authorName: string) {
  const page = await b.session.page("profile", `/rushees/${note.rusheeId}`);
  const shown = page.text.includes(note.body) && page.text.includes(authorName) && page.text.includes("Visible to all actives. Keep it professional.");
  saw(w, b, "comment_on_profile", { id: note.id, shown });
  if (!shown) problem(w, "Notes", `${b.person.fullName} did not see ${authorName}'s comment on the profile`);
  return shown;
}
