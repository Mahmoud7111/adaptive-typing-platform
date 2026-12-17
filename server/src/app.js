import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { healthResponseSchema } from '@typeflow/shared';
import { createRoutes } from './routes.js';
import { createMailer } from './integrations/mailer/index.js';
import { HttpError } from './middleware/validate.js';

export function createApp({ database, clientUrl, config = {}, sendMail, googleOAuth, now, random }) {
  const app = express();
  const allowedOrigins = new Set([clientUrl]);
  if (config.NODE_ENV === 'development') {
    const clientOrigin = new URL(clientUrl);
    if (clientOrigin.hostname === 'localhost' || clientOrigin.hostname === '127.0.0.1') {
      clientOrigin.hostname = clientOrigin.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
      allowedOrigins.add(clientOrigin.origin);
    }
  }
  app.disable('x-powered-by');
  app.use(cors({ origin: [...allowedOrigins], credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use((request, _response, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.get('Origin') && !allowedOrigins.has(request.get('Origin'))) {
      return next(new HttpError(403, 'ORIGIN_FORBIDDEN', 'Request origin is not allowed'));
    }
    next();
  });
  app.get('/health/live', (_request, response) => {
    response.json(healthResponseSchema.parse({ status: 'ok' }));
  });
  app.get('/health/ready', async (_request, response) => {
    try {
      await database.$queryRaw`SELECT 1`;
      response.json(healthResponseSchema.parse({ status: 'ready' }));
    } catch {
      response.status(503).json(healthResponseSchema.parse({ status: 'unavailable' }));
    }
  });
  app.use('/api/v1', (_request, response, next) => { response.set('Cache-Control', 'no-store'); next(); }, createRoutes({ database, config: { ...config, CLIENT_URL: clientUrl },
    sendMail: sendMail ?? createMailer(config), googleOAuth, now, random }));
  app.use((_request, response) => response.status(404).json({ error: { code: 'NOT_FOUND' } }));
  app.use((error, _request, response, _next) => {
    if (error instanceof HttpError) return response.status(error.status).json({ error: { code: error.code, message: error.message } });
    const status = error.type === 'entity.too.large' ? 413 : error.type === 'entity.parse.failed' ? 400 : 500;
    response.status(status).json({ error: { code: status === 500 ? 'INTERNAL_ERROR' : 'INVALID_REQUEST' } });
  });
  return app;
}

let vercelAppPromise = null;

/**
 * Lazy Vercel serverless handler fallback.
 * Vercel's zero-config Express detector prioritizes `src/app.js` over `index.js`;
 * exporting a lazy handler here delegates to `server/index.js` on request
 * without triggering environment/database initialization during test imports.
 */
export default async function handler(request, response) {
  if (!vercelAppPromise) {
    vercelAppPromise = import('../index.js')
      .then((module) => module.default)
      .catch((error) => {
        vercelAppPromise = null;
        throw error;
      });
  }
  const app = await vercelAppPromise;
  return app(request, response);
}
