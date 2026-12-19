import type { Express } from 'express';
import { z } from 'zod';
import { actor, HttpError, provider } from '../../packages/config/http.js';
import { signDepartment } from '../../packages/contracts/department.js';
import { payloads, type Event } from '../../packages/contracts/events.js';
import { all, db, emit, get, lock, save, transact, type Tx } from '../../packages/data/store.js';

type Channel = 'sms' | 'whatsapp' | 'department';
type Delivery = {
  target: string; revision: number; status: 'queued' | 'delivered' | 'failed'; channel: Channel;
  correlationId: string; attempts: number; nextAt: number; reason: string; acknowledgementId?: string;
};
const status = z.object({ status: z.enum(['success', 'failure', 'pending']), acknowledgementId: z.uuid().optional() });

export async function handleNotifications(tx: Tx, event: Event) {
  if (event.eventType === 'SheetQuarantined') {
    const data = payloads.SheetQuarantined.parse(event.payload);
    await save(tx, 'review-alert', data.sheetId, data);
    return;
  }
  if (event.eventType === 'CandidateRelocated') {
    const { candidateId, revision, reason } = payloads.CandidateRelocated.parse(event.payload);
    await save(tx, 'delivery', 'relocation:' + revision + ':' + candidateId, {
      target: candidateId, revision, reason, channel: 'sms', status: 'queued', attempts: 0, nextAt: 0, correlationId: event.correlationId,
    });
    return;
  }
  const { revision, candidates, reason } = payloads.ResultPublished.parse(event.payload);
  const rows: Delivery[] = [...new Set(candidates)].map(target => ({
    target, revision, status: 'queued', channel: 'sms', correlationId: event.correlationId, attempts: 0, nextAt: 0, reason,
  }));
  rows.push({ target: 'demo-department', revision, status: 'queued', channel: 'department', correlationId: event.correlationId, attempts: 0, nextAt: 0, reason });
  await tx.record.createMany({
    data: rows.map(row => ({ namespace: 'delivery', id: row.revision + ':' + row.target, version: 1, data: row })),
    skipDuplicates: true,
  });
}

export async function deliverNext() {
  return transact(async tx => {
    const rows = await tx.$queryRaw<Array<{ id: string; data: Delivery }>>`
      SELECT id, data FROM "Record" WHERE namespace = 'delivery' AND data->>'status' = 'queued'
      AND (data->>'nextAt')::bigint <= (extract(epoch from clock_timestamp()) * 1000)::bigint
      ORDER BY (data->>'nextAt')::bigint, id LIMIT 1 FOR UPDATE SKIP LOCKED
    `;
    const row = rows[0];
    if (!row) return false;
    const delivery = row.data;
    const providerKey = delivery.channel + ':' + row.id;
    let result: z.infer<typeof status> = { status: 'pending' };
    try {
      if (delivery.attempts) {
        const receipt = await provider('/internal/deliveries/' + providerKey, undefined, delivery.correlationId, true);
        if (receipt) result = status.parse(receipt);
      }
      if (result.status !== 'success') {
        if (delivery.channel === 'department') {
          const data = { key: providerKey, revision: delivery.revision, reason: delivery.reason };
          result = status.parse(await provider('/internal/departments/receive', {
            ...data, signature: signDepartment(data),
          }, delivery.correlationId));
        } else {
          result = status.parse(await provider('/internal/deliveries', { key: providerKey, channel: delivery.channel }, delivery.correlationId));
        }
      }
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 503) throw error;
      try {
        const receipt = await provider('/internal/deliveries/' + providerKey, undefined, delivery.correlationId, true);
        if (receipt) result = status.parse(receipt);
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
      }
    }
    const attempts = delivery.attempts + 1;
    const acknowledged = delivery.channel !== 'department' || Boolean(result.acknowledgementId);
    if (result.status === 'success' && acknowledged) {
      await save(tx, 'delivery', row.id, {
        ...delivery, attempts, status: 'delivered', ...(result.acknowledgementId ? { acknowledgementId: result.acknowledgementId } : {}),
      });
      if (delivery.channel !== 'department') {
        await emit(tx, 'NotificationDelivered', row.id, attempts, delivery.correlationId,
          { candidateId: delivery.target, revision: delivery.revision, channel: delivery.channel });
      } else if (result.acknowledgementId) {
        await emit(tx, 'DepartmentNotificationAcknowledged', row.id, attempts, delivery.correlationId,
          { revision: delivery.revision, acknowledgementId: result.acknowledgementId });
      }
    } else if (delivery.channel === 'sms' && (result.status === 'failure' || attempts >= 3)) {
      await save(tx, 'delivery', row.id, { ...delivery, channel: 'whatsapp', attempts: 0, nextAt: Date.now() });
    } else {
      await save(tx, 'delivery', row.id, {
        ...delivery, status: attempts >= 8 ? 'failed' : 'queued', attempts,
        nextAt: Date.now() + Math.min(60_000, 500 * 2 ** (attempts - 1)),
      });
    }
    return true;
  });
}

export function registerNotifications(app: Express) {
  app.get('/me', async (req, res) => {
    const user = actor(req, 'candidate');
    const rows = await all<Delivery>(db, 'delivery');
    res.json(rows.map(row => row.data).filter(row => row.target === user.id));
  });
  app.get('/review-alerts', async (req, res) => {
    actor(req, 'reviewer', 'board');
    res.json((await all(db, 'review-alert')).map(row => row.data));
  });
  app.get('/departments', async (req, res) => {
    actor(req, 'department', 'board');
    res.json((await all<Delivery>(db, 'delivery')).map(row => row.data).filter(row => row.channel === 'department'));
  });
  app.post('/retry/:revision/:target', async (req, res) => {
    actor(req, 'board');
    const revision = z.string().regex(/^[1-9][0-9]*$/).parse(req.params.revision);
    const target = z.union([z.uuid(), z.literal('demo-department')]).parse(req.params.target);
    const id = revision + ':' + target;
    await transact(async tx => {
      await lock(tx, 'delivery:' + id);
      const row = await get<Delivery>(tx, 'delivery', id);
      if (!row || row.data.status !== 'failed') throw new HttpError(409, 'Only failed deliveries can be retried');
      await save(tx, 'delivery', id, { ...row.data, status: 'queued', attempts: 0, nextAt: 0 });
    });
    res.status(202).json({ queued: true });
  });
  app.get('/audit', async (req, res) => {
    actor(req, 'board');
    const rows = (await all<Delivery>(db, 'delivery')).map(row => row.data);
    const candidates = rows.filter(row => row.channel !== 'department');
    res.json({ checks: { I9: candidates.every(row => row.status === 'delivered') },
      candidateNotifications: candidates.length, delivered: candidates.filter(row => row.status === 'delivered').length,
      inProgress: candidates.filter(row => row.status === 'queued').length, failed: candidates.filter(row => row.status === 'failed').length });
  });
}
