import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Migrates the throwaway database (THROW_AWAY_DB) before the run and
    // drops what it created afterwards. See test/e2e-support/throwaway-db.ts.
    globalSetup: ['./test/e2e-support/global-setup.ts'],
    // Fixed secrets first, then the throwaway database URL.
    setupFiles: ['./test/setup-env.ts', './test/e2e-support/setup-db-env.ts'],
    // One database, so files run one after another.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
