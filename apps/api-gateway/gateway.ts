import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { resolve } from 'node:path';
import express, { type Express } from 'express';
import type { createClient } from 'redis';
import { z } from 'zod';
import QRCode from 'qrcode';
import { config, roles, serviceNames } from '../../packages/config/runtime.js';
import { correlation, HttpError } from '../../packages/config/http.js';

const identity = z.object({ id: z.uuid(), role: z.enum(roles) });
const apiService = z.enum(serviceNames);
const publicPaths = new Set(['application/login', 'application/register', 'application/payment/callback']);
const verifyPath = /^(allocation\/cards|results\/selections)\/verify\/[a-f0-9-]{36}$/;

export function registerGateway(app: Express, redis: ReturnType<typeof createClient>) {
  app.get('/credential-code/:kind/:id', async (req, res) => {
    const kind = z.enum(['card', 'selection']).parse(req.params.kind);
    const id = z.uuid().parse(req.params.id);
    const url = new URL('/verify/' + kind + '/' + id, config.PUBLIC_URL);
    const image = await QRCode.toBuffer(url.href, { width: 180, errorCorrectionLevel: 'M' });
    res.type('png').send(image);
  });
  app.use('/api', async (req, res) => {
    const path = req.path.replace(/^\//, '');
    const service = apiService.safeParse(path.split('/')[0]);
    if (!service.success) throw new HttpError(404, 'Route not found');
    const route = path.slice(service.data.length);
    if (!route.startsWith('/') || (!/^[A-Za-z0-9_:/-]+$/.test(route) || route.includes('//')) || route.toLowerCase().startsWith('/session') || route.toLowerCase().startsWith('/internal')) {
      throw new HttpError(404, 'Route not found');
    }
    const requestId = correlation(req);
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const authorization = req.get('authorization') ?? '';
    const headers: Record<string, string> = { 'x-correlation-id': requestId, 'x-internal-token': config.INTERNAL_TOKEN };
    if (authorization) headers.authorization = authorization;
    const signature = req.get('x-payment-signature');
    if (signature) headers['x-payment-signature'] = signature;
    if (config.ASSESSMENT_MODE && req.get('x-event-version')) headers['x-event-version'] = req.get('x-event-version')!;
    if (!['GET', 'HEAD'].includes(req.method) && req.is('application/json')) headers['content-type'] = 'application/json';

    try {
      if (path === 'application/login' || path === 'application/register') {
        const key = 'auth-rate:' + (req.ip ?? 'local') + ':' + Math.floor(Date.now() / 60_000);
        const attempts = await redis.multi().incr(key).expire(key, 65).exec();
        if (Number(attempts[0]) > (config.ASSESSMENT_MODE ? 1200 : 45)) throw new HttpError(429, 'Too many authentication requests');
      }
      if (!publicPaths.has(path) && !verifyPath.test(path)) {
        const auth = await fetch(new URL('/session', config.APP_URL), { headers, signal: AbortSignal.timeout(4_000) });
        if (!auth.ok) throw new HttpError(401, 'Authentication required');
        const user = identity.parse(await auth.json());
        headers['x-actor-id'] = user.id;
        headers['x-actor-role'] = user.role;
      }
      const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      const target = new URL('http://' + service.data + ':3000');
      target.pathname = route;
      target.search = query;
      const upstream = await fetch(target, {
        method, headers,
        body: headers['content-type'] ? JSON.stringify(req.body ?? {}) : undefined,
        signal: AbortSignal.timeout(60_000), redirect: 'manual',
      });
      for (const header of ['content-type', 'content-disposition']) {
        const value = upstream.headers.get(header);
        if (value) res.setHeader(header, value);
      }
      res.status(upstream.status);
      if (upstream.body && req.method !== 'HEAD') await pipeline(Readable.from(upstream.body as unknown as AsyncIterable<Uint8Array>), res);
      else res.end();
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (!res.headersSent) throw new HttpError(503, 'Service unavailable');
    }
  });
  const web = resolve('apps/web/dist');
  app.use(express.static(web));
  app.get(/.*/, (_req, res) => res.sendFile(resolve(web, 'index.html')));
}
