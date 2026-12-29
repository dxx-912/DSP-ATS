import "server-only";
import { SUPABASE_URL } from "@/lib/env";

// The dev role switcher only exists in `next dev` against the local Supabase stack.
// Production builds have NODE_ENV=production, and the hosted project is never local.
export function devToolsEnabled() {
  if (process.env.NODE_ENV !== "development") return false;
  const host = new URL(SUPABASE_URL).hostname;
  return host === "127.0.0.1" || host === "localhost";
}
