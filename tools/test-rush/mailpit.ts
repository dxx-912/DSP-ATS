// Mailpit on this computer: sign in codes for bots, and the "Application update" emails.
import { guardFetch } from "./env";

export type Mail = { ID: string; Created: string; Subject: string; To: { Address: string }[] };
export type MailBody = Mail & { Text: string; HTML: string };

export class Mailpit {
  constructor(private base: string) {
    guardFetch(base);
  }

  private async json<T>(p: string, init?: RequestInit): Promise<T> {
    const res = await fetch(this.base + p, { ...init, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`Mailpit ${p}: ${res.status}`);
    return (await res.json()) as T;
  }

  async search(query: string, limit = 50, start = 0): Promise<{ total: number; messages: Mail[] }> {
    return this.json(`/api/v1/search?query=${encodeURIComponent(query)}&limit=${limit}&start=${start}`);
  }

  async message(id: string): Promise<MailBody> {
    return this.json(`/api/v1/message/${id}`);
  }

  async remove(ids: string[]) {
    if (ids.length) await fetch(`${this.base}/api/v1/messages`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ IDs: ids }) });
  }

  // The newest sign in code sent to this address after `since`. Removed once read, so the
  // inbox does not fill up with codes.
  async code(email: string, since: number, timeoutMs = 20_000): Promise<string> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const { messages } = await this.search(`to:"${email}" subject:"sign in code"`, 5);
      const fresh = messages.find((m) => new Date(m.Created).getTime() >= since - 2_000);
      if (fresh) {
        const body = await this.message(fresh.ID);
        const code = body.Text.match(/\b(\d{6})\b/)?.[1];
        await this.remove(messages.map((m) => m.ID));
        if (code) return code;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`No sign in code arrived for ${email}`);
  }

  // Every "Application update" to an address ending in `suffix`, with bodies.
  async updatesTo(suffix: string): Promise<MailBody[]> {
    const out: Mail[] = [];
    for (let start = 0; ; start += 500) {
      const page = await this.search(`subject:"Application update" to:"${suffix}"`, 500, start);
      out.push(...page.messages);
      if (page.messages.length < 500) break;
    }
    const bodies: MailBody[] = [];
    // A single message has no Created field, only the list does. Keep the list's.
    for (let i = 0; i < out.length; i += 20) bodies.push(...(await Promise.all(out.slice(i, i + 20).map(async (m) => ({ ...(await this.message(m.ID)), Created: m.Created })))));
    return bodies.filter((m) => m.To.some((t) => t.Address.toLowerCase().endsWith(suffix)));
  }
}
