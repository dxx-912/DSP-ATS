// One signed in person, as the app sees them: their session cookies, the app's server
// actions and routes over HTTP, and the database as that person (RLS applies). Nothing
// here holds a secret key.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { guardFetch, type Local } from "./env";
import { ActionThrew, actionValue } from "./flight";
import type { Metrics } from "./metrics";

// The runner is started from the repo root.
const require = createRequire(path.join(process.cwd(), "package.json"));
// React's own encoder, the one the browser uses to send action arguments.
const { encodeReply } = require("next/dist/compiled/react-server-dom-turbopack/client.node.js") as {
  encodeReply: (v: unknown) => Promise<string | FormData>;
};

export type Db = SupabaseClient<Database>;

// ---------------------------------------------------------------------------
// Server actions in the production build
// ---------------------------------------------------------------------------

type ManifestEntry = { filename: string; exportedName: string; workers: Record<string, unknown> };
export type ActionRef = { id: string; page: string };

export class Actions {
  private byName = new Map<string, ActionRef>();
  constructor(root: string) {
    const manifest = JSON.parse(readFileSync(path.join(root, ".next/server/server-reference-manifest.json"), "utf8")) as { node: Record<string, ManifestEntry> };
    for (const [id, e] of Object.entries(manifest.node)) {
      // A page that includes the action. Dynamic segments are filled in by the caller.
      const worker = Object.keys(e.workers).find((w) => w.startsWith("app/") && w.endsWith("/page") && !w.includes("_not-found")) ?? "app/page";
      const page = "/" + worker.replace(/^app\//, "").replace(/\/?page$/, "");
      this.byName.set(`${e.filename.replace(/^src\//, "")}#${e.exportedName}`, { id, page });
    }
  }
  get(file: string, name: string): ActionRef {
    const ref = this.byName.get(`${file}#${name}`);
    if (!ref) throw new Error(`No server action ${name} in ${file}. Rebuild the app.`);
    return ref;
  }
}

export class HttpError extends Error {
  constructor(public status: number, public body: string, label: string) {
    super(`${label}: HTTP ${status} ${body.slice(0, 200)}`);
  }
}

export type ActionResult<T> = { value: T; redirect: string | null; status: number };

// ---------------------------------------------------------------------------
// The session
// ---------------------------------------------------------------------------

export class Session {
  readonly jar = new Map<string, string>();
  readonly db: Db;
  constructor(
    private local: Local,
    private appUrl: string,
    private actions: Actions,
    private metrics: Metrics,
    readonly label: string,
  ) {
    guardFetch(local.api);
    guardFetch(appUrl);
    this.db = createServerClient<Database>(local.api, local.publishable, {
      cookies: {
        getAll: () => [...this.jar].map(([name, value]) => ({ name, value })),
        setAll: (all) => {
          for (const c of all) {
            if (c.value) this.jar.set(c.name, c.value);
            else this.jar.delete(c.name);
          }
        },
      },
    });
  }

  private cookieHeader() {
    return [...this.jar].filter(([k]) => !k.includes("code-verifier")).map(([k, v]) => `${k}=${v}`).join("; ");
  }

  private absorb(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq).trim();
      const value = decodeURIComponent(pair.slice(eq + 1).trim());
      const gone = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a) || (/^\s*expires=/i.test(a) && new Date(a.split("=")[1]).getTime() < Date.now()));
      if (gone || !value) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }

  // Calls a server action the way the browser does. `page` is the page it is posted to.
  async action<T>(label: string, ref: ActionRef, args: unknown[], opts: { page?: string; signal?: AbortSignal } = {}): Promise<ActionResult<T>> {
    const url = this.appUrl + (opts.page ?? ref.page);
    guardFetch(url);
    return this.metrics.time(`action ${label}`, async () => {
      const body = await encodeReply(args);
      const headers: Record<string, string> = {
        "next-action": ref.id,
        accept: "text/x-component",
        origin: this.appUrl,
        cookie: this.cookieHeader(),
      };
      if (typeof body === "string") headers["content-type"] = "text/plain;charset=UTF-8";
      const res = await fetch(url, { method: "POST", headers, body, redirect: "manual", signal: opts.signal ?? AbortSignal.timeout(60_000) });
      this.absorb(res);
      const raw = Buffer.from(await res.arrayBuffer());
      const redirect = res.headers.get("x-action-redirect")?.split(";")[0] ?? (res.status >= 300 && res.status < 400 ? res.headers.get("location") : null);
      if (res.status >= 400) throw new HttpError(res.status, raw.toString(), label);
      let value: unknown;
      try {
        value = redirect && !res.headers.get("content-type")?.includes("x-component") ? undefined : actionValue(raw);
      } catch (e) {
        if (e instanceof ActionThrew) throw new HttpError(500, e.message, label);
        throw e;
      }
      return { value: value as T, redirect, status: res.status };
    });
  }

  // A page as this person gets it. Redirects are reported, not followed.
  async page(label: string, p: string): Promise<{ status: number; location: string | null; html: string; text: string }> {
    const url = this.appUrl + p;
    guardFetch(url);
    return this.metrics.time(`page ${label}`, async () => {
      const res = await fetch(url, { headers: { cookie: this.cookieHeader(), accept: "text/html" }, redirect: "manual", signal: AbortSignal.timeout(60_000) });
      this.absorb(res);
      const html = await res.text();
      return { status: res.status, location: res.headers.get("location"), html, text: pageText(html) };
    });
  }

  // A JSON route, like /api/votes.
  async post<T>(label: string, p: string, json: unknown, opts: { signal?: AbortSignal } = {}): Promise<{ status: number; body: T | null }> {
    const url = this.appUrl + p;
    guardFetch(url);
    return this.metrics.time(`route ${label}`, async () => {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: this.cookieHeader(), origin: this.appUrl },
        body: JSON.stringify(json),
        redirect: "manual",
        signal: opts.signal ?? AbortSignal.timeout(30_000),
      });
      this.absorb(res);
      const text = await res.text();
      let body: T | null = null;
      try {
        body = JSON.parse(text) as T;
      } catch {
        body = null;
      }
      return { status: res.status, body };
    });
  }

  // The database as this person, timed.
  async q<T>(label: string, fn: (db: Db) => PromiseLike<{ data: T; error: { message: string } | null }>) {
    return this.metrics.time(`db ${label}`, async () => {
      const r = await fn(this.db);
      return { data: r.data, error: r.error };
    });
  }

  // For browser bots: the session cookies.
  cookies(appUrl: string) {
    return [...this.jar].filter(([k]) => !k.includes("code-verifier")).map(([name, value]) => ({ name, value, url: appUrl }));
  }
}

// Visible text of a server rendered page: no scripts, styles or tags. Streamed parts that
// arrive in hidden templates are included, which only makes the leak checks stricter.
export function pageText(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<template[^>]*>|<\/template>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
