// Who is in a run and how each bot behaves. Everything comes from the seed, so the same
// seed and sizes give the same people and the same behavior.
import { Faker, base, en } from "@faker-js/faker";
import { EBOARD_ACTIVES, ROSTER } from "@/lib/test-cycles/roster";
import { YEARS } from "@/lib/status";
import { SEAT_PERSONA } from "@/lib/test-rush/config";

export function unit(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  h += 0x6d2b79f5;
  let t = h;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const RUSHEE_QUIRKS = ["wrong_code", "no_selfie", "double_tap", "drop_connection", "snoop", "door", "edits_profile"] as const;
export type Quirk = (typeof RUSHEE_QUIRKS)[number];
export type Attendance = "normal" | "no_show" | "late" | "misses_r1";
export type Strength = "strong" | "average" | "weak";

export const ACTIVE_STYLES = ["early", "changer", "last_second", "never", "overspend", "absent", "peeker", "normal"] as const;
export type Style = (typeof ACTIVE_STYLES)[number];

export type Person = {
  key: string | null;
  kind: "rushee" | "active" | "pending" | "new_user";
  role: "rushee" | "active" | "stranger" | "latecomer";
  sort: number;
  local: string;
  fullName: string;
  preferred: string | null;
  pronouns: string | null;
  phone: string;
  year: string;
  major: string;
  sex: "female" | "male";
  browser: boolean;
  label: string;
  rushee?: { strength: Strength; quality: number; attendance: Attendance; quirks: Quirk[] };
  active?: { style: Style; door: boolean; nib: boolean; className: string };
};

const MAJORS = [
  "Business Economics", "Economics", "Computer Science", "Cognitive Science", "Statistics and Data Science",
  "Mathematics of Computation", "Psychology", "Political Science", "Communication", "Mechanical Engineering",
  "Molecular Biology", "Sociology", "Applied Mathematics", "Data Theory", "Electrical Engineering",
  "Philosophy", "Global Studies", "Public Affairs", "Design Media Arts", "Psychobiology",
];

// The browser bots: real phone sized Chrome, tapping through the screens.
const BROWSER_RUSHEE_QUIRKS: (Quirk | null)[] = [null, "wrong_code", "no_selfie", "double_tap", "drop_connection", "snoop"];
const BROWSER_ACTIVE_STYLES: Style[] = ["early", "changer", "last_second", "peeker", "normal"];

export function planPeople(seed: number, rushees: number, actives: number): Person[] {
  const f = new Faker({ locale: [en, base] });
  f.seed(Math.floor(unit(seed, "people") * 2 ** 31));
  const people: Person[] = [];
  const names = new Set<string>();
  const uniqueName = (sex: "female" | "male") => {
    for (;;) {
      const n = `${f.person.firstName(sex)} ${f.person.lastName()}`;
      if (!names.has(n)) {
        names.add(n);
        return n;
      }
    }
  };
  const pad = (n: number) => String(n).padStart(3, "0");

  // Rushees. Quirks are dealt in a fixed order first, so every one of them happens even
  // in a small run, then at random.
  const forced: Quirk[] = ["wrong_code", "no_selfie", "double_tap", "drop_connection", "snoop", "door", "edits_profile"];
  for (let i = 0; i < rushees; i++) {
    const u = (what: string) => unit(seed, "rushee", what, i);
    const sex = i % 2 === 0 ? "female" : "male";
    const isYou = i === 0;
    const strength: Strength = isYou ? "average" : u("strength") < 0.1 ? "strong" : u("strength") < 0.35 ? "weak" : "average";
    const quality = strength === "strong" ? 0.85 + 0.15 * u("q") : strength === "weak" ? 0.25 * u("q") : 0.3 + 0.4 * u("q");
    const a = u("attendance");
    // Each kind of attendance happens at least once, whatever the size.
    const dealt: Record<number, Attendance> = { 15: "no_show", 16: "late", 17: "misses_r1", 18: "no_show" };
    const attendance: Attendance = isYou ? "normal" : dealt[i] ?? (a < 0.05 ? "no_show" : a < 0.13 ? "late" : a < 0.2 ? "misses_r1" : "normal");
    const quirks = new Set<Quirk>();
    if (!isYou) {
      // Two of each forced quirk among the first rushees, after the seat.
      const slot = i - 1;
      if (slot >= 0 && slot < forced.length * 2) quirks.add(forced[slot % forced.length]);
      const odds: Record<Quirk, number> = { wrong_code: 0.06, no_selfie: 0.05, double_tap: 0.05, drop_connection: 0.05, snoop: 0.06, door: 0.04, edits_profile: 0.03 };
      for (const q of Object.keys(odds) as Quirk[]) if (u(`quirk-${q}`) < odds[q]) quirks.add(q);
    }
    // A no show never checks in, so their check-in quirks would never happen.
    if (attendance === "no_show") for (const q of ["wrong_code", "no_selfie", "double_tap", "drop_connection", "door"] as Quirk[]) quirks.delete(q);
    const fullName = uniqueName(sex);
    people.push({
      key: isYou ? SEAT_PERSONA.rushee : null,
      kind: "rushee",
      role: "rushee",
      sort: people.length,
      local: isYou ? SEAT_PERSONA.rushee : `r${pad(i)}`,
      fullName,
      preferred: u("pref") < 0.12 ? f.person.firstName(sex) : null,
      pronouns: u("pron") < 0.5 ? (sex === "female" ? "she/her" : "he/him") : null,
      phone: f.helpers.replaceSymbols("(310) 555-####"),
      year: YEARS[Math.min(YEARS.length - 1, Math.floor(u("year") ** 1.4 * YEARS.length))],
      major: MAJORS[Math.floor(u("major") * MAJORS.length)],
      sex,
      browser: false,
      label: isYou ? "Your rushee seat" : `Bot: ${strength}${attendance !== "normal" ? `, ${attendance.replace("_", " ").replace("r1", "Round 1")}` : ""}${quirks.size ? `, ${[...quirks].join(", ").replaceAll("_", " ")}` : ""}`,
      rushee: { strength, quality, attendance, quirks: [...quirks] },
    });
  }
  // Browser rushees: the first bot with each quirk, who comes to every event.
  for (const q of BROWSER_RUSHEE_QUIRKS) {
    const p = people.find((x) => x.role === "rushee" && x.key === null && !x.browser && x.rushee!.attendance === "normal" && (q ? x.rushee!.quirks.includes(q) : x.rushee!.quirks.length === 0 && x.rushee!.strength !== "weak"));
    if (p) {
      p.browser = true;
      p.label += ", phone browser";
    }
  }

  // Actives: real names from the chapter roster. The seat first, then e-board, then others.
  const others = ROSTER.filter((a) => !a.position).map((a) => ({ a, o: unit(seed, "active", a.name) })).sort((x, y) => x.o - y.o).map((x) => x.a);
  const seatActive = others.find((a) => !a.nib)!;
  const order = [seatActive, ...EBOARD_ACTIVES, ...others.filter((a) => a !== seatActive)].slice(0, actives);
  const browserStyles = [...BROWSER_ACTIVE_STYLES];
  let doors = 0;
  order.forEach((a, i) => {
    const u = (what: string) => unit(seed, "active", what, i);
    const isYou = i === 0;
    const s = u("style");
    // The first actives after the seat get one of each voting style, then at random.
    const style: Style = i >= 1 && i <= ACTIVE_STYLES.length ? ACTIVE_STYLES[i - 1] : s < 0.25 ? "early" : s < 0.4 ? "changer" : s < 0.52 ? "last_second" : s < 0.6 ? "never" : s < 0.68 ? "overspend" : s < 0.76 ? "absent" : s < 0.86 ? "peeker" : "normal";
    // Two actives work the door. They vote too.
    const door = !isYou && !a.position && doors < 2 && i > EBOARD_ACTIVES.length;
    if (door) doors++;
    let browser = false;
    if (!isYou && !door) {
      const k = browserStyles.indexOf(style);
      if (k >= 0) {
        browserStyles.splice(k, 1);
        browser = true;
      }
    }
    people.push({
      key: isYou ? SEAT_PERSONA.active : null,
      kind: "active",
      role: "active",
      sort: people.length,
      local: isYou ? SEAT_PERSONA.active : `a${pad(i)}`,
      fullName: a.name,
      preferred: null,
      pronouns: null,
      phone: "",
      year: "",
      major: "",
      sex: "female",
      browser,
      label: isYou ? "Your active seat" : `Bot: votes ${style.replace("_", " ")}${door ? ", works the door" : ""}${a.nib ? ", new initiate" : ""}${browser ? ", phone browser" : ""}`,
      active: { style: isYou ? "normal" : style, door, nib: a.nib, className: a.className },
    });
  });
  // The second door active taps through the door screen in a browser.
  const browserDoor = people.find((p) => p.active?.door);
  if (browserDoor) {
    browserDoor.browser = true;
    browserDoor.label += ", phone browser";
  }

  // Two people who ask for active access but are not in the chapter, and one rushee
  // who tries to register after it closes.
  for (let i = 1; i <= 2; i++) {
    people.push({
      key: null, kind: "pending", role: "stranger", sort: people.length, local: `stranger${i}`, fullName: uniqueName(i % 2 ? "male" : "female"),
      preferred: null, pronouns: null, phone: "", year: "", major: "", sex: "male", browser: false, label: "Bot: asks for active access, not in the chapter",
    });
  }
  people.push({
    key: null, kind: "new_user", role: "latecomer", sort: people.length, local: "latecomer", fullName: uniqueName("female"),
    preferred: null, pronouns: null, phone: f.helpers.replaceSymbols("(310) 555-####"), year: "First year", major: "Economics", sex: "female", browser: false,
    label: "Bot: tries to register after registration closes",
  });
  return people;
}
