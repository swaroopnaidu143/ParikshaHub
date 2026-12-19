import amqp, { type ConfirmChannel, type ConsumeMessage } from 'amqplib';
import { setTimeout as pause } from 'node:timers/promises';
import { config, log } from '../config/runtime.js';
import { parseEvent, type Event, type EventType } from '../contracts/events.js';
import { db, transact, type Tx } from '../data/store.js';

const exchange = 'domain.events.v1';
const retryDelays = [1_000, 4_000, 16_000, 64_000, 256_000];
const subscriptions = {
  allocation: ['PaymentConfirmed', 'FeeWaiverApproved', 'AllocationRequested', 'CandidatePhotoUpdated'],
  'legacy-photo': ['CandidatePhotoUpdated'],
  examination: ['SeatAllocated', 'AdmitCardRevoked', 'SheetUploaded'],
  results: ['ResultSnapshotPrepared'],
  notifications: ['ResultPublished', 'ResultRevisionPublished', 'CandidateRelocated', 'SheetQuarantined'],
} as const satisfies Record<string, readonly EventType[]>;

type Consumer = keyof typeof subscriptions;
export type HandleEvent = (tx: Tx, event: Event) => Promise<void>;

function confirm(channel: ConfirmChannel, exchangeName: string, routingKey: string, body: Buffer, message: Event | null, attempt = 0) {
  return new Promise<void>((resolve, reject) => {
    channel.publish(exchangeName, routingKey, body, {
      persistent: true, contentType: 'application/json', messageId: message?.eventId,
      correlationId: message?.correlationId, headers: { attempt },
      priority: message && ['AllocationRequested', 'AdmitCardRevoked', 'ResultRevisionPublished'].includes(message.eventType) ? 7 : 0,
    }, error => error ? reject(error) : resolve());
  });
}

export async function openBroker(consumer?: Consumer, handle?: HandleEvent) {
  let connection: Awaited<ReturnType<typeof amqp.connect>> | undefined;
  for (let attempt = 0; !connection; attempt++) {
    try {
      connection = await amqp.connect(config.AMQP_URL, { timeout: 5000 });
    } catch (error) {
      if (attempt === 24) throw error;
      if (attempt === 0) log('broker_waiting_for_listener');
      await pause(1_000);
    }
  }
  let closed = false;
  let failed = false;
  const stopOnFailure = (error: unknown) => {
    if (!closed && !failed) {
      failed = true;
      log('broker_disconnected', { error: error instanceof Error ? error.name : 'ConnectionClosed' });
      process.kill(process.pid, 'SIGTERM');
      process.exitCode = 1;
    }
  };
  connection.on('error', stopOnFailure);
  connection.on('close', () => stopOnFailure(null));
  const publishing = await connection.createConfirmChannel();
  publishing.on('error', stopOnFailure);
  await publishing.assertExchange(exchange, 'direct', { durable: true });

  for (const [queue, keys] of Object.entries(subscriptions)) {
    await publishing.assertQueue(queue, { durable: true, arguments: { 'x-queue-type': 'quorum' } });
    await publishing.assertQueue(queue + '.dead', { durable: true, arguments: { 'x-queue-type': 'quorum' } });
    for (const key of keys) await publishing.bindQueue(queue, exchange, key);
    if (queue === 'allocation') await publishing.bindQueue(queue, exchange, 'CandidatePhotoUpdated.v2');
    for (const [index, delay] of retryDelays.entries()) {
      await publishing.assertQueue(queue + '.retry.' + index, {
        durable: true, messageTtl: delay, deadLetterExchange: '', deadLetterRoutingKey: queue,
        arguments: { 'x-queue-type': 'quorum', 'x-dead-letter-strategy': 'at-least-once', 'x-overflow': 'reject-publish' },
      });
    }
  }

  const consuming = consumer && handle ? await connection.createChannel() : undefined;
  const active = new Set<Promise<void>>();
  let consumerTag: string | undefined;
  if (consuming && consumer && handle) {
    consuming.on('error', stopOnFailure);
    await consuming.prefetch(1);
    const consume = async (message: ConsumeMessage) => {
      let event: Event | null = null;
      const attempt = Number(message.properties.headers?.attempt ?? 0);
      try {
        event = parseEvent(JSON.parse(message.content.toString()));
        const valid = event;
        await transact(async tx => {
          const inserted = await tx.inbox.createMany({
            data: [{ consumer, eventId: valid.eventId, eventType: valid.eventType, producer: valid.producer,
              aggregateId: valid.aggregateId, correlationId: valid.correlationId }], skipDuplicates: true,
          });
          if (inserted.count) await handle(tx, valid);
        });
        consuming.ack(message);
      } catch (error) {
        const retry = event !== null && Number.isSafeInteger(attempt) && attempt >= 0 && attempt < retryDelays.length;
        const destination = retry ? consumer + '.retry.' + attempt : consumer + '.dead';
        log('event_processing_failed', { consumer, id: event?.eventId, type: event?.eventType, destination,
          error: error instanceof Error ? error.message : String(error) });
        try {
          await confirm(publishing, '', destination, message.content, event, attempt + 1);
          consuming.ack(message);
        } catch {
          consuming.nack(message, false, true);
          throw new Error('Failed to route retry');
        }
      }
    };
    const result = await consuming.consume(consumer, message => {
      if (!message) return;
      const work = consume(message).catch(stopOnFailure);
      active.add(work);
      void work.finally(() => active.delete(work));
    }, { noAck: false });
    consumerTag = result.consumerTag;
  }

  const pump = async () => {
    while (!closed && !failed) {
      try {
        const published = await transact(async tx => {
          const rows = await tx.$queryRaw<Array<{ id: string; envelope: unknown }>>`
            SELECT id, envelope FROM "Outbox" WHERE "publishedAt" IS NULL ORDER BY sequence LIMIT 1 FOR UPDATE SKIP LOCKED
          `;
          const row = rows[0];
          if (!row) return false;
          const event = parseEvent(row.envelope);
          await confirm(publishing, exchange, event.eventType + (event.schemaVersion === 2 ? '.v2' : ''), Buffer.from(JSON.stringify(event)), event);
          await tx.outbox.update({ where: { id: row.id }, data: { publishedAt: new Date() } });
          return true;
        });
        if (!published) await pause(200);
      } catch (error) {
        if (!closed) log('outbox_failed', { error: error instanceof Error ? error.name : 'Unknown' });
        if (!closed) await pause(1_000);
      }
    }
  };
  const pumping = pump();
  return {
    ready: () => !closed && !failed,
    close: async () => {
      closed = true;
      if (consuming && consumerTag && !failed) await consuming.cancel(consumerTag).catch(() => undefined);
      await Promise.allSettled([pumping, ...active]);
      await connection.close().catch(() => undefined);
    },
  };
}

export async function auditEvents() {
  return {
    inbox: await db.inbox.count(),
    pendingOutbox: await db.outbox.count({ where: { publishedAt: null } }),
    publishedOutbox: await db.outbox.count({ where: { publishedAt: { not: null } } }),
  };
}
