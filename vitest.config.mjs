import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => {
  // Load .env.test (falling back to .env.local) so integration tests get a
  // real database URI without depending on the developer's shell.
  const fileEnv = loadEnv(mode === "test" ? "test" : mode, process.cwd(), "");

  return {
    resolve: {
      tsconfigPaths: true,
      alias: {
        // `server-only` is a Next.js bundler guard that throws when imported
        // outside a Server Component. Tests import server modules directly,
        // so alias it to an empty module while keeping the guard in app code.
        "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
      },
    },
    test: {
      environment: "node",
      include: ["tests/**/*.test.ts"],
      globals: false,
      env: fileEnv,
      // Integration tests share one database and assert on global sums
      // (stock totals, party balances), so files run serially.
      fileParallelism: false,
      hookTimeout: 30_000,
      testTimeout: 20_000,
    },
  };
});