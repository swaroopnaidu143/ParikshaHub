import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { parseEvent } from '../../packages/contracts/events.js';
import { meritOrder, normaliseCents, population, questionQuarters } from '../../services/examination/scoring.js';
import { validScanImage } from '../../services/examination/scan-image.js';

it('validates old and new photo envelopes and rejects incompatible revisions', () => {
  const candidateId = randomUUID();
  const envelope = { eventId:randomUUID(), eventType:'CandidatePhotoUpdated', occurredAt:new Date().toISOString(),
    producer:'application', aggregateId:candidateId, aggregateVersion:2, correlationId:randomUUID(), causationId:null };
  const photo = { candidateId, key:'photos/fixture' };
  expect(parseEvent({ ...envelope, schemaVersion:1, payload:photo }).payload).toEqual(photo);
  expect(parseEvent({ ...envelope, schemaVersion:2, payload:{ ...photo, contentRevision:2 } }).schemaVersion).toBe(2);
  expect(() => parseEvent({ ...envelope, schemaVersion:2, payload:{ ...photo, contentRevision:1 } })).toThrow();
});

it('detects invalid PNG contents beyond their initial signature', () => {
  const png = Buffer.from('89504e470d0a1a0a' + '00'.repeat(48), 'hex');
  expect(validScanImage(png,'image/png')).toBe(false);
});

it('explains three changed marks independently of a dropped question', () => {
  const original = [{ accepted:['A'], dropped:false }, { accepted:['B'], dropped:false }, { accepted:['C'], dropped:false }, { accepted:['D'], dropped:false }];
  const revised = [{ accepted:['B'], dropped:false }, { accepted:['C'], dropped:false }, { accepted:['D'], dropped:false }, { accepted:[], dropped:true }];
  expect(questionQuarters(['A','B','C',null],original)).toEqual([4,4,4,0]);
  expect(questionQuarters(['A','B','C',null],revised)).toEqual([-1,-1,-1,4]);
});

it('changes ranks under shift normalisation while preserving deterministic tied ranks', () => {
  const scores = [[12,16],[0,4]];
  const overall = population(scores.flat());
  const rows = scores.flatMap((shift,i) => shift.map((value,j) => ({
    candidateId: String(i)+String(j), dob:'1998-05-17',wrong:0, normalCents:normaliseCents(value,population(shift),overall),
  })));
  expect(meritOrder(rows).map(row => row.candidateId)).toEqual(['01','11','00','10']);
});
