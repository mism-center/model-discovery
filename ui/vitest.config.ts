import tsconfigPaths from 'vite-tsconfig-paths';
import svgr from 'vite-plugin-svgr';
import { defineConfig } from 'vitest/config';

// Deliberately not merged with vite.config.ts: the React Router plugin fails
// every component test with "can't detect preamble".
export default defineConfig({
  plugins: [tsconfigPaths(), svgr()],
  test: {
    clearMocks: true,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    setupFiles: ['./app/test/setup/env.ts', './app/test/setup/network.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'logic',
          environment: 'node',
          include: ['app/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'components',
          environment: 'jsdom',
          include: ['app/**/*.test.tsx'],
          setupFiles: ['./app/test/setup/dom.ts'],
          environmentOptions: { jsdom: { url: 'http://localhost:3000' } },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['app/**/*.{ts,tsx}'],
      exclude: [
        'app/api/generated/**',
        'app/test/**',
        'app/components/sections/upload/**',
        'app/routes/upload.tsx',
        'app/routes/annotation-review.tsx',
      ],
      reporter: ['text', 'html'],
    },
  },
});
