// One active's votes for one round, on their phone. Kept apart from the screen so it
// carries on saving when they leave the page, and so weak signal can be tested.
//
// The rule: it says "saved" only when the server has confirmed exactly what is shown.
//   * Every save sends the whole ballot, so repeating one can never count twice.
//   * A save names the revision it was made from. The server refuses it if the ballot
//     has moved on, so an old request that arrives late cannot undo a newer one.
//   * After a lost reply the save may or may not have landed. It is sent again with the
//     same id until the server answers.

export type Votes = Record<string, number>;

export type SaveRequest = { eventId: string; voter: string; votes: { rushee_id: string; count: number }[]; revision: number; saveId: string };
export type SaveReply =
  | { status: "saved" | "stale" | "closed"; revision: number; saveId: string | null; votes: Votes }
  | { status: "refused"; message: string };

// saved: stored and confirmed. saving: on its way. offline: no answer, trying again.
// refused: the server said no. closed: the round is over and votes are final.
export type Phase = "saved" | "saving" | "offline" | "refused" | "closed";
export type BallotState = { votes: Votes; phase: Phase; notice: string | null };

// Throws when there is no answer. A refusal is an answer.
export type Send = (request: SaveRequest) => Promise<SaveReply>;

export const total = (votes: Votes) => Object.values(votes).reduce((a, n) => a + n, 0);

function same(a: Votes, b: Votes) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

const RETRY_MS = [2_000, 4_000, 8_000, 15_000];
const SETTLE_MS = 400; // several quick taps become one save

export class Ballot {
  private state: BallotState;
  private confirmed: { revision: number; votes: Votes };
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private failures = 0;
  // The last save with no answer. It may have landed.
  private unanswered: { saveId: string; revision: number; votes: Votes } | null = null;
  private mySaves = new Set<string>();

  constructor(
    private opts: { eventId: string; voter: string; budget: number; votes: Votes; revision: number; send: Send; newId?: () => string },
  ) {
    this.confirmed = { revision: opts.revision, votes: opts.votes };
    this.state = { votes: opts.votes, phase: "saved", notice: null };
  }

  getState = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  // True while what is on screen may not be what is stored.
  get unsaved() {
    return this.state.phase !== "saved" && this.state.phase !== "closed";
  }

  set(rusheeId: string, count: number) {
    if (this.state.phase === "closed") return;
    const votes = { ...this.state.votes };
    if (count > 0) votes[rusheeId] = count;
    else delete votes[rusheeId];
    if (total(votes) > this.opts.budget) return;
    this.update({ votes, phase: "saving", notice: null });
    this.schedule(SETTLE_MS);
  }

  // Try now: the Try again button, or the phone is back online.
  retry = () => {
    if (!this.unsaved) return;
    this.failures = 0;
    this.schedule(0);
  };

  // The page was loaded again and brought what is stored now.
  sync(stored: { revision: number; votes: Votes }) {
    if (this.unsaved || this.inFlight || stored.revision <= this.confirmed.revision) return;
    this.confirmed = stored;
    this.update({ ...this.state, votes: stored.votes });
  }

  private update(state: BallotState) {
    this.state = state;
    for (const fn of this.listeners) fn();
  }

  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.save();
    }, ms);
  }

  private async save() {
    if (this.inFlight) return; // it looks again when the current one finishes
    const votes = this.state.votes;
    if (!this.unanswered && same(votes, this.confirmed.votes)) {
      this.update({ ...this.state, phase: "saved" });
      return;
    }
    const attempt =
      this.unanswered && same(this.unanswered.votes, votes)
        ? this.unanswered
        : { saveId: (this.opts.newId ?? (() => crypto.randomUUID()))(), revision: this.confirmed.revision, votes };
    this.mySaves.add(attempt.saveId);
    this.inFlight = true;
    this.update({ ...this.state, phase: this.failures ? "offline" : "saving" });

    let reply: SaveReply;
    try {
      reply = await this.opts.send({
        eventId: this.opts.eventId,
        voter: this.opts.voter,
        votes: Object.entries(votes).map(([rushee_id, count]) => ({ rushee_id, count })),
        revision: attempt.revision,
        saveId: attempt.saveId,
      });
    } catch {
      this.inFlight = false;
      this.unanswered = attempt;
      this.update({ ...this.state, phase: "offline" });
      this.schedule(RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]);
      return;
    }
    this.inFlight = false;
    this.failures = 0;

    if (reply.status === "refused") {
      // Nothing from this save was stored. An earlier unanswered one still might have been.
      if (same(this.state.votes, votes)) this.update({ ...this.state, phase: "refused", notice: reply.message });
      else this.schedule(0);
      return;
    }

    this.unanswered = null;
    this.confirmed = { revision: reply.revision, votes: reply.votes };
    if (reply.status === "closed") {
      const lost = !same(this.state.votes, reply.votes);
      this.update({
        votes: reply.votes,
        phase: "closed",
        notice: lost ? "Voting closed before your last change was saved. These are the votes that counted." : null,
      });
    } else if (reply.status === "stale" && !(reply.saveId && this.mySaves.has(reply.saveId))) {
      // Changed somewhere else: another phone, or an admin undid a check-in.
      this.update({ votes: reply.votes, phase: "saved", notice: "Your votes changed since you last saved. Check them below." });
    } else if (same(this.state.votes, reply.votes)) {
      this.update({ ...this.state, phase: "saved" });
    } else {
      // An earlier save of mine had landed after all, or they tapped again meanwhile.
      this.schedule(0);
    }
  }
}
