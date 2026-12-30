import type { Answers, SaveReply } from "./config";

// An application being typed on a phone with weak signal. Saves a moment after typing
// stops, one save at a time, and keeps trying until the server answers. Only the answers
// that changed are sent, so an old tab does not overwrite the others.

export type DraftState = {
  answers: Answers;
  // refused: the server said no, and trying again will not help.
  phase: "idle" | "waiting" | "saving" | "saved" | "offline" | "refused";
  message?: string;
};

export type Send = (answers: Answers) => Promise<SaveReply>;

export class Draft {
  private state: DraftState;
  private dirty = new Set<string>();
  private inFlight = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();

  constructor(stored: Answers, private send: Send, private wait = { type: 800, retry: 4000 }) {
    this.state = { answers: stored, phase: "idle" };
  }

  getState = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  get unsaved() {
    return this.dirty.size > 0;
  }

  private update(next: Partial<DraftState>) {
    this.state = { ...this.state, ...next };
    this.listeners.forEach((fn) => fn());
  }

  set(question: string, text: string) {
    this.dirty.add(question);
    this.update({ answers: { ...this.state.answers, [question]: text }, ...(this.state.phase === "refused" ? {} : { phase: "waiting", message: undefined }) });
    this.schedule(this.wait.type);
  }

  // What the server has now. Anything typed here and not saved yet wins.
  sync(stored: Answers) {
    if (this.unsaved || this.inFlight) return;
    this.update({ answers: stored, ...(this.state.phase === "refused" ? { phase: "idle" as const, message: undefined } : {}) });
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(this.flush, ms);
  }

  // Stop saving: it was submitted.
  stop() {
    clearTimeout(this.timer);
    this.dirty.clear();
  }

  flush = async () => {
    clearTimeout(this.timer);
    if (this.inFlight || !this.unsaved || this.state.phase === "refused") return;
    const batch = Object.fromEntries([...this.dirty].map((q) => [q, this.state.answers[q]]));
    this.inFlight = true;
    this.update({ phase: "saving" });
    let reply: SaveReply | null = null;
    try {
      reply = await this.send(batch);
    } catch {
      // No connection. Nothing is lost: it is still marked as changed.
    }
    this.inFlight = false;
    if (!reply) {
      if (!this.unsaved) return;
      this.update({ phase: "offline" });
      return this.schedule(this.wait.retry);
    }
    if (reply.status === "refused") {
      if (this.unsaved) this.update({ phase: "refused", message: reply.message });
      return;
    }
    for (const [q, text] of Object.entries(batch)) if (this.state.answers[q] === text) this.dirty.delete(q);
    this.update({ phase: this.unsaved ? "waiting" : "saved" });
    if (this.unsaved) this.schedule(0);
  };
}
