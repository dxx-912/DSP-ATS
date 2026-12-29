import "server-only";
import { connection } from "next/server";
import { DEV_ACCOUNTS } from "@/lib/dev/accounts";
import { devToolsEnabled } from "@/lib/dev/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { DevPanel } from "./dev-panel";

export async function DevSwitcher() {
  if (!devToolsEnabled()) return null;
  await connection();

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const current = (claims?.claims?.email as string | undefined) ?? null;

  const { data: profiles } = await createAdminClient()
    .from("profiles")
    .select("email, full_name, preferred_name")
    .in("email", DEV_ACCOUNTS.map((a) => a.email));
  const names = new Map((profiles ?? []).map((p) => [p.email, p.preferred_name || p.full_name]));

  return (
    <DevPanel
      current={current}
      accounts={DEV_ACCOUNTS.map((a) => ({ ...a, name: names.get(a.email) ?? null, seeded: names.has(a.email) }))}
    />
  );
}
