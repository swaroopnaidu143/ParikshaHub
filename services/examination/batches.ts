import { createHash } from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { actor, correlation, HttpError } from '../../packages/config/http.js';
import { all, db, get, insert, lock, save, transact } from '../../packages/data/store.js';

type Batch = { owner: string; digest: string; length: number; offset: number; correlationId: string; sheets?: unknown[] };
const descriptor = z.object({ digest: z.string().regex(/^[a-f0-9]{64}$/), length: z.number().int().min(1).max(16_000_000) });
const chunk = z.object({ offset: z.number().int().nonnegative(), bytes: z.base64().min(4).max(500_000) });
const chunkId = (offset: number) => String(offset).padStart(9, '0');

export function registerBatches<T>(app: Express, schema: z.ZodType<T>, ingest: (sheet: T, requestId: string) => Promise<unknown>) {
  app.post('/scans/batches/:id', async (req, res) => {
    const owner = actor(req, 'scanner').id;
    const id = z.uuid().parse(req.params.id);
    const declared = descriptor.parse(req.body);
    const batch = await transact<Batch>(async tx => {
      await lock(tx, 'scan-batch:' + id);
      const existing = (await get<Batch>(tx, 'scan-batch', id))?.data;
      if (existing) {
        if (existing.owner !== owner) throw new HttpError(404, 'Unknown scan batch');
        if (existing.digest !== declared.digest || existing.length !== declared.length) throw new HttpError(409, 'Batch manifest differs');
        return existing;
      }
      const batch = { ...declared, owner, offset: 0, correlationId: correlation(req) };
      await insert(tx, 'scan-batch', id, batch);
      return batch;
    });
    res.status(201).json({ offset: batch.offset, complete: Boolean(batch.sheets), correlationId: batch.correlationId });
  });
  app.get('/scans/batches/:id', async (req, res) => {
    const owner = actor(req, 'scanner');
    const id = z.uuid().parse(req.params.id);
    const batch = (await get<Batch>(db, 'scan-batch', id))?.data;
    if (!batch || batch.owner !== owner.id) throw new HttpError(404, 'Unknown scan batch');
    res.json({ digest: batch.digest, length: batch.length, offset: batch.offset, complete: Boolean(batch.sheets), correlationId: batch.correlationId });
  });
  app.put('/scans/batches/:id/chunk', async (req, res) => {
    const owner = actor(req, 'scanner').id;
    const id = z.uuid().parse(req.params.id);
    const input = chunk.parse(req.body);
    const count = Buffer.from(input.bytes, 'base64').length;
    const result = await transact(async tx => {
      await lock(tx, 'scan-batch:' + id);
      const batch = (await get<Batch>(tx, 'scan-batch', id))?.data;
      if (!batch || batch.owner !== owner) throw new HttpError(404, 'Unknown scan batch');
      if (input.offset < batch.offset) {
        const previous = await get<{ bytes: string }>(tx, 'scan-chunk:' + id, chunkId(input.offset));
        if (previous?.data.bytes === input.bytes) return { offset: batch.offset };
        throw new HttpError(409, 'Chunk does not match the committed bytes');
      }
      if (input.offset !== batch.offset || batch.offset + count > batch.length) throw new HttpError(409, 'Unexpected chunk offset or length');
      await insert(tx, 'scan-chunk:' + id, chunkId(input.offset), { bytes: input.bytes });
      await save(tx, 'scan-batch', id, { ...batch, offset: batch.offset + count });
      return { offset: batch.offset + count };
    });
    res.json(result);
  });

  app.post('/scans/batches/:id/complete', async (req, res) => {
    const owner = actor(req, 'scanner').id;
    const id = z.uuid().parse(req.params.id);
    const batch = (await get<Batch>(db, 'scan-batch', id))?.data;
    if (!batch || batch.owner !== owner) throw new HttpError(404, 'Unknown scan batch');
    if (batch.sheets) { res.json({ sheets: batch.sheets }); return; }
    if (batch.offset !== batch.length) throw new HttpError(409, 'Batch bytes have not been fully uploaded');
    const chunks = await all<{ bytes: string }>(db, 'scan-chunk:' + id);
    const bytes = Buffer.concat(chunks.map(row => Buffer.from(row.data.bytes, 'base64')));
    if (bytes.length !== batch.length || createHash('sha256').update(bytes).digest('hex') !== batch.digest) {
      throw new HttpError(422, 'Batch SHA-256 does not match its manifest');
    }
    let decoded: unknown;
    try { decoded = JSON.parse(bytes.toString('utf8')); }
    catch { throw new HttpError(422, 'Invalid batch JSON'); }
    const entries = z.array(schema).min(1).max(300).parse(decoded);
    const sheets = [];
    for (const entry of entries) sheets.push(await ingest(entry, correlation(req)));
    await save(db, 'scan-batch', id, { ...batch, sheets });
    res.json({ sheets });
  });
}
