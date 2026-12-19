import { createHash, createHmac } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import type { Express, Request } from 'express';
import { z } from 'zod';
import { actor, correlation, HttpError, provider, sameSecret } from '../../packages/config/http.js';
import { config } from '../../packages/config/runtime.js';
import { applicant } from '../../packages/contracts/events.js';
import { getObject, imageInput, putObject } from '../../packages/data/objects.js';
import { all, db, emit, get, insert, lock, save, transact } from '../../packages/data/store.js';

const applicationInput = applicant.pick({ preferences: true, dob: true, requirements: true }).extend({ waiverRequested: z.boolean().default(false) });
type Application = z.infer<typeof applicant> & { waiverRequested: boolean; fee: 'unpaid' | 'paid' | 'waived' };
const chargeStatus = z.enum(['pending', 'success', 'failure']);
type Charge = { status: z.infer<typeof chargeStatus>; amount: 50000; nextCheck?: number };
const callback = z.object({
  eventId: z.uuid(), key: z.string().regex(/^exam:[a-f0-9-]{36}$/),
  status: chargeStatus, amount: z.literal(50000),
});
type Callback = z.infer<typeof callback>;

export function signCallback(body: Callback) {
  return createHmac('sha256', config.PAYMENT_SECRET)
    .update(JSON.stringify([body.eventId, body.key, body.status, body.amount])).digest('hex');
}

async function reconcile(candidateId: string, requestId: string) {
  const key = 'exam:' + candidateId;
  const previous = await get<Charge>(db, 'charge', key);
  if (!previous) throw new HttpError(404, 'Payment has not been initiated');
  if (previous.data.status === 'success') return previous.data;
  const reply = z.object({ status: chargeStatus, amount: z.literal(50000) })
    .parse(await provider('/internal/charges/' + key, undefined, requestId));
  return transact(async tx => {
    await lock(tx, 'application:' + candidateId);
    const [current, record] = await Promise.all([get<Charge>(tx, 'charge', key), get<Application>(tx, 'application', candidateId)]);
    if (!current || !record) throw new HttpError(404, 'Payment not found');
    if (current.data.status === 'success') return current.data;
    await save(tx, 'charge', key, { ...reply, ...(reply.status === 'pending' ? { nextCheck: Date.now() + 4000 } : {}) });
    if (reply.status === 'success') {
      const updated = { ...record.data, fee: 'paid' };
      const row = await save(tx, 'application', candidateId, updated);
      await insert(tx, 'ledger', key, { candidateId, amount: 50000, type: 'exam-charge' });
      await emit(tx, 'PaymentConfirmed', candidateId, row.version, requestId, updated);
    }
    return reply;
  });
}

export async function reconcileNextCharge() {
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "Record" WHERE namespace = 'charge' AND data->>'status' = 'pending'
    AND (data->>'nextCheck')::bigint <= (extract(epoch from clock_timestamp()) * 1000)::bigint
    ORDER BY (data->>'nextCheck')::bigint, id LIMIT 1
  `;
  const row = rows[0];
  if (!row) return false;
  const requestId = 'charge-reconciliation';
  const id = row.id.slice(5);
  try {
    const remote = await provider('/internal/charges/' + row.id, undefined, requestId, true);
    if (!remote) await provider('/internal/charges', { key: row.id, amount: 50000 }, requestId);
    await reconcile(id, requestId);
  } catch {
    await transact(async tx => {
      await lock(tx, 'application:' + id);
      const current = await get<Charge>(tx, 'charge', row.id);
      if (current?.data.status === 'pending') {
        await save(tx, 'charge', row.id, { ...current.data, nextCheck: Date.now() + 8000 });
      }
    });
  }
  return true;
}

function candidateScope(req: Request, owner: string) {
  const user = actor(req, 'candidate', 'board', 'finance');
  if (user.role === 'candidate' && user.id !== owner) throw new HttpError(404, 'Resource not found');
  return user;
}

export function registerApplication(app: Express) {
  app.post('/applications', async (req, res) => {
    const { id } = actor(req, 'candidate');
    const input = applicationInput.parse(req.body);
    const data = await transact(async tx => {
      await lock(tx, 'application:' + id);
      const existing = await get<Application>(tx, 'application', id);
      if (existing) throw new HttpError(409, 'Application has already been submitted');
      const submitted: Application = { ...input, candidateId: id, submittedAt: new Date().toISOString(), fee: 'unpaid' };
      const row = await insert(tx, 'application', id, submitted);
      await emit(tx, 'ApplicationSubmitted', id, row.version, correlation(req), submitted);
      return submitted;
    });
    res.status(201).json(data);
  });

  app.get('/applications/me', async (req, res) => {
    const { id } = actor(req, 'candidate');
    res.json((await get<Application>(db, 'application', id))?.data ?? null);
  });
  app.get('/applications/:candidateId', async (req, res) => {
    const id = z.uuid().parse(req.params.candidateId);
    candidateScope(req, id);
    const row = await get<Application>(db, 'application', id);
    if (!row) throw new HttpError(404, 'Resource not found');
    res.json(row.data);
  });

  app.post('/photos', async (req, res) => {
    const { id } = actor(req, 'candidate');
    const input = imageInput.parse(req.body);
    const bytes = Buffer.from(input.data, 'base64');
    const key = 'photos/' + id + '/' + createHash('sha256').update(bytes).digest('hex');
    await putObject(key, bytes, input.mime);
    const requestedVersion = config.ASSESSMENT_MODE ? z.enum(['1', '2']).default('2').parse(req.get('x-event-version')) : '1';
    await transact(async tx => {
      await lock(tx, 'photo:' + id);
      const previous = await get<{ key: string }>(tx, 'photo', id);
      if (previous?.data.key === key) return;
      const row = await save(tx, 'photo', id, { key, mime: input.mime });
      const payload = { candidateId: id, key, ...(requestedVersion === '2' ? { contentRevision: row.version } : {}) };
      await emit(tx, 'CandidatePhotoUpdated', id, row.version, correlation(req), payload, undefined, Number(requestedVersion) as 1 | 2);
    });
    res.status(201).json({ uploaded: true });
  });

  app.get('/photos/:candidateId', async (req, res) => {
    const id = z.uuid().parse(req.params.candidateId);
    candidateScope(req, id);
    const photo = (await get<{ key: string; mime: string }>(db, 'photo', id))?.data;
    if (!photo) throw new HttpError(404, 'Resource not found');
    res.type(photo.mime);
    await pipeline(await getObject(photo.key), res);
  });

  app.post('/applications/:candidateId/waiver', async (req, res) => {
    actor(req, 'finance', 'board');
    const id = z.uuid().parse(req.params.candidateId);
    const { evidence } = z.object({ evidence: z.string().trim().min(3).max(300) }).parse(req.body);
    const data = await transact(async tx => {
      await lock(tx, 'application:' + id);
      const application = await get<Application>(tx, 'application', id);
      if (!application?.data.waiverRequested) throw new HttpError(409, 'No waiver was requested');
      if (application.data.fee === 'waived') return application.data;
      if (await get(tx, 'charge', 'exam:' + id)) throw new HttpError(409, 'Resolve the existing payment with finance');
      const updated = { ...application.data, fee: 'waived' as const };
      const row = await save(tx, 'application', id, updated);
      await insert(tx, 'waiver', id, { evidence });
      await emit(tx, 'FeeWaiverApproved', id, row.version, correlation(req), updated);
      return updated;
    });
    res.json(data);
  });

  app.post('/payment', async (req, res) => {
    const { id } = actor(req, 'candidate');
    const key = 'exam:' + id;
    const existing = await transact(async tx => {
      await lock(tx, 'application:' + id);
      const application = await get<Application>(tx, 'application', id);
      if (!application) throw new HttpError(409, 'Submit an application first');
      if (application.data.fee === 'waived') throw new HttpError(409, 'The fee is waived');
      const previous = await get<Charge>(tx, 'charge', key);
      if (!previous) {
        await insert(tx, 'charge', key, { status: 'pending', amount: 50000, nextCheck: Date.now() + 4000 });
        await emit(tx, 'PaymentInitiated', id, application.version, correlation(req), { candidateId: id, amount: 50000 });
      }
      return previous?.data;
    });
    if (existing?.status !== 'success') await provider('/internal/charges', { key, amount: 50000 }, correlation(req));
    res.json(await reconcile(id, correlation(req)));
  });

  app.get('/payment', async (req, res) => {
    const { id } = actor(req, 'candidate');
    res.json((await get<Charge>(db, 'charge', 'exam:' + id))?.data ?? { status: 'not-started' });
  });
  app.post('/payment/reconcile/:candidateId', async (req, res) => {
    const id = z.uuid().parse(req.params.candidateId);
    candidateScope(req, id);
    res.json(await reconcile(id, correlation(req)));
  });
  app.post('/payment/callback', async (req, res) => {
    const input = callback.parse(req.body);
    if (!sameSecret(req.get('x-payment-signature') ?? '', signCallback(input))) throw new HttpError(401, 'Invalid callback signature');
    const id = z.uuid().parse(input.key.slice(5));
    await transact(async tx => {
      await lock(tx, 'callback:' + input.eventId);
      if (!await get(tx, 'callback', input.eventId)) await insert(tx, 'callback', input.eventId, input);
    });
    const result = await reconcile(id, correlation(req));
    res.json({ status: result.status, disagreement: result.status !== input.status });
  });
  app.get('/audit', async (req, res) => {
    actor(req, 'board', 'finance');
    const charges = await all<Charge>(db, 'charge');
    const ledger = await all(db, 'ledger');
    const confirmed = charges.filter(row => row.data.status === 'success');
    res.json({ checks: { I1_examCharges: confirmed.length === ledger.length && confirmed.every(row => ledger.some(entry => entry.id === row.id)) }, confirmed: confirmed.length, ledger: ledger.length });
  });
}
