import { pipeline } from 'node:stream/promises';
import { getObject } from '../../packages/data/objects.js';
import { cardArtifact, queuePhoto, registerCardJobs } from './card-jobs.js';
import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { actor, correlation, HttpError } from '../../packages/config/http.js';
import { config } from '../../packages/config/runtime.js';
import { renderAdmitCard } from './admit-card.js';
import { applicant, id, payloads, requirement, type Event } from '../../packages/contracts/events.js';
import { all, db, emit, get, insert, lock, save, transact, type Tx } from '../../packages/data/store.js';
import { planSeats, type Applicant, type Requirement } from './algorithm.js';

const slotInput = z.object({
  id, centre: id, shift: id, district: id, capacity: z.number().int().min(1).max(1200),
  features: z.array(requirement).max(3).refine(values => new Set(values).size === values.length),
});

export async function seedSlots() {
  await transact(async tx => {
    await lock(tx, 'allocation');
    for (const [index, district] of ['North', 'Central', 'South'].entries()) {
      const id = 'demo-' + (index + 1);
      if (await tx.slot.findUnique({ where: { id } })) continue;
      await tx.slot.create({ data: { id, centre: 'Saptagiri ' + district, district, shift: 'Day 1 AM', capacity: 200 } });
      await insert(tx, 'features', id, ['accessible', 'groundFloor', 'scribe']);
    }
  });
}

async function allocate(tx: Tx, requestId: string, cause?: Event, affected?: Set<string>) {
  const [slots, eligible, active, features] = await Promise.all([
    tx.slot.findMany({ where: { closed: false } }),
    all<Applicant>(tx, 'eligible'),
    tx.seat.findMany({ where: { active: true } }),
    all<Requirement[]>(tx, 'features'),
  ]);
  const bySlot = new Map<string, number[]>();
  for (const item of active) {
    const list = bySlot.get(item.slotId) ?? [];
    list.push(item.number);
    bySlot.set(item.slotId, list);
  }
  const hasSeat = new Set(active.map(item => item.candidateId));
  const metadata = new Map(features.map(row => [row.id, row.data]));
  const slotMap = new Map(slots.map(slot => [slot.id, slot]));
  const plan = planSeats(eligible.filter(row => !hasSeat.has(row.id) && (!affected || affected.has(row.id))).map(row => row.data), slots.map(slot => ({
    ...slot, features: metadata.get(slot.id) ?? [], occupied: bySlot.get(slot.id) ?? [],
  })));
  for (const allocation of plan) {
    const { candidate, slotId, number } = allocation;
    const slot = slotId && slotMap.get(slotId);
    if (!slot || number === null) {
      if (!await get(tx, 'waitlist', candidate.candidateId)) {
        await insert(tx, 'waitlist', candidate.candidateId, { reason: 'No compatible capacity in preferred districts' });
      }
      continue;
    }
    const previous = await tx.seat.findFirst({ where: { candidateId: candidate.candidateId }, orderBy: { cardVersion: 'desc' } });
    const row = await tx.seat.create({ data: {
      id: randomUUID(), candidateId: candidate.candidateId, slotId: slot.id, number,
      cardVersion: (previous?.cardVersion ?? 0) + 1,
    } });
    await tx.record.deleteMany({ where: { namespace: 'waitlist', id: candidate.candidateId } });
    if (affected) {
      await emit(tx, 'CandidateRelocated', row.candidateId, row.cardVersion, requestId,
        { candidateId: row.candidateId, revision: row.cardVersion, reason: 'Examination centre changed' }, cause);
      const batch = randomUUID();
      await insert(tx, 'card-job', batch, { batch, correlationId: requestId, credentials: [row.id], cursor: 0, written: [], priority: 10 });
    }
    await emit(tx, 'SeatAllocated', row.candidateId, row.cardVersion * 2 - 1, requestId, {
      candidateId: row.candidateId, dob: candidate.dob, slotId: row.slotId, centre: slot.centre,
      shift: slot.shift, number: row.number, credential: row.id, cardVersion: row.cardVersion,
    }, cause);
  }
  return { allocated: plan.filter(item => item.slotId !== null).length, waitlisted: plan.filter(item => item.slotId === null).length };
}

export async function handleAllocation(tx: Tx, event: Event) {
  await lock(tx, 'allocation');
  if (event.eventType === 'AllocationRequested') {
    const result = await allocate(tx, event.correlationId, event);
    await save(tx, 'allocation-job', event.aggregateId, { status: 'complete', correlationId: event.correlationId, ...result });
    return;
  }
  if (event.eventType === 'CandidatePhotoUpdated') return queuePhoto(tx, event);
  const data = applicant.parse(event.payload);
  if (!await get(tx, 'eligible', data.candidateId)) await insert(tx, 'eligible', data.candidateId, data);
}

export function registerAllocation(app: Express) {
  registerCardJobs(app);
  app.get('/slots', async (req, res) => {
    actor(req, 'board', 'candidate', 'scanner');
    res.json(await db.slot.findMany({ where: { closed: false }, orderBy: { id: 'asc' } }));
  });
  app.post('/slots', async (req, res) => {
    actor(req, 'board');
    const { features, ...slot } = slotInput.parse(req.body);
    await transact(async tx => {
      await lock(tx, 'allocation');
      if (await tx.slot.findFirst({ where: { OR: [{ id: slot.id }, { centre: slot.centre, shift: slot.shift }] } })) {
        throw new HttpError(409, 'Slot already exists');
      }
      await tx.slot.create({ data: slot });
      await insert(tx, 'features', slot.id, features);
    });
    res.status(201).json(slot);
  });
  app.post('/allocate', async (req, res) => {
    const user = actor(req, 'board');
    const job = randomUUID();
    await transact(async tx => {
      const requestId = correlation(req);
      await insert(tx, 'allocation-job', job, { status: 'queued', correlationId: requestId });
      await emit(tx, 'AllocationRequested', job, 1, requestId, { requestedBy: user.id });
    });
    res.status(202).json({ job });
  });
  app.get('/jobs/:job', async (req, res) => {
    actor(req, 'board');
    const job = await get(db, 'allocation-job', z.uuid().parse(req.params.job));
    if (!job) throw new HttpError(404, 'Allocation job not found');
    res.json(job.data);
  });
  app.post('/centres/cancel', async (req, res) => {
    actor(req, 'board');
    const { centre } = z.object({ centre: id }).parse(req.body);
    const result = await transact(async tx => {
      await lock(tx, 'allocation');
      const slots = await tx.slot.findMany({ where: { centre, closed: false } });
      if (!slots.length) throw new HttpError(404, 'Open centre not found');
      const slotIds = slots.map(slot => slot.id);
      const old = await tx.seat.findMany({ where: { slotId: { in: slotIds }, active: true } });
      await tx.seat.updateMany({ where: { id: { in: old.map(seat => seat.id) } }, data: { active: false } });
      await tx.slot.updateMany({ where: { id: { in: slotIds } }, data: { closed: true } });
      const cause = await emit(tx, 'CentreCancelled', centre, 1, correlation(req), { centre });
      for (const seat of old) {
        await emit(tx, 'AdmitCardRevoked', seat.candidateId, seat.cardVersion * 2, correlation(req),
          { candidateId: seat.candidateId, credential: seat.id }, cause);
      }
      return { revoked: old.length, ...await allocate(tx, correlation(req), cause, new Set(old.map(seat => seat.candidateId))) };
    });
    res.json(result);
  });
  app.get('/cards/me', async (req, res) => {
    const { id } = actor(req, 'candidate');
    const row = await db.seat.findFirst({ where: { candidateId: id, active: true }, include: { slot: true } });
    if (!row) {
      const waitlist = await get(db, 'waitlist', id);
      res.json({ status: waitlist ? 'waitlisted' : 'pending' });
      return;
    }
    res.json({ status: 'active', ...payloads.SeatAllocated.omit({ dob: true }).parse({
      ...row, credential: row.id, centre: row.slot.centre, shift: row.slot.shift,
    }), verificationCredential: (await cardArtifact(row.id))?.verificationCredential ?? row.id });
  });
  app.get('/cards/me/pdf', async (req, res) => {
    const { id } = actor(req, 'candidate');
    const row = await db.seat.findFirst({ where: { candidateId: id, active: true }, include: { slot: true } });
    if (!row) throw new HttpError(404, 'No active admit card');
    const artifact = await cardArtifact(row.id);
    if (artifact) {
      res.attachment('admit-card-v' + row.cardVersion + '.pdf');
      await pipeline(await getObject(artifact.key), res);
      return;
    }
    const pdf = await renderAdmitCard({
      candidateId: id, credential: row.id, centre: row.slot.centre, district: row.slot.district,
      shift: row.slot.shift, seat: row.number, revision: row.cardVersion,
    }, config.PUBLIC_URL);
    res.attachment('admit-card-v' + row.cardVersion + '.pdf').send(pdf);
  });
  app.get('/cards/verify/:credential', async (req, res) => {
    const credential = z.uuid().parse(req.params.credential);
    const pointer = await get<{ credential: string }>(db, 'card-verification', credential);
    const row = await db.seat.findUnique({ where: { id: pointer?.data.credential ?? credential }, include: { slot: true } });
    const artifact = row && await cardArtifact(row.id);
    if (!row?.active || row.slot.closed || (artifact?.verificationCredential ?? row.id) !== credential) {
      throw new HttpError(404, 'Admit card is invalid');
    }
    res.json({ valid: true, centre: row.slot.centre, shift: row.slot.shift, number: row.number, version: row.cardVersion });
  });
  app.get('/eligibility/:candidateId', async (req, res) => {
    actor(req, 'board');
    const id = z.uuid().parse(req.params.candidateId);
    res.json({ eligible: Boolean(await get(db, 'eligible', id)) });
  });
  app.get('/audit', async (req, res) => {
    actor(req, 'board');
    const active = await db.seat.findMany({ where: { active: true }, include: { slot: true } });
    const positions = new Set(active.map(row => row.slotId + ':' + row.number));
    res.json({ checks: {
      I2: positions.size === active.length && active.every(row => !row.slot.closed && row.number <= row.slot.capacity),
      I3: new Set(active.map(row => row.candidateId)).size === active.length,
      I8_admitCards: active.every(row => !row.slot.closed),
    }, active: active.length, eligible: await db.record.count({ where: { namespace: 'eligible' } }), waitlisted: await db.record.count({ where: { namespace: 'waitlist' } }) });
  });
}
