import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Express } from 'express';
import { actor, correlation, HttpError } from '../../packages/config/http.js';
import { config } from '../../packages/config/runtime.js';
import { all, db, get, insert, lock, save, transact, type Tx } from '../../packages/data/store.js';
import { getObject, putObject } from '../../packages/data/objects.js';
import { renderAdmitCard } from './admit-card.js';
import type { Event } from '../../packages/contracts/events.js';

const instance = randomUUID();
type CardJob = { batch: string; correlationId: string; credentials: string[]; cursor: number; written: string[]; priority: number;
  crashAfter?: number; crashedBy?: string; worker?: string; paceMs?: number; nextAt?: number };
type Photo = { key: string; version: number };
type Artifact = { key: string; photoVersion: number; worker: string; verificationCredential?: string };

export async function queuePhoto(tx: Tx, event: Event) {
  const photo = z.object({ candidateId: z.uuid(), key: z.string() }).parse(event.payload);
  const old = await get<Photo>(tx, 'card-photo', photo.candidateId);
  if ((old?.data.version ?? 0) >= event.aggregateVersion) return;
  await save(tx, 'card-photo', photo.candidateId, { key: photo.key, version: event.aggregateVersion });
  const seat = await tx.seat.findFirst({ where: { candidateId: photo.candidateId, active: true } });
  if (seat) {
    const batch = randomUUID();
    await insert(tx, 'card-job', batch, { batch, correlationId: event.correlationId, credentials: [seat.id], cursor: 0, written: [], priority: 10 });
  }
}

export async function buildNextCard() {
  const work = await transact(async tx => {
    const rows = await tx.$queryRaw<Array<{ id: string; data: CardJob }>>`
      SELECT id, data FROM "Record"
      WHERE namespace = 'card-job' AND (data->>'cursor')::int < jsonb_array_length(data->'credentials')
        AND COALESCE((data->>'nextAt')::bigint, 0) <= (extract(epoch from clock_timestamp()) * 1000)::bigint
      ORDER BY (data->>'priority')::int DESC, "updatedAt", id
      LIMIT 1 FOR UPDATE SKIP LOCKED
    `;
    const row = rows[0];
    if (!row) return null;
    const job = row.data;
    const credential = job.credentials[job.cursor]!;
    const seat = await tx.seat.findUnique({ where: { id: credential }, include: { slot: true } });
    let artifact: string | undefined;
    if (seat?.active && !seat.slot.closed) {
      await lock(tx, 'card-artifact:' + credential);
      const photo = (await get<Photo>(tx, 'card-photo', seat.candidateId))?.data;
      const version = photo?.version ?? 0;
      const existing = await get<Artifact>(tx, 'card-artifact', credential);
      if (!existing || existing.data.photoVersion < version) {
        const key = 'cards/' + credential + '/' + version + '.pdf';
        const verificationCredential = photo ? randomUUID() : credential;
        const picture = photo ? Buffer.concat(await (await getObject(photo.key)).toArray() as Buffer[]) : undefined;
        const pdf = await renderAdmitCard({
          candidateId: seat.candidateId, credential: verificationCredential, centre: seat.slot.centre, district: seat.slot.district,
          shift: seat.slot.shift, seat: seat.number, revision: seat.cardVersion,
        }, config.PUBLIC_URL, picture);
        await putObject(key, pdf, 'application/pdf');
        if (photo) await insert(tx, 'card-verification', verificationCredential, { credential });
        await save(tx, 'card-artifact', credential, { key, photoVersion: version, worker: instance, verificationCredential });
      }
      artifact = credential;
    }
    const cursor = job.cursor + 1;
    const crash = Boolean(job.crashAfter === cursor && !job.crashedBy && cursor < job.credentials.length);
    await save(tx, 'card-job', row.id, {
      ...job, cursor, ...(job.paceMs ? { nextAt: Date.now() + job.paceMs } : {}), written: artifact ? [...job.written, artifact] : job.written, worker: instance,
      ...(crash ? { crashedBy: instance } : {}),
    });
    return { crash };
  });
  if (work?.crash) process.kill(process.pid, 'SIGKILL');
  return Boolean(work);
}

export async function cardArtifact(credential: string) {
  return (await get<Artifact>(db, 'card-artifact', credential))?.data;
}

export function registerCardJobs(app: Express) {
  app.post('/cards/batches', async (req, res) => {
    actor(req, 'board');
    const { credentials, crashAfter, paceMs } = z.object({
      credentials: z.array(z.uuid()).min(1).max(1200).refine(items => new Set(items).size === items.length),
      crashAfter: z.number().int().positive().optional(), paceMs: z.number().int().min(25).max(1000).optional(),
    }).parse(req.body);
    if ((!config.ASSESSMENT_MODE && (crashAfter || paceMs)) || (crashAfter && crashAfter >= credentials.length)) throw new HttpError(400, 'Invalid assessment fault');
    const batch = randomUUID();
    await insert(db, 'card-job', batch, { batch, correlationId: correlation(req), credentials, cursor: 0, written: [], priority: 0, crashAfter, paceMs });
    res.status(202).json({ batch });
  });
  app.get('/cards/batches/:id', async (req, res) => {
    actor(req, 'board');
    const job = await get<CardJob>(db, 'card-job', z.uuid().parse(req.params.id));
    if (!job) throw new HttpError(404, 'Unknown card batch');
    const { credentials, ...progress } = job.data;
    res.json({ ...progress, total: credentials.length, status: progress.cursor === credentials.length ? 'complete' : 'running' });
  });
  app.get('/cards/compatibility', async (req, res) => {
    actor(req, 'board');
    res.json({ legacy: await all(db, 'legacy-photo-receipt'), current: await all<Photo>(db, 'card-photo') });
  });
  app.get('/cards/artifacts', async (req, res) => {
    actor(req, 'board');
    res.json((await all<Artifact>(db, 'card-artifact')).map(row => ({ credential: row.id, ...row.data })));
  });
}
