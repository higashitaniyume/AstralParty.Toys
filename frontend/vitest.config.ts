import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [
    react({
      babel: {
        plugins: ['babel-plugin-react-compiler'],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  css: {
    modules: {
      localsConvention: 'camelCase',
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    testTimeout: 45000,
    maxConcurrency: 3,
    poolOptions: {
      threads: {
        maxThreads: 3,
      },
      forks: {
        maxForks: 3,
      },
    },
    setupFiles: ['./src/test/setup.ts'],
  },
});
