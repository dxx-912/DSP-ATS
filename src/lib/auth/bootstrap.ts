import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// First admin: if BOOTSTRAP_ADMIN_EMAIL signs in while no admin exists, promote them.
// The database function refuses once any approved admin exists, so this cannot
// be used to add admins later.
export async function tryBootstrapAdmin(email: string): Promise<boolean> {
  const target = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (!target || target !== email.toLowerCase()) return false;
  const { error } = await createAdminClient().rpc("bootstrap_admin", { p_email: target });
  return !error;
}
