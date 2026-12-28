import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Fixed secrets and a placeholder Cloudinary URL; step 8 adds the throwaway database.
    setupFiles: ['./test/setup-env.ts'],
  },
});
