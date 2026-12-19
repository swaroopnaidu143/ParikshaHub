import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { parseEvent, type Event, type EventType, type Payload } from '../contracts/events.js';
import { config } from '../config/runtime.js';

const adapter = new PrismaPg({ connectionString: config.DATABASE_URL, max: 12, connectionTimeoutMillis: 5_000 });
export const db = new PrismaClient({ adapter });
export type Tx = Prisma.TransactionClient;

export async function lock(tx: Tx, name: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${name}, 0))`;
}
export function transact<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(fn, { timeout: 60_000, maxWait: 10_000 });
}
export async function get<T>(tx: Tx, namespace: string, id: string): Promise<{ version: number; data: T } | null> {
  const row = await tx.record.findUnique({ where: { namespace_id: { namespace, id } } });
  return row && { version: row.version, data: row.data as T };
}
export async function all<T>(tx: Tx, namespace: string) {
  const rows = await tx.record.findMany({ where: { namespace }, orderBy: { id: 'asc' } });
  return rows.map(row => ({ id: row.id, version: row.version, data: row.data as T }));
}
export async function save(tx: Tx, namespace: string, id: string, data: unknown) {
  return tx.record.upsert({
    where: { namespace_id: { namespace, id } },
    create: { namespace, id, version: 1, data: data as Prisma.InputJsonValue },
    update: { version: { increment: 1 }, data: data as Prisma.InputJsonValue, updatedAt: new Date() },
  });
}
export async function insert(tx: Tx, namespace: string, id: string, data: unknown) {
  return tx.record.create({ data: { namespace, id, version: 1, data: data as Prisma.InputJsonValue } });
}
export async function databaseTime(tx: Tx) {
  const rows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`;
  if (!rows[0]) throw new Error('Database clock unavailable');
  return rows[0].now;
}

export async function emit<T extends EventType>(tx: Tx, eventType: T, aggregateId: string,
  aggregateVersion: number, correlationId: string, payload: Payload<T>, cause?: Event, schemaVersion: 1 | 2 = 1) {
  const event = parseEvent({
    eventId: randomUUID(), eventType, schemaVersion, occurredAt: new Date().toISOString(),
    producer: config.ROLE, aggregateId, aggregateVersion, correlationId, causationId: cause?.eventId ?? null, payload,
  });
  await tx.outbox.create({ data: { id: event.eventId, envelope: event as Prisma.InputJsonValue } });
  return event;
}
