import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { base, call, login } from '../scripts/client.mjs';

export function generatedImage(seed = 1, corrupt = false) {
  if (corrupt) return { mime: 'image/png', data: Buffer.from('corrupt-scanner-fixture-' + seed).toString('base64') };
  const png = new PNG({ width: 16, height: 16 });
  let state = seed >>> 0;
  for (let i = 0; i < png.data.length; i += 4) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    png.data[i] = state >>> 24;
    png.data[i + 1] = state >>> 16 & 255;
    png.data[i + 2] = state >>> 8 & 255;
    png.data[i + 3] = 255;
  }
  const bytes = PNG.sync.write(png);
  if (corrupt) bytes[bytes.length - 8] ^= 0xff;
  return { mime: 'image/png', data: bytes.toString('base64') };
}

export async function interruptChunk(baseUrl, token, batch, offset, bytes) {
  const body = JSON.stringify({ offset, bytes: bytes.toString('base64') });
  await new Promise((resolvePromise, reject) => {
    const req = request(baseUrl + '/api/examination/scans/batches/' + batch + '/chunk', {
      method: 'PUT', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    });
    req.on('error', error => error.code === 'ECONNRESET' ? resolvePromise() : reject(error));
    req.on('response', () => reject(new Error('Interrupted upload unexpectedly completed')));
    req.write(body.slice(0, Math.max(1, Math.floor(body.length / 2))), () => req.destroy());
  });
}

async function sendChunk(baseUrl, token, batch, offset, bytes) {
  return call('/api/examination/scans/batches/' + batch + '/chunk', { baseUrl,
    method: 'PUT', token, body: { offset, bytes: bytes.toString('base64') },
  });
}

export async function uploadBatch({ baseUrl = base, token, sheets, batchId = randomUUID(), chunkBytes = 32_000,
  interruptAt = -1, failEvery = 0, correlationId, onProgress }) {
  assert(token, 'Scanner token is required');
  assert(Array.isArray(sheets) && sheets.length > 0, 'At least one synthetic sheet is required');
  assert(Number.isInteger(chunkBytes) && chunkBytes >= 128 && chunkBytes <= 350_000, 'chunkBytes must be 128..350000');
  const payload = Buffer.from(JSON.stringify(sheets));
  const digest = createHash('sha256').update(payload).digest('hex');
  const headers = correlationId ? { 'x-correlation-id': correlationId } : {};
  const path = '/api/examination/scans/batches/' + batchId;
  const manifest = await call('/api/examination/scans/batches/' + batchId, { baseUrl, method: 'POST', token, body: { digest, length: payload.length }, status: 201, headers });
  let offset = manifest.offset, chunkNumber = 0, injected = false;
  await onProgress?.({ batchId, digest, length: payload.length, offset, complete: manifest.complete, correlationId: manifest.correlationId });
  while (offset < payload.length) {
    const end = Math.min(payload.length, offset + chunkBytes);
    const bytes = payload.subarray(offset, end);
    const shouldInterrupt = !injected && ((interruptAt >= 0 && offset <= interruptAt && interruptAt < end) || (failEvery > 0 && (chunkNumber + 1) % failEvery === 0));
    if (shouldInterrupt) {
      await interruptChunk(baseUrl, token, batchId, offset, bytes);
      injected = true;
    }
    const progress = await sendChunk(baseUrl, token, batchId, offset, bytes);
    assert.equal(progress.offset, end, 'scanner checkpoint must advance only after a committed chunk');
    offset = end;
    chunkNumber++;
    await onProgress?.({ batchId, digest, length: payload.length, offset, complete: false, correlationId: manifest.correlationId });
  }
  const result = await call(path + '/complete', { baseUrl, method: 'POST', token, headers });
  assert.equal(result.sheets.length, sheets.length);
  return { batchId, digest, bytes: payload.length, resumedFrom: manifest.offset, interrupted: injected, sheets: result.sheets };
}

function options(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) throw new Error('Unexpected argument ' + key);
    const name = key.slice(2);
    if (name === 'help') { out.help = true; continue; }
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new Error('Missing value for ' + key);
    out[name] = value;
  }
  return out;
}

async function main() {
  const args = options(process.argv.slice(2));
  if (args.help) {
    console.log('node simulators/scanning-hub.mjs --fixture FILE [--batch-id UUID] [--chunk-bytes N] [--interrupt-at BYTE] [--fail-every N] [--duplicate-batches N] [--corrupt-index N] [--seed N]');
    return;
  }
  if (!args.fixture) throw new Error('--fixture JSON is required');
  const seed = Number(args.seed ?? 20261221);
  const source = JSON.parse(await readFile(resolve(args.fixture), 'utf8'));
  const input = source.sheets ?? source;
  if (!Array.isArray(input)) throw new Error('Fixture must contain a sheets array');
  const corruptIndex = args['corrupt-index'] === undefined ? -1 : Number(args['corrupt-index']) - 1;
  const sheets = input.map((sheet, index) => ({
    ...sheet,
    image: index === corruptIndex ? generatedImage(seed + index, true) : sheet.image ?? generatedImage(seed + index),
  }));
  const scanner = await login('scanner');
  const copies = Math.max(1, Number(args['duplicate-batches'] ?? 1));
  const evidence = [];
  let canonical;
  const directory = resolve(process.env.EVIDENCE_DIR ?? 'reports/assessment');
  await mkdir(directory, { recursive: true });
  for (let copy = 0; copy < copies; copy++) {
    const uploaded = await uploadBatch({
      token: scanner.token, sheets, batchId: copy === 0 ? args['batch-id'] ?? randomUUID() : randomUUID(), chunkBytes: Number(args['chunk-bytes'] ?? 32_000),
      interruptAt: copy === 0 ? Number(args['interrupt-at'] ?? 150) : -1,
      failEvery: Number(args['fail-every'] ?? 0),
      correlationId: 'scanner-' + seed,
      onProgress: state => writeFile(resolve(directory,'scanning-hub-checkpoint.json'),JSON.stringify({ ...state, fixture:resolve(args.fixture), seed, verifiedAt:new Date().toISOString() },null,2)+'\n'),
    });
    if (canonical) assert.deepEqual(uploaded.sheets, canonical, 'duplicate batches must resolve to canonical sheets');
    else canonical = uploaded.sheets;
    evidence.push({ batchId: uploaded.batchId, bytes: uploaded.bytes, interrupted: uploaded.interrupted,
      states: uploaded.sheets.map(row => row.state), sheetIds: uploaded.sheets.map(row => row.id) });
  }
  const report = { status: 'PASS', seed, copies, injected: { interruptAt: Number(args['interrupt-at'] ?? 150), failEvery: Number(args['fail-every'] ?? 0), corruptIndex }, evidence,
    verifiedAt: new Date().toISOString() };
  await writeFile(resolve(directory, 'scanning-hub.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
