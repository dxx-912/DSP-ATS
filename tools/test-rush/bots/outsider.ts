// People who are not allowed to sign in at all: a non UCLA address, a look-alike domain, and
// a test address nobody reserved. The database must refuse each one, whatever the app does.
import { saw, type World } from "../world";

export async function outsiders(w: World) {
  const tries = [`outsider.${w.code}@example.com`, `outsider.${w.code}@ucla.edu.example.com`, `outsider.${w.code}@cs.ucla.edu`, `nobody.${w.code}@dsp.test`];
  const results = [];
  for (const email of tries) {
    const s = w.newSession("outsider");
    const allowed = await s.q("is_allowed_email", (db) => db.rpc("is_allowed_email", { p_email: email }));
    const sent = await s.q("outsider send code", (db) => db.auth.signInWithOtp({ email, options: { shouldCreateUser: true } }).then((r) => ({ data: r.data, error: r.error })));
    const { data: made } = await w.svc.from("profiles").select("user_id").eq("email", email).maybeSingle();
    results.push({ email, allowed: Boolean(allowed.data), refused: Boolean(sent.error), created: Boolean(made), message: sent.error?.message ?? null });
  }
  saw(w, "admin", "outsiders", { results });
  return results;
}
