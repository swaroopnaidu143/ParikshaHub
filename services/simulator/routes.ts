import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { actor, HttpError, internal, sameSecret } from '../../packages/config/http.js';
import { config } from '../../packages/config/runtime.js';
import { departmentPayload, signDepartment } from '../../packages/contracts/department.js';
import { db, get, insert, lock, save, transact } from '../../packages/data/store.js';
import { signCallback } from '../application/routes.js';

const mode = z.enum(['success', 'failure', 'pending', 'commit-timeout', 'silent-drop']);
const keySchema = z.string().regex(/^[a-z]+:[a-zA-Z0-9:_-]{1,140}$/);
const operation = z.object({ key: keySchema, amount: z.union([z.literal(50000), z.literal(10000)]) });
const delivered = z.object({ key: keySchema, channel: z.enum(['sms', 'whatsapp', 'department']) });
type ProviderOperation = { status: 'success' | 'failure' | 'pending'; amount?: number; channel?: string; acknowledgementId?: string };
async function settings(kind: string) {
  return (await get<{ mode: z.infer<typeof mode> }>(db, 'fault', kind))?.data.mode ?? 'success';
}

export function registerSimulator(app: Express) {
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
      if (existing?.data.status === 'success') return { value: existing.data, committed: false };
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
    const receipt = await transact(async tx => {
      await lock(tx, 'deliveries:' + payload.key);
      const existing = await get<ProviderOperation>(tx, 'deliveries', payload.key);
      if (existing?.data.status === 'success') return { value: existing.data, committed: false };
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
    const { status, eventId } = z.object({
      status: z.enum(['success', 'failure', 'pending']), eventId: z.uuid().optional(),
    }).parse(req.body);
    const body = { eventId: eventId ?? randomUUID(), key: 'exam:' + candidateId, status, amount: 50000 as const };
    const response = await fetch(new URL('/payment/callback', config.APP_URL), {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-payment-signature': signCallback(body) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(8_000),
    });
    res.status(response.status).json(await response.json());
  });
}
