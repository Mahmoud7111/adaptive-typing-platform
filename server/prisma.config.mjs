import { defineConfig } from 'prisma/config';
import { loadEnvironmentFiles } from './src/config/env-files.js';

// Loads `.env.<NODE_ENV>` (if present) then `.env`; real shell env wins.
loadEnvironmentFiles();

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    // Prisma CLI uses the direct Neon string when provided; app runtime still
    // uses pooled DATABASE_URL through `src/db/prisma.js`.
    url: process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL,
  },
});
