import path from "node:path";
import { defineConfig } from "vitest/config";

// Browser checks at phone size, in Chrome, against the built app on local Supabase.
//   pnpm test:phone
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src"), "server-only": path.resolve(import.meta.dirname, "tests/server-only-stub.ts") } },
  test: {
    include: ["tests/phone/*.phone.ts"],
    globalSetup: ["tests/phone/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
