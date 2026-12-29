// Real sign in: the bot asks for a code, reads it from Mailpit and enters it, like a person.
import type { Mailpit } from "./mailpit";
import type { Session } from "./client";

export async function signIn(session: Session, mail: Mailpit, email: string, { create = false } = {}) {
  const since = Date.now();
  const sent = await session.q("sign in, send code", (db) =>
    db.auth.signInWithOtp({ email, options: { shouldCreateUser: create } }).then((r) => ({ data: r.data, error: r.error })),
  );
  if (sent.error) throw new Error(`send code to ${email}: ${sent.error.message}`);
  const code = await mail.code(email, since);
  const verified = await session.q("sign in, enter code", (db) =>
    db.auth.verifyOtp({ email, token: code, type: "email" }).then((r) => ({ data: r.data, error: r.error })),
  );
  if (verified.error || !verified.data.user) throw new Error(`sign in ${email}: ${verified.error?.message ?? "no user"}`);
  return verified.data.user.id;
}
