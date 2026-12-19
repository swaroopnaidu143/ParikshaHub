import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import express, { type ErrorRequestHandler, type Request } from 'express';
import { z } from 'zod';
import { config, log, roles, type Actor, type UserRole } from './runtime.js';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function sameSecret(actual: string, expected: string) {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(actual), digest(expected));
}

export function correlation(req: Request) {
  return String(req.res?.getHeader('x-correlation-id') ?? randomUUID());
}

export function actor(req: Request, ...allowed: UserRole[]): Actor {
  if (!sameSecret(req.get('x-internal-token') ?? '', config.INTERNAL_TOKEN)) {
    throw new HttpError(401, 'Authentication required');
  }
  const identity = z.object({ id: z.uuid(), role: z.enum(roles) }).safeParse({
    id: req.get('x-actor-id'), role: req.get('x-actor-role'),
  });
  if (!identity.success) throw new HttpError(401, 'Authentication required');
  if (allowed.length && !allowed.includes(identity.data.role)) throw new HttpError(403, 'Access denied');
  return identity.data;
}

export function internal(req: Request) {
  if (!sameSecret(req.get('x-internal-token') ?? '', config.INTERNAL_TOKEN)) throw new HttpError(401, 'Authentication required');
}

export async function provider(path: string, data?: unknown, requestId?: string, missingIsNull = false): Promise<unknown> {
  const res = await fetch(new URL(path, config.PROVIDER_URL), {
    method: data === undefined ? 'GET' : 'POST',
    body: data === undefined ? undefined : JSON.stringify(data),
    headers: { 'content-type': 'application/json', 'x-internal-token': config.INTERNAL_TOKEN, ...(requestId ? { 'x-correlation-id': requestId } : {}) },
    signal: AbortSignal.timeout(4_000),
  }).catch(() => { throw new HttpError(503, 'Provider unavailable'); });
  if (res.status === 404 && missingIsNull) return null;
  if (!res.ok) throw new HttpError(503, 'Provider unavailable');
  return res.json();
}

export function createHttp() {
  const app = express();
  app.disable('x-powered-by');
  app.enable('case sensitive routing');
  app.use((req, res, next) => {
    const supplied = req.get('x-correlation-id') ?? '';
    const requestId = /^[A-Za-z0-9._-]{1,100}$/.test(supplied) ? supplied : randomUUID();
    const started = performance.now();
    res.set({ 'x-correlation-id': requestId, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
    res.on('finish', () => log('http', {
      requestId, method: req.method, path: req.route?.path ?? req.path.split('/').slice(0, 3).join('/'),
      status: res.statusCode, elapsedMs: Math.round(performance.now() - started),
    }));
    next();
  });
  app.use(express.json({ limit: '12mb' }));
  app.get('/healthz', (_req, res) => { res.json({ service: config.ROLE }); });
  return app;
}

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, correlationId: correlation(req) });
  } else if (error instanceof z.ZodError) {
    res.status(400).json({ error: 'Invalid request', issues: error.issues.map(issue => ({ path: issue.path, message: issue.message })), correlationId: correlation(req) });
  } else if (error instanceof SyntaxError || (error && typeof error === 'object' && 'status' in error && error.status === 413)) {
    res.status(error instanceof SyntaxError ? 400 : 413).json({ error: 'Invalid request body', correlationId: correlation(req) });
  } else {
    log('request_failed', { requestId: correlation(req), error: error instanceof Error ? error.name : 'UnknownError' });
    res.status(500).json({ error: 'Internal error', correlationId: correlation(req) });
  }
};
