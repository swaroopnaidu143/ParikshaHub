import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

let app: ReturnType<typeof import('../../packages/config/http.js').createHttp>;
beforeAll(async () => {
  Object.assign(process.env, {
    ROLE: 'gateway', AMQP_URL: 'amqp://localhost:5672', REDIS_URL: 'redis://localhost:6379',
    INTERNAL_TOKEN: 'unit-local-internal-token', PAYMENT_SECRET: 'unit-local-payment-token',
    OBJECT_HOST: 'localhost', OBJECT_PORT: '9000', OBJECT_USER: 'test', OBJECT_PASSWORD: 'test-password',
    APP_URL: 'http://localhost:3000', PROVIDER_URL: 'http://localhost:3001',
  });
  const { actor, createHttp, errorHandler } = await import('../../packages/config/http.js');
  app = createHttp();
  app.get('/protected', (req, res) => { res.json(actor(req, 'board')); });
  app.use(errorHandler);
});

describe('HTTP contracts', () => {
  it('returns a correlation ID and readiness-independent liveness', async () => {
    await request(app).get('/healthz').set('x-correlation-id', 'assessment-test')
      .expect('x-correlation-id', 'assessment-test').expect(200, { service: 'gateway' });
  });
  it('rejects actor headers without service authentication', async () => {
    const outcome = await request(app).get('/protected').set('x-actor-role', 'board').expect(401);
    expect(outcome.body.correlationId).toBeTruthy();
  });
  it('rejects an authenticated candidate at a board endpoint', async () => {
    await request(app).get('/protected').set('x-internal-token', 'unit-local-internal-token')
      .set('x-actor-id', '10000000-0000-4000-8000-000000000001').set('x-actor-role', 'candidate').expect(403);
  });
});
