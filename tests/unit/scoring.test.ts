import { describe, expect, it } from 'vitest';
import { meritOrder, normaliseCents, population, rawScore } from '../../services/examination/scoring.js';

describe('versioned scoring rules', () => {
  it('scores multiple accepted answers, dropped questions, blanks and wrong answers in quarters', () => {
    const standard = { dropped: false, accepted: ['A'] };
    expect(rawScore(['B', null, null, 'C'], [
      { dropped: false, accepted: ['A', 'B'] }, standard, { dropped: true, accepted: [] }, standard,
    ])).toEqual({ rawQuarters: 7, wrong: 1 });
  });

  it('uses the overall mean for a constant shift and rounds midpoint away from zero', () => {
    expect(normaliseCents(4, population([4]), population([0, 4, 8]))).toBe(100);
    expect(normaliseCents(0, { mean: 0, sd: 0 }, { mean: -0.02, sd: 0 })).toBe(-1);
    expect(normaliseCents(0, { mean: 0, sd: 0 }, { mean: 0.02, sd: 0 })).toBe(1);
  });

  it('maps equal relative marks in different shifts to the same overall scale', () => {
    const overall = population([0, 4, 8, 12]);
    const morning = population([0, 4]);
    const afternoon = population([8, 12]);
    expect(normaliseCents(4, morning, overall)).toBe(262);
    expect(normaliseCents(12, afternoon, overall)).toBe(262);
    expect(normaliseCents(0, morning, overall)).toBe(38);
    expect(normaliseCents(8, afternoon, overall)).toBe(38);
  });

  it('uses the candidate ID to resolve identical marks, wrong answers and date of birth', () => {
    const marks = [
      { candidateId: 'd', dob: '1995-02-01', wrong: 1, normalCents: 900 },
      { candidateId: 'c', dob: '1995-01-01', wrong: 0, normalCents: 900 },
      { candidateId: 'a', dob: '1995-01-01', wrong: 0, normalCents: 900 },
      { candidateId: 'b', dob: '1994-01-01', wrong: 0, normalCents: 900 },
      { candidateId: 'e', dob: '1991-01-01', wrong: 0, normalCents: 800 },
    ];
    expect(meritOrder(marks).map(row => row.candidateId)).toEqual(['b', 'a', 'c', 'd', 'e']);
  });
});
