import fc from 'fast-check';
import { expect, it } from 'vitest';
import { planSeats, type Applicant, type CandidateSlot, type Requirement } from '../../services/allocation/algorithm.js';

it('preserves capacity, hard accommodations and deterministic results under input permutations', () => {
  const requirements: Requirement[] = ['accessible', 'groundFloor', 'scribe'];
  const districts = ['North', 'Central', 'South'];
  fc.assert(fc.property(
    fc.array(fc.record({ preferences: fc.shuffledSubarray(districts, { minLength: 3, maxLength: 3 }), requirements: fc.subarray(requirements) }), { maxLength: 45 }),
    fc.array(fc.record({ district: fc.constantFrom(...districts), capacity: fc.integer({ min: 1, max: 10 }), features: fc.subarray(requirements) }), { maxLength: 16 }),
    (inputs, centres) => {
      const applicants: Applicant[] = inputs.map((entry, index) => ({
        ...entry, candidateId: String(index).padStart(3, '0'), submittedAt: new Date(1760000000000 + index * 500).toISOString(), dob: '1999-01-01',
      }));
      const slots: CandidateSlot[] = centres.map((entry, index) => ({ ...entry, id: String(index), occupied: [1] }));
      const plan = planSeats(applicants, slots);
      expect(planSeats([...applicants].reverse(), [...slots].reverse())).toEqual(plan);
      const positions = new Set<string>();
      for (const row of plan) {
        if (row.slotId === null) continue;
        const slot = slots.find(value => value.id === row.slotId);
        expect(slot).toBeDefined();
        expect(row.number).toBeGreaterThan(1);
        expect(row.number).toBeLessThanOrEqual(slot?.capacity ?? 0);
        expect(row.candidate.preferences).toContain(slot?.district);
        expect(row.candidate.requirements.every(feature => slot?.features.includes(feature))).toBe(true);
        const position = row.slotId + ':' + row.number;
        expect(positions.has(position)).toBe(false);
        positions.add(position);
      }
    },
  ), { seed: 20261219, numRuns: 300 });
});
