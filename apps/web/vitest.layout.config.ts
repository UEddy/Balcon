import { defineConfig } from "vitest/config";

/** The browser layout check (test/layout), run after a build: npm run test:layout. */
export default defineConfig({
  test: { include: ["test/layout/**/*.test.ts"], environment: "node", fileParallelism: false },
});
