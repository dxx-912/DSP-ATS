// Runs `next dev` against the LOCAL Supabase stack instead of the hosted project in
// .env.local. Real environment variables take precedence over .env files in Next.js.
// This is the mode where the dev role switcher appears.
import { execSync, spawn } from "node:child_process";

let status: Record<string, string>;
try {
  status = JSON.parse(execSync("supabase status -o json", { stdio: ["ignore", "pipe", "ignore"] }).toString());
} catch {
  console.error("Local Supabase is not running. Start it with: supabase start");
  process.exit(1);
}

const port = process.argv[2] ?? "3100";
const child = spawn("pnpm", ["exec", "next", "dev", "--port", port], {
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY: status.SECRET_KEY,
    BOOTSTRAP_ADMIN_EMAIL: "",
    // Email goes to Mailpit and nowhere else.
    MAILPIT_URL: status.MAILPIT_URL,
    APP_URL: `http://localhost:${port}`,
    RESEND_API_KEY: "",
  },
});
child.on("exit", (code) => process.exit(code ?? 0));
