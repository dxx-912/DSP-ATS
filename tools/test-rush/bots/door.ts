// A door active: finds people by name and checks them in, through the Door screen's actions.
import { did, problem, type Bot, type World } from "../world";
import * as phone from "./browser";

type Match = { id: string; name: string; checkedIn: boolean };

export async function checkInByName(w: World, door: Bot, eventId: string, eventName: string, who: { id: string; name: string }, expect: "ok" | "refused") {
  if (door.person.browser) {
    const r = await phone.doorCheckIn(w, door, eventName, who.name);
    did(w, door, "door_check_in", r.ok, { eventId, rusheeId: who.id, expect, message: r.message, via: "browser" });
    if (expect === "ok" && !r.ok) problem(w, "Door", `The door could not check in ${who.name} at ${eventName}`, r.message);
    if (expect === "refused" && (r.ok || r.message !== "Not on the list for this event")) problem(w, "Door", `The door was not refused with the one message for ${who.name}`, r.message);
    return r.ok;
  }
  const search = w.actions.get("app/door/actions.ts", "searchDoor");
  const byName = w.actions.get("app/door/actions.ts", "checkInByName");
  const found = await door.session.action<{ matches: Match[]; error?: string }>("searchDoor", search, [eventId, who.name], { page: "/door" });
  const match = found.value?.matches.find((m) => m.id === who.id);
  if (!match) {
    did(w, door, "door_check_in", false, { eventId, rusheeId: who.id, expect, message: found.value?.error ?? "not found by name" });
    problem(w, "Door", `The door search did not find ${who.name}`, found.value?.error);
    return false;
  }
  const r = await door.session.action<{ error?: string }>("checkInByName", byName, [eventId, who.id], { page: "/door" });
  const ok = !r.value?.error;
  did(w, door, "door_check_in", ok, { eventId, rusheeId: who.id, expect, message: r.value?.error ?? null });
  if (expect === "ok" && !ok) problem(w, "Door", `The door could not check in ${who.name} at ${eventName}`, r.value?.error);
  if (expect === "refused" && (ok || r.value?.error !== "Not on the list for this event")) problem(w, "Door", `The door was not refused with the one message for ${who.name}`, r.value?.error);
  return ok;
}
