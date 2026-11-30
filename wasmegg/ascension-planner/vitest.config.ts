import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
      '@planner': new URL('./src', import.meta.url).pathname,
    },
  },
  // vite.config.ts stamps the real commit; tests only need the global to exist.
  define: {
    __SIM_VERSION__: JSON.stringify('test'),
  },
  test: {
    environment: 'node',
    // Route searches take a few seconds each, and many run side by side: 5 s (the default) trips under load.
    testTimeout: 30_000,
    // Shared planner code lives in lib/planners, and the cloud library client in lib/cloud; their specs run
    // under both planners.
    include: ['src/**/*.{test,spec}.ts', '../../lib/planners/**/*.{test,spec}.ts', '../../lib/cloud/**/*.{test,spec}.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/**/*.test.ts'],
    },
  },
});
