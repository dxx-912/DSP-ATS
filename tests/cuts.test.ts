// The cutoff rule behind the cut screen. A tie is never broken by the app.
import { describe, expect, it } from "vitest";
import { fromDecisions, planCut } from "@/lib/cuts";

const rows = (...scores: number[]) => scores.map((score, i) => ({ id: "abcdefghij"[i], score }));
const choices = (p: ReturnType<typeof planCut>) => p.rows.map((r) => r.choice[0]).join("");
const none = new Map<string, boolean>();

describe("planCut", () => {
  it("takes the top of the ranking when the cutoff is clean", () => {
    const p = planCut(rows(9, 7, 7, 3, 0), 3, none);
    expect([choices(p), p.tie, p.in, p.out, p.undecided]).toEqual(["iiioo", null, 3, 2, 0]);
    expect(p.rows.map((r) => r.rank)).toEqual([1, 2, 2, 4, 5]);
  });
  it("leaves everyone in a tie at the cutoff undecided, above and below the line", () => {
    const p = planCut(rows(9, 5, 5, 5, 1), 2, none);
    expect([choices(p), p.tie, p.undecided]).toEqual(["iuuuo", 5, 3]);
    expect(p.rows.filter((r) => r.tied).map((r) => r.row.id)).toEqual(["b", "c", "d"]);
  });
  it("needs a choice for each of them", () => {
    const some = planCut(rows(9, 5, 5, 5, 1), 2, new Map([["b", true], ["c", false]]));
    expect([choices(some), some.undecided]).toEqual(["iiouo", 1]);
    expect(planCut(rows(9, 5, 5, 5, 1), 2, new Map([["b", true], ["c", false], ["d", false]])).undecided).toBe(0);
  });
  it("lets an admin choose anyone by hand", () => {
    const p = planCut(rows(9, 7, 3, 1), 2, new Map([["a", false], ["d", true]]));
    expect([choices(p), p.in]).toEqual(["oioi", 2]);
  });
  it("handles nobody, everybody and an empty list", () => {
    expect(choices(planCut(rows(2, 2), 0, none))).toBe("oo");
    expect(choices(planCut(rows(2, 2), 2, none))).toBe("ii");
    expect(planCut([], 0, none)).toMatchObject({ in: 0, out: 0, undecided: 0, tie: null });
  });
  it("opens a saved cut the way it was left", () => {
    const r = rows(9, 5, 5, 5, 1);
    const hand = new Map([["b", true], ["c", false], ["d", false], ["e", true]]);
    const p = planCut(r, 2, hand);
    const saved = p.rows.map((x) => ({ rushee_id: x.row.id, advance: x.choice === "in", by_hand: x.byHand }));
    const again = fromDecisions(r, saved);
    expect(choices(planCut(r, again.cutoff, again.byHand))).toBe(choices(p));
  });
});
