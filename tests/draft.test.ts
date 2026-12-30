// Saving an application draft on weak signal: nothing typed is lost or shown as saved early.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Draft, type Send } from "@/lib/applications/draft";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const setup = () => {
  const calls: { answers: Record<string, string>; ok: () => void; fail: () => void; refuse: () => void }[] = [];
  const send: Send = (answers) =>
    new Promise((resolve, reject) =>
      calls.push({ answers, ok: () => resolve({ status: "saved" }), fail: () => reject(new Error("offline")), refuse: () => resolve({ status: "refused", message: "The deadline has passed." }) }),
    );
  return { calls, draft: new Draft({ a: "old", b: "kept" }, send) };
};
const settle = () => vi.advanceTimersByTimeAsync(0);

describe("application drafts", () => {
  it("waits for a pause in typing, then sends only what changed", async () => {
    const { calls, draft } = setup();
    draft.set("a", "n");
    draft.set("a", "new");
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(800);
    expect(calls.map((c) => c.answers)).toEqual([{ a: "new" }]);
    calls[0].ok();
    await settle();
    expect([draft.getState().phase, draft.unsaved]).toEqual(["saved", false]);
  });

  it("typing during a save is sent after it, never at the same time", async () => {
    const { calls, draft } = setup();
    draft.set("a", "one");
    await vi.advanceTimersByTimeAsync(800);
    draft.set("a", "two");
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
    calls[0].ok();
    await settle();
    await settle();
    expect(calls[1].answers).toEqual({ a: "two" });
    expect(draft.unsaved).toBe(true);
    calls[1].ok();
    await settle();
    expect(draft.unsaved).toBe(false);
  });

  it("a failed save says so and tries again, and a page load does not replace the text", async () => {
    const { calls, draft } = setup();
    draft.set("a", "mine");
    await vi.advanceTimersByTimeAsync(800);
    calls[0].fail();
    await settle();
    expect(draft.getState().phase).toBe("offline");
    draft.sync({ a: "server", b: "server" });
    expect(draft.getState().answers).toEqual({ a: "mine", b: "kept" });
    await vi.advanceTimersByTimeAsync(4000);
    calls[1].ok();
    await settle();
    expect(draft.getState().phase).toBe("saved");
    draft.sync({ a: "mine", b: "server" });
    expect(draft.getState().answers.b).toBe("server");
  });

  it("a refusal stops the saving and shows why", async () => {
    const { calls, draft } = setup();
    draft.set("a", "late");
    await vi.advanceTimersByTimeAsync(800);
    calls[0].refuse();
    await settle();
    expect(draft.getState()).toMatchObject({ phase: "refused", message: "The deadline has passed." });
    draft.set("a", "later");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(1);
  });
});
