import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { base, login, signIn } from '../scripts/client.mjs';

const requests = Number(process.env.REQUESTS ?? 1000);
const concurrency = Number(process.env.CONCURRENCY ?? 25);
if (!Number.isSafeInteger(requests) || requests < 1 || !Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error('Set positive integer load parameters');
const endpoint = process.env.LOAD_PATH ?? '/api/results/me/history';
const session = process.env.LOAD_EMAIL ? await signIn(process.env.LOAD_EMAIL) : await login('candidate');
const samples = [];
const statuses = {};
let next = 0;
const startedAt = new Date().toISOString();
const start = performance.now();
await Promise.all(Array.from({ length: Math.min(concurrency, requests) }, async () => {
  while (next++ < requests) {
    const begin = performance.now();
    let status;
    try {
      const response = await fetch(base + endpoint, { headers: { authorization: 'Bearer ' + session.token }, signal: AbortSignal.timeout(15_000) });
      await response.arrayBuffer();
      status = response.status;
    } catch {
      status = 'network-error';
    }
    statuses[status] = (statuses[status] ?? 0) + 1;
    samples.push(performance.now() - begin);
  }
}));
const durationMs = performance.now() - start;
samples.sort((a, b) => a - b);
const percentile = p => Number(samples[Math.min(samples.length - 1, Math.ceil(p * samples.length) - 1)].toFixed(2));
const report = {
  startedAt, endpoint, requests, concurrency, statuses, durationMs: Number(durationMs.toFixed(2)),
  requestsPerSecond: Number((requests / durationMs * 1000).toFixed(2)),
  latencyMs: { p50: percentile(.50), p95: percentile(.95), p99: percentile(.99), max: percentile(1) },
};
console.log(JSON.stringify(report, null, 2));
if (process.env.LOAD_OUTPUT) await writeFile(process.env.LOAD_OUTPUT, JSON.stringify(report, null, 2) + '\n');
if (Object.keys(statuses).some(status => !status.startsWith('2'))) process.exitCode = 1;
