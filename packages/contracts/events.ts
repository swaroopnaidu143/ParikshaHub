import { z } from 'zod';

export const id = z.string().min(1).max(150);
export const dateTime = z.iso.datetime({ offset: true });
export const requirement = z.enum(['accessible', 'groundFloor', 'scribe']);
export const applicant = z.object({
  candidateId: z.uuid(),
  preferences: z.array(id).length(3).refine(values => new Set(values).size === values.length),
  requirements: z.array(requirement).max(3).refine(values => new Set(values).size === values.length),
  dob: z.iso.date(),
  submittedAt: dateTime,
});
export const seat = z.object({
  candidateId: z.uuid(), slotId: id, centre: id, shift: id,
  number: z.number().int().positive(), cardVersion: z.number().int().positive(), credential: z.uuid(),
});
export const mark = z.object({
  candidateId: z.uuid(), dob: z.iso.date(), sheetId: id, imageKey: id,
  keyVersion: z.number().int().positive(), rawQuarters: z.number().int(),
  wrong: z.number().int().nonnegative(), normalCents: z.number().int(),
  questionQuarters: z.array(z.number().int()).optional(),
});
export const snapshot = z.object({
  runId: z.uuid(), keyVersion: z.number().int().positive(), marks: z.array(mark),
  expected: z.number().int().nonnegative(), resolved: z.number().int().nonnegative(), candidates: z.array(z.uuid()),
}).refine(value => {
  const candidates = new Set(value.candidates);
  const scored = new Set(value.marks.map(mark => mark.candidateId));
  return value.expected === value.resolved && value.expected === candidates.size &&
    candidates.size === value.candidates.length && scored.size === value.marks.length &&
    value.marks.every(mark => candidates.has(mark.candidateId) && mark.keyVersion === value.keyVersion);
});
export const publication = z.object({
  revision: z.number().int().positive(), reason: z.string().min(1).max(500),
  candidates: z.array(z.uuid()),
});

export const payloads = {
  ApplicationSubmitted: applicant,
  CandidatePhotoUpdated: z.object({ candidateId: z.uuid(), key: id }),
  PaymentInitiated: z.object({ candidateId: z.uuid(), amount: z.literal(50000) }),
  PaymentConfirmed: applicant,
  FeeWaiverApproved: applicant,
  AllocationRequested: z.object({ requestedBy: z.uuid() }),
  SeatAllocated: seat.extend({ dob: z.iso.date() }),
  AdmitCardRevoked: z.object({ candidateId: z.uuid(), credential: z.uuid() }),
  CandidateRelocated: z.object({ candidateId: z.uuid(), revision: z.number().int().positive(), reason: z.string().min(1) }),
  SheetQuarantined: z.object({ sheetId: z.uuid(), candidateId: z.uuid() }),
  CentreCancelled: z.object({ centre: id }),
  AttendanceRecorded: z.object({ candidateId: z.uuid(), present: z.boolean() }),
  SheetUploaded: z.object({ candidateId: z.uuid(), sheetId: z.uuid(), imageKey: id }),
  AnswerKeyPublished: z.object({ keyVersion: z.number().int().positive() }),
  ObjectionSubmitted: z.object({ candidateId: z.uuid(), question: z.number().int().positive() }),
  RefundCompleted: z.object({ objectionId: z.uuid(), amount: z.literal(10000) }),
  ResultSnapshotPrepared: snapshot,
  ResultPublished: publication,
  ResultRevisionPublished: publication,
  DepartmentNotificationAcknowledged: z.object({
    revision: z.number().int().positive(), acknowledgementId: z.uuid(),
  }),
  NotificationDelivered: z.object({ candidateId: z.uuid(), revision: z.number().int().positive(), channel: z.enum(['sms','whatsapp']) }),
};

export type EventType = keyof typeof payloads;
export type Payload<T extends EventType> = z.input<typeof payloads[T]>;
const envelopeSchema = z.object({
  eventId: z.uuid(), eventType: z.enum(Object.keys(payloads) as [EventType, ...EventType[]]),
  schemaVersion: z.union([z.literal(1), z.literal(2)]), occurredAt: dateTime, producer: id, aggregateId: id,
  aggregateVersion: z.number().int().positive(), correlationId: id, causationId: z.uuid().nullable(),
  payload: z.unknown(),
});
export type Event = z.infer<typeof envelopeSchema>;

export function parseEvent(data: unknown): Event {
  const event = envelopeSchema.parse(data);
  if (event.schemaVersion === 2) {
    if (event.eventType !== 'CandidatePhotoUpdated') throw new Error('Unsupported version 2 event type');
    const photo = payloads.CandidatePhotoUpdated.extend({ contentRevision: z.number().int().positive() }).parse(event.payload);
    if (photo.contentRevision !== event.aggregateVersion) throw new Error('Photo revision mismatch');
    return { ...event, payload: photo };
  }
  return { ...event, payload: payloads[event.eventType].parse(event.payload) };
}
