// The phone's side of voting on weak signal: never counted twice, never shown as saved
// when it was not. The server here follows the same rules as cast_votes().
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Ballot, type SaveReply, type SaveRequest, type Votes } from "@/lib/votes/ballot";

class Server {
  revision = 0;
  saveId: string | null = null;
  votes: Votes = {};
  open = true;
  writes = 0;
  handle(r: SaveRequest): SaveReply {
    const now = (status: "saved" | "stale" | "closed"): SaveReply => ({ status, revision: this.revision, saveId: this.saveId, votes: this.votes });
    if (this.saveId === r.saveId) return now("saved");
    if (!this.open) return now("closed");
    if (r.revision !== this.revision) return now("stale");
    this.votes = Object.fromEntries(r.votes.map((v) => [v.rushee_id, v.count]));
    this.revision++;
    this.writes++;
    this.saveId = r.saveId;
    return now("saved");
  }
}

let server: Server;
let wire: (r: SaveRequest) => Promise<SaveReply>;
let ids = 0;
const make = (votes: Votes = {}) => new Ballot({ eventId: "e", voter: "v", budget: 3, votes, revision: server.revision, send: (r) => wire(r), newId: () => `save-${++ids}` });
const phase = (b: Ballot) => b.getState().phase;

beforeEach(() => {
  vi.useFakeTimers();
  server = new Server();
  wire = async (r) => server.handle(r);
});
afterEach(() => void vi.useRealTimers());

describe("the ballot on a phone", () => {
  it("says saved only after the server confirms", async () => {
    let answer!: () => void;
    wire = (r) => new Promise((ok) => (answer = () => ok(server.handle(r))));
    const b = make();
    b.set("a", 1);
    expect(phase(b)).toBe("saving");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(phase(b)).toBe("saving");
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(phase(b)).toBe("saved");
  });

  it("quick taps become one save, and the budget holds on the phone too", async () => {
    const b = make();
    b.set("a", 1); b.set("a", 2); b.set("b", 1);
    b.set("c", 1); // over budget, ignored
    await vi.advanceTimersByTimeAsync(1_000);
    expect(server.votes).toEqual({ a: 2, b: 1 });
    expect(server.writes).toBe(1);
  });

  it("with no connection it says so, keeps trying, and saves once it is back", async () => {
    wire = async () => { throw new Error("offline"); };
    const b = make();
    b.set("a", 1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(phase(b)).toBe("offline");
    expect(b.unsaved).toBe(true);
    wire = async (r) => server.handle(r);
    b.retry();
    await vi.advanceTimersByTimeAsync(10);
    expect(phase(b)).toBe("saved");
    expect(server.votes).toEqual({ a: 1 });
  });

  it("a lost reply is sent again with the same id and counts once", async () => {
    let first = true;
    wire = async (r) => {
      const reply = server.handle(r);
      if (first) { first = false; throw new Error("reply lost"); }
      return reply;
    };
    const b = make();
    b.set("a", 3);
    await vi.advanceTimersByTimeAsync(500);
    expect(phase(b), "it landed, but the phone cannot know").toBe("offline");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(phase(b)).toBe("saved");
    expect([server.writes, server.votes]).toEqual([1, { a: 3 }]);
  });

  it("changing votes after a lost reply ends with the newest ones", async () => {
    let first = true;
    wire = async (r) => {
      const reply = server.handle(r);
      if (first) { first = false; throw new Error("reply lost"); }
      return reply;
    };
    const b = make();
    b.set("a", 1);
    await vi.advanceTimersByTimeAsync(500);
    b.set("a", 0); b.set("b", 2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(b.getState()).toEqual({ votes: { b: 2 }, phase: "saved", notice: null });
    expect(server.votes).toEqual({ b: 2 });
  });

  it("going back to the old votes after a lost reply is not called saved until checked", async () => {
    wire = async (r) => { server.handle(r); throw new Error("reply lost"); };
    const b = make();
    b.set("a", 1);
    await vi.advanceTimersByTimeAsync(500);
    b.set("a", 0); // same as the last confirmed ballot, but the server now has a: 1
    await vi.advanceTimersByTimeAsync(500);
    expect(phase(b)).not.toBe("saved");
    wire = async (r) => server.handle(r);
    await vi.advanceTimersByTimeAsync(20_000);
    expect([phase(b), server.votes]).toEqual(["saved", {}]);
  });

  it("an old request that arrives late cannot undo a newer save", async () => {
    let late: SaveRequest | null = null;
    wire = async (r) => {
      if (!late) { late = r; throw new Error("timed out"); }
      return server.handle(r);
    };
    const b = make();
    b.set("a", 3);
    await vi.advanceTimersByTimeAsync(500);
    b.set("a", 0); b.set("b", 3);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(phase(b)).toBe("saved");
    expect(server.handle(late!).status).toBe("stale");
    expect(server.votes).toEqual({ b: 3 });
  });

  it("if voting closed first, it shows the votes that counted", async () => {
    const b = make();
    b.set("a", 1);
    await vi.advanceTimersByTimeAsync(500);
    server.open = false;
    b.set("b", 1);
    await vi.advanceTimersByTimeAsync(500);
    expect(b.getState().votes).toEqual({ a: 1 });
    expect(phase(b)).toBe("closed");
    expect(b.getState().notice).toMatch(/closed before/);
    b.set("c", 1);
    expect(b.getState().votes).toEqual({ a: 1 });
  });

  it("if the save landed and then voting closed, it is not reported as lost", async () => {
    let first = true;
    wire = async (r) => {
      const reply = server.handle(r);
      if (first) { first = false; server.open = false; throw new Error("reply lost"); }
      return reply;
    };
    const b = make();
    b.set("a", 2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(b.getState()).toEqual({ votes: { a: 2 }, phase: "saved", notice: null });
  });

  it("a change made elsewhere is shown, not overwritten", async () => {
    const b = make();
    b.set("a", 2);
    await vi.advanceTimersByTimeAsync(500);
    Object.assign(server, { votes: {}, revision: 2, saveId: null }); // an admin undid a check-in
    b.set("b", 1);
    await vi.advanceTimersByTimeAsync(500);
    expect(b.getState().votes).toEqual({});
    expect(b.getState().notice).toMatch(/changed since/);
  });

  it("a refusal is shown as not saved, and fixing it saves", async () => {
    wire = async (r) => (r.votes.some((v) => v.rushee_id === "gone") ? { status: "refused", message: "No" } : server.handle(r));
    const b = make();
    b.set("gone", 1);
    await vi.advanceTimersByTimeAsync(500);
    expect([phase(b), b.unsaved, b.getState().notice]).toEqual(["refused", true, "No"]);
    b.set("gone", 0); b.set("a", 1);
    await vi.advanceTimersByTimeAsync(500);
    expect([phase(b), server.votes]).toEqual(["saved", { a: 1 }]);
  });
});
