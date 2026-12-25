import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\/generated\/prisma$/, replacement: path.resolve('src/generated/prisma/client.ts') },
      { find: /^@\//, replacement: path.resolve('src') + '/' },
    ],
  },
  test: { globals: true, environment: 'node', fileParallelism: false, include: ['src/**/__tests__/**/*.test.ts'], setupFiles: ['./vitest.setup.ts'] },
});
