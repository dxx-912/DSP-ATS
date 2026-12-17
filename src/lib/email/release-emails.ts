import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailIsLocal, sendUpdate, type Outcome } from "./transport";

// Sends what a release queued. Safe to call again, or twice at once: the database hands
// each email to one caller only, and anything not finished stays visible to admins.
// Callers must have checked that the signed in user is an admin.

const GAP_MS = 150; // Resend allows 10 a second for the whole team, sign in codes included

export async function sendReleaseEmails(cutId: string) {
  const db = createAdminClient();
  const done = { sent: 0, failed: 0, skipped: 0 };
  for (;;) {
    const { data: batch, error } = await db.rpc("claim_release_emails", { p_cut_id: cutId, p_limit: 5 });
    if (error) throw new Error(`claim emails: ${error.message}`);
    if (batch.length === 0) return done;
    let stop: string | null = null;
    for (const mail of batch) {
      // Test personas get nothing outside this computer.
      const skip = mail.is_test && !emailIsLocal();
      const result: Outcome | { outcome: "skipped" } = skip
        ? { outcome: "skipped" }
        : stop
          ? { outcome: "rejected", error: stop }
          : await sendUpdate(mail.to_email, mail.send_key);
      const { error: saveError } = await db.rpc("finish_release_email", {
        p_id: mail.id,
        p_outcome: result.outcome,
        p_provider_id: ("providerId" in result && result.providerId) || undefined,
        p_error: "error" in result ? result.error : undefined,
      });
      if (saveError) console.error("finish email", mail.id, saveError.message);
      if (result.outcome === "sent") done.sent++;
      else if (result.outcome === "skipped") done.skipped++;
      else done.failed++;
      if ("stop" in result && result.stop) stop = result.error;
      if (result.outcome === "sent" && !emailIsLocal()) await new Promise((r) => setTimeout(r, GAP_MS));
    }
    // The rest would fail too. They stay queued for an admin to send later.
    if (stop) return done;
  }
}
