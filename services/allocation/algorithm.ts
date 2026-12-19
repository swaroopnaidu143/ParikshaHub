export type Requirement = 'accessible' | 'groundFloor' | 'scribe';
export type Applicant = {
  candidateId: string; dob: string; submittedAt: string; preferences: string[]; requirements: Requirement[];
};
export type CandidateSlot = { id: string; district: string; capacity: number; features: Requirement[]; occupied: number[] };

export function planSeats(applicants: Applicant[], slots: CandidateSlot[]) {
  const ordered = [...applicants].sort((a, b) =>
    Date.parse(a.submittedAt) - Date.parse(b.submittedAt) || a.candidateId.localeCompare(b.candidateId, 'en'));
  const remaining = slots.map(slot => {
    const occupied = new Set(slot.occupied);
    return { ...slot, next: 1, occupied };
  }).sort((a, b) => a.features.length - b.features.length || a.id.localeCompare(b.id, 'en'));
  const districts = new Map<string, typeof remaining>();
  for (const slot of remaining) {
    const group = districts.get(slot.district) ?? [];
    group.push(slot);
    districts.set(slot.district, group);
  }
  return ordered.map(candidate => {
    for (const district of candidate.preferences) {
      for (const slot of districts.get(district) ?? []) {
        if (!candidate.requirements.every(feature => slot.features.includes(feature))) continue;
        while (slot.occupied.has(slot.next)) slot.next++;
        if (slot.next > slot.capacity) continue;
        const number = slot.next++;
        return { candidate, slotId: slot.id, number };
      }
    }
    return { candidate, slotId: null, number: null };
  });
}
