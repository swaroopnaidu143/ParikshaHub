import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { actor, correlation, HttpError, internal, sameSecret } from '../../packages/config/http.js';
import { config } from '../../packages/config/runtime.js';
import { departmentPayload, signDepartment } from '../../packages/contracts/department.js';
import { all, databaseTime, db, get, insert, lock, save, transact, type Tx } from '../../packages/data/store.js';
import { signCallback } from '../application/routes.js';

const mode = z.enum(['success', 'failure', 'pending', 'commit-timeout', 'silent-drop', 'sms-profile', 'unavailable']);
const keySchema = z.string().regex(/^[a-z]+:[a-zA-Z0-9:_-]{1,140}$/);
const operation = z.object({ key: keySchema, amount: z.union([z.literal(50000), z.literal(10000)]) });
const delivered = z.object({ key: keySchema, channel: z.enum(['sms', 'whatsapp', 'department']) });
type ProviderOperation = { status: 'success' | 'failure' | 'pending'; amount?: number; channel?: string; acknowledgementId?: string; silent?: boolean };
async function settings(kind: string) {
  return (await get<{ mode: z.infer<typeof mode> }>(db, 'fault', kind))?.data.mode ?? 'success';
}

async function virtualNow(tx: Tx) {
  const clock = config.ASSESSMENT_MODE && await get<{ now: number }>(tx, 'simulator-clock', 'active');
  return clock ? clock.data.now : (await databaseTime(tx)).getTime();
}

export function registerSimulator(app: Express) {
  app.get('/assessment', async (req, res) => {
    actor(req, 'board');
    res.json({ enabled: config.ASSESSMENT_MODE, now: await virtualNow(db) });
  });

  app.post('/sms/assessment-attempt', async (req, res) => {
    actor(req, 'board');
    if (!config.ASSESSMENT_MODE) throw new HttpError(404, 'Assessment route disabled');
    const { key } = z.object({ key: keySchema }).parse(req.body);
    const upstream = await fetch('http://127.0.0.1:' + config.PORT + '/internal/deliveries', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-token': config.INTERNAL_TOKEN, 'x-correlation-id': correlation(req) },
      body: JSON.stringify({ key, channel: 'sms' }), signal: AbortSignal.timeout(5_000),
    });
    res.status(upstream.status).json(await upstream.json());
  });
  app.get('/operations/:kind', async (req, res) => {
    actor(req, 'board', 'finance');
    const kind = z.enum(['charges', 'refunds', 'deliveries', 'callback-delivery', 'sms-profile']).parse(req.params.kind);
    res.json(await all(db, kind));
  });

  app.post('/clock/advance', async (req, res) => {
    actor(req, 'board');
    if (!config.ASSESSMENT_MODE) throw new HttpError(404, 'Assessment route disabled');
    const { advanceMs } = z.object({ advanceMs: z.number().int().min(1).max(86_400_000) }).parse(req.body);
    res.json(await transact(async tx => {
      await lock(tx, 'sim-clock');
      const now = await virtualNow(tx) + advanceMs;
      await save(tx, 'simulator-clock', 'active', { now });
      return { now };
    }));
  });
  app.put('/faults/:kind', async (req, res) => {
    actor(req, 'board', 'finance');
    const kind = z.enum(['charge', 'refund', 'sms', 'whatsapp', 'department']).parse(req.params.kind);
    const input = z.object({ mode }).parse(req.body);
    await save(db, 'fault', kind, input);
    res.json(input);
  });

  app.post('/internal/:kind', async (req, res) => {
    internal(req);
    const kind = z.enum(['charges', 'refunds', 'deliveries']).parse(req.params.kind);
    const input = kind === 'deliveries' ? delivered.parse(req.body) : operation.parse(req.body);
    const fault = await settings('channel' in input ? input.channel : kind === 'charges' ? 'charge' : 'refund');
    const result = await transact(async tx => {
      await lock(tx, kind + ':' + input.key);
      const existing = await get<ProviderOperation>(tx, kind, input.key);
      if (existing?.data.status === 'success' || existing?.data.silent) return { value: existing.data, committed: false };
      if (fault === 'sms-profile' && 'channel' in input && input.channel === 'sms') {
        await lock(tx, 'sms-profile');
        const now = await virtualNow(tx);
        const second = Math.floor(now / 1000);
        const prior = (await get<{ second: number; used: number; total: number; dropped: number; limited: number }>(tx, 'sms-profile', 'counters'))?.data;
        const counter = { second, used: prior?.second === second ? prior.used : 0, total: prior?.total ?? 0,
          dropped: prior?.dropped ?? 0, limited: prior?.limited ?? 0 };
        if (counter.used === 100) {
          await save(tx, 'sms-profile', 'counters', { ...counter, limited: counter.limited + 1 });
          return { value: { status: 'pending' }, committed: false };
        }
        counter.used++;
        counter.total++;
        const silent = counter.total % 50 === 0;
        if (silent) counter.dropped++;
        await save(tx, 'sms-profile', 'counters', counter);
        const value: ProviderOperation = { status: silent ? 'pending' : 'success', channel: 'sms', silent };
        await save(tx, kind, input.key, value);
        return { value, committed: true };
      }
      const status = fault === 'success' || fault === 'commit-timeout' ? 'success'
        : fault === 'failure' ? 'failure' : 'pending';
      const value: ProviderOperation = { status, ...('amount' in input ? { amount: input.amount } : { channel: input.channel }) };
      if (existing) await save(tx, kind, input.key, value);
      else await insert(tx, kind, input.key, value);
      return { value, committed: true };
    });
    if (fault === 'commit-timeout' && result.committed) {
      res.status(503).json({ error: 'Simulated loss of response after provider commit' });
      return;
    }
    res.json(result.value);
  });

  app.post('/internal/departments/receive', async (req, res) => {
    internal(req);
    const payload = departmentPayload.parse(req.body);
    const signature = z.string().parse(req.body.signature);
    if (!sameSecret(signature, signDepartment(payload))) throw new HttpError(401, 'Invalid department signature');
    const fault = await settings('department');
    if (fault === 'unavailable') throw new HttpError(503, 'Department endpoint temporarily unavailable');
    const receipt = await transact(async tx => {
      await lock(tx, 'deliveries:' + payload.key);
      const existing = await get<ProviderOperation>(tx, 'deliveries', payload.key);
      if (existing?.data.status === 'success' || existing?.data.silent) return { value: existing.data, committed: false };
      const status = fault === 'success' || fault === 'commit-timeout' ? 'success'
        : fault === 'failure' ? 'failure' : 'pending';
      const value: ProviderOperation = {
        status, channel: 'department', ...(status === 'success' ? { acknowledgementId: randomUUID() } : {}),
      };
      await save(tx, 'department-webhook', payload.key, { ...payload, ...value });
      await save(tx, 'deliveries', payload.key, value);
      return { value, committed: true };
    });
    if (fault === 'commit-timeout' && receipt.committed) {
      res.status(503).json({ error: 'Simulated loss of department acknowledgement' });
      return;
    }
    res.json(receipt.value);
  });

  app.get('/internal/:kind/:key', async (req, res) => {
    internal(req);
    const kind = z.enum(['charges', 'refunds', 'deliveries']).parse(req.params.kind);
    const key = keySchema.parse(req.params.key);
    const record = await get<ProviderOperation>(db, kind, key);
    if (!record) throw new HttpError(404, 'Provider operation not found');
    res.json(record.data);
  });

  app.put('/charges/:candidateId/status', async (req, res) => {
    actor(req, 'board', 'finance');
    const candidateId = z.uuid().parse(req.params.candidateId);
    const { status } = z.object({ status: z.enum(['success', 'failure', 'pending']) }).parse(req.body);
    const key = 'exam:' + candidateId;
    const value = await transact(async tx => {
      await lock(tx, 'charges:' + key);
      const existing = await get<ProviderOperation>(tx, 'charges', key);
      if (!existing) throw new HttpError(404, 'Provider charge has not started');
      if (existing.data.status === 'success') return existing.data;
      const next = { ...existing.data, status };
      await save(tx, 'charges', key, next);
      return next;
    });
    res.json(value);
  });

  app.post('/callback/:candidateId', async (req, res) => {
    actor(req, 'finance', 'board');
    const candidateId = z.uuid().parse(req.params.candidateId);
    const { status, eventId, dueAt } = z.object({
      status: z.enum(['success', 'failure', 'pending']), eventId: z.uuid().optional(), dueAt: z.number().int().optional(),
    }).parse(req.body);
    const now = await virtualNow(db);
    if (dueAt !== undefined && (!config.ASSESSMENT_MODE || dueAt > now)) throw new HttpError(409, 'Callback is not due');
    const body = { eventId: eventId ?? randomUUID(), key: 'exam:' + candidateId, status, amount: 50000 as const };
    const response = await fetch(new URL('/payment/callback', config.APP_URL), {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-payment-signature': signCallback(body), 'x-correlation-id': correlation(req) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(8_000),
    });
    if (response.ok) await save(db, 'callback-delivery', body.eventId, { key: body.key, status, now, dueAt });
    res.status(response.status).json(await response.json());
  });
}
