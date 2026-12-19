export type Question = { accepted: string[]; dropped: boolean };

export function rawScore(answers: (string | null)[], key: Question[]) {
  let rawQuarters = 0;
  let wrong = 0;
  for (const [index, question] of key.entries()) {
    const answer = answers[index];
    if (question.dropped || (answer !== null && answer !== undefined && question.accepted.includes(answer))) {
      rawQuarters += 4;
    } else if (answer !== null && answer !== undefined) {
      rawQuarters -= 1;
      wrong++;
    }
  }
  return { rawQuarters, wrong };
}

export function questionQuarters(answers: (string | null)[], key: Question[]) {
  return key.map((question, index) => {
    const answer = answers[index];
    if (question.dropped || (answer && question.accepted.includes(answer))) return 4;
    return answer ? -1 : 0;
  });
}

export function population(values: number[]) {
  let mean = 0;
  let m2 = 0;
  for (const [index, value] of values.entries()) {
    const delta = value - mean;
    mean += delta / (index + 1);
    m2 += delta * (value - mean);
  }
  return { mean, sd: values.length ? Math.sqrt(Math.max(0, m2 / values.length)) : 0 };
}

export function normaliseCents(rawQuarters: number, shift: ReturnType<typeof population>, overall: ReturnType<typeof population>) {
  const marks = shift.sd === 0 ? overall.mean : (rawQuarters - shift.mean) / shift.sd * overall.sd + overall.mean;
  const hundredths = marks * 25;
  const rounded = Math.round(Math.abs(hundredths) + Number.EPSILON * Math.max(1, Math.abs(hundredths)) * 4);
  return rounded === 0 ? 0 : Math.sign(hundredths) * rounded;
}

export function meritOrder<T extends { normalCents: number; wrong: number; dob: string; candidateId: string }>(marks: T[]) {
  return [...marks].sort((a, b) => b.normalCents - a.normalCents || a.wrong - b.wrong ||
    a.dob.localeCompare(b.dob, 'en') || a.candidateId.localeCompare(b.candidateId, 'en'));
}
