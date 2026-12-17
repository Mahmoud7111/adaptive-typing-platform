/**
 * Vercel serverless entry point for the TypeFlow API.
 * Loads validated environment configuration, creates the shared Prisma client
 * and Express app, and default-exports the app without calling listen() or
 * starting the local scheduled-job runner (see server/src/server.js).
 */
import dns from 'node:dns';
import { loadEnvironment } from './src/config/env.js';
import { createDatabase } from './src/db/prisma.js';
import { createApp } from './src/app.js';

// Prefer IPv4 so outbound LLM and SMTP calls do not stall on broken IPv6 routes.
dns.setDefaultResultOrder('ipv4first');

const env = loadEnvironment();
const database = createDatabase(env.DATABASE_URL);
const app = createApp({ database, clientUrl: env.CLIENT_URL, config: env });

// Vercel terminates TLS at its edge and forwards through a single proxy hop.
// Trust exactly that hop so req.ip resolves to the client without trusting
// client-supplied X-Forwarded-For chains.
app.set('trust proxy', 1);

export default app;
