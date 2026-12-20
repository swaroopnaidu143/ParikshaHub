import assert from 'node:assert/strict';
import { env } from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
// Vitest can set BASE_URL to Vite's asset base. Give the live API its own override.
const configuredBase = env.PARIKSHA_API_URL ?? env.BASE_URL;
export const base = configuredBase?.trim().replace(/\/+$/, '') || 'http://localhost:8097';
const password = 'ParikshaDemo2026!';

export async function call(path, { baseUrl = base, token, method = 'GET', body, status = 200, headers = {} } = {}) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: { ...headers, ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(65_000),
  });
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.arrayBuffer();
  assert.equal(response.status, status, method + ' ' + path + ' ' + JSON.stringify(data));
  return data;
}
export function login(role) { return signIn(role + '@demo.pariksha.test'); }
export function signIn(email) { return call('/api/application/login', { method: 'POST', body: { email, password } }); }
export async function register(email) {
  await call('/api/application/register', { method: 'POST', body: { email, password }, status: 201 });
  return signIn(email);
}
export async function eventually(action, predicate, label, timeout = 20_000) {
  const deadline = performance.now() + timeout;
  let value;
  while (performance.now() < deadline) {
    value = await action();
    if (predicate(value)) return value;
    await wait(300);
  }
  assert.fail(label + ' did not complete: ' + JSON.stringify(value));
}
