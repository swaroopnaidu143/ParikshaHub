import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Express } from 'express';
import { z } from 'zod';
import { HttpError, internal } from '../../packages/config/http.js';
import { roles, type Actor } from '../../packages/config/runtime.js';
import { db, get, insert, lock, transact } from '../../packages/data/store.js';

const scrypt = promisify(scryptCallback);
const credentials = z.object({ email: z.email().max(150).transform(email => email.toLowerCase()), password: z.string().min(10).max(200) });
type Account = Actor & { salt: string; hash: string };
type Session = Actor & { expires: number };
const tokenKey = (token: string) => createHash('sha256').update(token).digest('hex');

async function account(id: string, role: Actor['role'], password: string): Promise<Account> {
  const salt = randomBytes(16).toString('hex');
  const hash = (await scrypt(password, salt, 64) as Buffer).toString('hex');
  return { id, role, salt, hash };
}

export async function seedAccounts() {
  for (const [index, role] of roles.entries()) {
    const email = role + '@demo.pariksha.test';
    if (await get(db, 'account', email)) continue;
    const user = await account('10000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'), role, 'ParikshaDemo2026!');
    await transact(async tx => {
      await lock(tx, 'account:' + email);
      if (!await get(tx, 'account', email)) await insert(tx, 'account', email, user);
    });
  }
}

export function registerAuth(app: Express) {
  app.post('/register', async (req, res) => {
    const input = credentials.parse(req.body);
    const user = await account(randomUUID(), 'candidate', input.password);
    await transact(async tx => {
      await lock(tx, 'account:' + input.email);
      if (await get(tx, 'account', input.email)) throw new HttpError(409, 'Account already exists');
      await insert(tx, 'account', input.email, user);
    });
    res.status(201).json({ id: user.id, role: user.role });
  });
  app.post('/login', async (req, res) => {
    const input = credentials.parse(req.body);
    const user = (await get<Account>(db, 'account', input.email))?.data;
    const derived = await scrypt(input.password, user?.salt ?? 'unused-account-salt', 64) as Buffer;
    if (!user || !timingSafeEqual(derived, Buffer.from(user.hash, 'hex'))) throw new HttpError(401, 'Invalid credentials');
    const token = randomBytes(32).toString('base64url');
    const session: Session = { id: user.id, role: user.role, expires: Date.now() + 8 * 60 * 60 * 1000 };
    await insert(db, 'session', tokenKey(token), session);
    res.json({ token, user: { id: user.id, role: user.role } });
  });
  app.get('/session', async (req, res) => {
    internal(req);
    const token = req.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
    const session = token && (await get<Session>(db, 'session', tokenKey(token)))?.data;
    if (!session || session.expires <= Date.now()) throw new HttpError(401, 'Authentication required');
    res.json({ id: session.id, role: session.role });
  });
  app.post('/logout', async (req, res) => {
    internal(req);
    const token = req.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
    if (token) await db.record.deleteMany({ where: { namespace: 'session', id: tokenKey(token) } });
    res.status(204).end();
  });
}
