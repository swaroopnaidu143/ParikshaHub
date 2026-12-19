import { scoreNext } from '../../services/examination/scoring-jobs.js';
import { buildNextCard } from '../../services/allocation/card-jobs.js';
import { execFileSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { createClient } from 'redis';
import { z } from 'zod';
import { actor, createHttp, errorHandler, HttpError } from '../../packages/config/http.js';
import { config, log } from '../../packages/config/runtime.js';
import { prepareObjects } from '../../packages/data/objects.js';
import { db, save } from '../../packages/data/store.js';
import { auditEvents, openBroker } from '../../packages/event-bus/broker.js';
import { reconcileNextCharge, registerApplication } from '../../services/application/routes.js';
import { registerAuth, seedAccounts } from '../../services/application/auth.js';
import { handleAllocation, registerAllocation, seedSlots } from '../../services/allocation/routes.js';
import { handleExamination, reconcileNextRefund, registerExamination } from '../../services/examination/routes.js';
import { handleResults, publishDue, registerResults } from '../../services/results/routes.js';
import { deliverNext, handleNotifications, registerNotifications } from '../../services/notifications/routes.js';
import { registerSimulator } from '../../services/simulator/routes.js';
import { registerGateway } from './gateway.js';

const app = createHttp();
const redis = createClient({ url: config.REDIS_URL, socket: { connectTimeout: 4_000 } });
redis.on('error', error => log('redis_error', { error: error.name }));
let broker: Awaited<ReturnType<typeof openBroker>> | undefined;
let stopping = false;
let background: Promise<void> | undefined;

async function loop(work: () => Promise<boolean>, idleMs: number) {
  while (!stopping) {
    try {
      if (!await work()) await pause(idleMs);
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 409) {
        log('worker_error', { error: error instanceof Error ? error.message : String(error) });
      }
      await pause(1_000);
    }
  }
}

app.get('/readyz', async (_req, res) => {
  try {
    if (stopping) throw new Error('Draining');
    if (config.ROLE === 'gateway') {
      if (await redis.ping() !== 'PONG') throw new Error('Redis unavailable');
    } else {
      await db.$queryRaw`SELECT 1`;
      if (broker && !broker.ready()) throw new Error('Broker unavailable');
    }
    res.json({ ready: true, service: config.ROLE });
  } catch {
    res.status(503).json({ ready: false, service: config.ROLE });
  }
});

if (config.ROLE === 'gateway') {
  await redis.connect();
  registerGateway(app, redis);
} else {
  if (!config.ROLE.endsWith('-worker')) {
    execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'inherit' });
  }
  await db.$connect();
  if (config.ROLE === 'application' || config.ROLE === 'examination') {
    for (let attempt = 0; ; attempt++) {
      try { await prepareObjects(); break; }
      catch (error) {
        if (attempt === 20) throw error;
        await pause(750);
      }
    }
  }

  switch (config.ROLE) {
    case 'application':
      await seedAccounts();
      registerAuth(app);
      registerApplication(app);
      broker = await openBroker();
      background = loop(reconcileNextCharge, 500);
      break;
    case 'allocation':
      await seedSlots();
      registerAllocation(app);
      broker = await openBroker();
      break;
    case 'admit-card-worker':
      broker = await openBroker('legacy-photo', async (tx, event) => {
        if (event.schemaVersion !== 1) throw new Error('Legacy consumer only supports version 1');
        await save(tx, 'legacy-photo-receipt', event.eventId, { candidateId: event.aggregateId, schemaVersion: 1 });
      });
      background = loop(buildNextCard, 150);
      break;
    case 'allocation-worker':
      broker = await openBroker('allocation', handleAllocation);
      break;
    case 'examination':
      registerExamination(app);
      broker = await openBroker('examination', handleExamination);
      background = loop(reconcileNextRefund, 500);
      break;
    case 'scoring-worker':
      background = loop(scoreNext, 150);
      break;
    case 'results':
      registerResults(app);
      broker = await openBroker('results', handleResults);
      background = loop(publishDue, 300);
      break;
    case 'notifications':
      registerNotifications(app);
      broker = await openBroker();
      break;
    case 'notification-worker':
      broker = await openBroker('notifications', handleNotifications);
      background = loop(deliverNext, 300);
      break;
    case 'simulator':
      registerSimulator(app);
      break;
  }
}

if (broker) {
  app.get('/events', async (req, res) => {
    actor(req, 'board');
    const rows = await db.outbox.findMany({
      select: { id: true, envelope: true, publishedAt: true }, orderBy: { sequence: 'desc' }, take: 50,
    });
    const consumed = rows.length ? await db.inbox.findMany({ where: { eventId: { in: rows.map(row => row.id) } } }) : [];
    res.json({ ...(await auditEvents()), entries: rows.map(row => {
      const event = z.object({ eventId: z.uuid(), eventType: z.string(), schemaVersion: z.number(), producer: z.string(),
        aggregateId: z.string(), aggregateVersion: z.number(), correlationId: z.string(), causationId: z.uuid().nullable() }).parse(row.envelope);
      return { id: row.id, publishedAt: row.publishedAt, type: event.eventType, schemaVersion: event.schemaVersion,
        producer: event.producer, aggregateId: event.aggregateId, aggregateVersion: event.aggregateVersion,
        correlationId: event.correlationId, causationId: event.causationId,
        consumedBy: consumed.filter(receipt => receipt.eventId === row.id).map(receipt => receipt.consumer).sort() };
    }) });
  });
  app.get('/events/inbox', async (req, res) => {
    actor(req, 'board');
    const correlationId = req.query.correlationId === undefined ? undefined : z.string().min(1).max(100).parse(req.query.correlationId);
    const entries = await db.inbox.findMany({
      where: correlationId ? { correlationId } : {}, orderBy: { processedAt: 'desc' }, take: 100,
      select: { consumer: true, eventId: true, eventType: true, producer: true, aggregateId: true, correlationId: true, processedAt: true },
    });
    res.json({ entries });
  });
  app.post('/events/replay/:id', async (req, res) => {
    actor(req, 'board');
    const id = z.uuid().parse(req.params.id);
    const replay = await db.outbox.updateMany({ where: { id }, data: { publishedAt: null } });
    if (replay.count !== 1) throw new HttpError(404, 'Event not found');
    res.status(202).json({ id, queued: true });
  });
}
app.use((_req, _res, next) => next(new HttpError(404, 'Route not found')));
app.use(errorHandler);
// Register readiness on the root Express router ahead of the gateway fallback.
const server = app.listen(config.PORT, '0.0.0.0', () => log('listening', { port: config.PORT }));
const close = async () => {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 22_000);
  deadline.unref();
  const drained = new Promise<void>(resolve => server.close(() => resolve()));
  server.closeIdleConnections();
  await Promise.allSettled([drained, broker?.close(), background]);
  if (redis.isOpen) await redis.close().catch(() => undefined);
  await db.$disconnect();
  clearTimeout(deadline);
};
process.on('SIGTERM', () => { void close(); });
process.on('SIGINT', () => { void close(); });
