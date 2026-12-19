import fc from 'fast-check';
import { expect, it } from 'vitest';
import { planSeats, type Applicant } from '../../services/allocation/algorithm.js';

it('preserves occupancy and identity while applicants arrive, leave, and allocation repeats', () => {
  const action = fc.record({ candidate:fc.integer({min:1,max:20}), action:fc.constantFrom('join','leave','rerun') });
  fc.assert(fc.property(fc.array(action,{minLength:12,maxLength:100}), actions => {
    const applicants = new Map<string, Applicant>();
    const active = new Map<string, {slotId:string; number:number}>();
    const roster = [
      { id:'a', district:'A',capacity:5,features:['accessible'] as ('accessible')[] },
      { id:'b', district:'B',capacity:4,features:[] },
    ];
    for (let index = 0; index < actions.length; index++) {
      const change = actions[index]!;
      const candidateId = String(change.candidate);
      if (change.action === 'leave') { applicants.delete(candidateId); active.delete(candidateId); }
      if (change.action === 'join' && !applicants.has(candidateId)) {
        applicants.set(candidateId, {
          candidateId, preferences:['A','B','C'], requirements:change.candidate % 2 ? ['accessible'] : [],
          dob:'2000-01-01', submittedAt:new Date(1_700_000_000_000+index).toISOString(),
        });
      }
      const unassigned = [...applicants.values()].filter(entry => !active.has(entry.candidateId));
      const slots = roster.map(slot => ({ ...slot, occupied:[...active.values()].filter(seat => seat.slotId === slot.id).map(seat => seat.number) }));
      const next = planSeats(unassigned,slots);
      expect(planSeats([...unassigned].reverse(),[...slots].reverse())).toEqual(next);
      for (const row of next) if (row.slotId !== null && row.number !== null) {
        expect(active.has(row.candidate.candidateId)).toBe(false);
        active.set(row.candidate.candidateId,{slotId:row.slotId,number:row.number});
      }
      for (const slot of roster) {
        const used = [...active.values()].filter(seat => seat.slotId === slot.id);
        expect(used.length).toBeLessThanOrEqual(slot.capacity);
        expect(new Set(used.map(seat => seat.number)).size).toBe(used.length);
      }
    }
  }), {seed:20261220,numRuns:65});
});
