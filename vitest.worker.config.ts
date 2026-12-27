import { defineConfig } from 'vitest/config';
import { cloudflareTest } from '@cloudflare/vitest-pool-workers';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const initialSql = readFileSync(
  resolve(process.cwd(), 'migrations/0001_initial.sql'),
  'utf8',
);

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        bindings: {
          DECOY_SALT_SECRET: 'test-decoy-salt-secret-do-not-use-in-prod',
          TEST_INITIAL_SQL: initialSql,
        },
      },
    }),
  ],
  test: {
    include: ['tests/worker/**/*.test.ts'],
  },
});
