import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, image } from './api';

type Application = { candidateId: string; fee: string; preferences: string[]; dob: string; requirements: string[]; waiverRequested: boolean };
type Card = { status: string; centre?: string; shift?: string; number?: number; credential?: string; verificationCredential?: string; cardVersion?: number };
type Result = { release: { revision: number; reason: string }; result: { rank: number; normalCents: number; wrong: number; selection: string | null; explanation?: { priorRevision: number; rawDeltaQuarters: number; normalisedDeltaCents: number; rankDelta: number; questionChanges: { question: number; before: number; after: number }[] } } | null };
const districts = ['North', 'Central', 'South'];

export function Candidate({ token }: { token: string }) {
  const cache = useQueryClient();
  const application = useQuery({ queryKey: ['application', token], queryFn: () => api<Application | null>('application/applications/me', token) });
  const card = useQuery({ queryKey: ['card', token], queryFn: () => api<Card>('allocation/cards/me', token), refetchInterval: 5000 });
  const history = useQuery({ queryKey: ['history', token], queryFn: () => api<Result[]>('results/me/history', token), refetchInterval: 5000 });
  const payment = useQuery({ queryKey: ['payment', token], queryFn: () => api<{ status: string }>('application/payment', token) });
  const request = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => action(),
    onSuccess: () => cache.invalidateQueries(),
  });
  const download = useMutation({ mutationFn: async () => {
    const response = await fetch('/api/allocation/cards/me/pdf', { headers: { Authorization: 'Bearer ' + token } });
    if (!response.ok) throw new Error('The current admit card could not be downloaded.');
    const href = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = href;
    link.download = 'admit-card-v' + card.data?.cardVersion + '.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  } });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    request.mutate(() => api('application/applications', token, 'POST', {
      dob: fields.get('dob'), preferences: fields.getAll('district'), requirements: fields.getAll('requirement'),
      waiverRequested: fields.get('waiver') === 'on',
    }));
  }
  const current = history.data?.at(-1);
  return <>
    <section className="hero">
      <p className="board-name">Saptagiri State Recruitment Board</p>
      <h1>Candidate portal</h1>
      <p>Submit your application, check your examination assignment, and view published results.</p>
    </section>
    <div className="cards">
      <article className="panel" id="application">
        <h2>Application</h2>
        {application.isPending && <p>Loading your application…</p>}
        {application.error && <p role="alert">{application.error.message}</p>}
        {application.data === null && <form onSubmit={submit}>
          <label>Date of birth<input type="date" name="dob" required /></label>
          <fieldset><legend>District preferences</legend>
            {districts.map((district, index) => <label key={district}>Preference {index + 1}
              <select name="district" defaultValue={district}>{districts.map(option => <option key={option}>{option}</option>)}</select>
            </label>)}
          </fieldset>
          <fieldset><legend>Accommodations</legend>
            {[['accessible','Accessible room'], ['groundFloor','Ground-floor room'], ['scribe','Scribe']].map(([value, label]) =>
              <label className="check" key={value}><input type="checkbox" name="requirement" value={value} />{label}</label>)}
          </fieldset>
          <label className="check"><input type="checkbox" name="waiver" />Request a fee waiver</label>
          <button disabled={request.isPending}>Submit application</button>
        </form>}
        {application.data && <>
          <dl><dt>Status</dt><dd>Submitted</dd><dt>District preferences</dt><dd>{application.data.preferences.join(' → ')}</dd>
            <dt>Examination fee</dt><dd>{application.data.fee === 'paid' ? 'Paid' : application.data.fee === 'waived' ? 'Waived' : application.data.waiverRequested ? 'Waiver requested' : '₹500 due'}</dd></dl>
          {application.data.fee === 'unpaid' && <div className="actions">
            <button disabled={request.isPending} onClick={() => request.mutate(() => api('application/payment', token, 'POST'))}>Pay ₹500</button>
            {payment.data && payment.data.status !== 'not-started' && <button className="secondary" onClick={() => request.mutate(() => api('application/payment/reconcile/' + application.data?.candidateId, token, 'POST'))}>Refresh payment</button>}
          </div>}
          <form className="photo" onSubmit={event => {
            event.preventDefault();
            const file = new FormData(event.currentTarget).get('photo');
            if (file instanceof File && file.size) request.mutate(async () => api('application/photos', token, 'POST', await image(file)));
          }}>
            <label>Candidate photograph<input name="photo" type="file" accept="image/png,image/jpeg" required /></label>
            <button className="secondary" disabled={request.isPending}>Upload photograph</button>
          </form>
        </>}
        {request.error && <p role="alert" className="error">{request.error.message}</p>}
        {request.isSuccess && <p role="status" className="success">Your update was saved.</p>}
      </article>
      <div className="stack">
        <article className="panel" id="admit-card">
          <h2>Admit card</h2>
          {card.data?.status === 'active' ? <>
            <dl><dt>Centre</dt><dd>{card.data.centre}</dd><dt>Shift</dt><dd>{card.data.shift}</dd><dt>Seat</dt><dd>{card.data.number}</dd></dl>
            <img className="qr" width="120" height="120" src={'/credential-code/card/' + (card.data.verificationCredential ?? card.data.credential)} alt="Admit card verification QR code" />
            <Link to={'/verify/card/' + (card.data.verificationCredential ?? card.data.credential)}>Verify admit card</Link>
            <button className="secondary print" disabled={download.isPending} onClick={() => download.mutate()}>Download PDF</button>
            {download.error && <p role="alert" className="error">{download.error.message}</p>}
          </> : <p>{card.data?.status === 'waitlisted' ? 'Waitlisted. There is currently no compatible seat in your preferred districts.' : card.error ? card.error.message : 'Your examination assignment is pending.'}</p>}
        </article>
        <article className="panel" id="results">
          <h2>Results</h2>
          {current ? <>
            <p>Revision {current.release.revision} · {current.release.reason}</p>
            {current.result ? <>
              <dl><dt>Normalised marks</dt><dd>{(current.result.normalCents / 100).toFixed(2)}</dd><dt>Merit rank</dt><dd>{current.result.rank}</dd>
                <dt>Wrong answers</dt><dd>{current.result.wrong}</dd></dl>
              {current.result.explanation && <details>
                <summary>Changes since revision {current.result.explanation.priorRevision}</summary>
                <p>Raw score change {current.result.explanation.rawDeltaQuarters / 4}. Normalised score change {(current.result.explanation.normalisedDeltaCents / 100).toFixed(2)}.</p>
                {current.result.explanation.questionChanges.map(change =>
                  <p key={change.question}>Question {change.question}: {change.before / 4} to {change.after / 4} marks</p>)}
              </details>}
              {current.result.selection && <>
                <img className="qr" width="120" height="120" src={'/credential-code/selection/' + current.result.selection} alt="Selection verification QR code" />
                <Link to={'/verify/selection/' + current.result.selection}>Verify selection</Link>
              </>}
            </> : <p>No scored result in this revision.</p>}
            {(history.data?.length ?? 0) > 1 && <details><summary>Revision history</summary>
              <ul>{history.data?.map(row => <li key={row.release.revision}>Revision {row.release.revision} · {row.release.reason}</li>)}</ul>
            </details>}
          </> : <p>{history.error?.message ?? 'The board has not published results yet.'}</p>}
        </article>
        {application.data && <Objection token={token} />}
      </div>
    </div>
    </>;
}

function Objection({ token }: { token: string }) {
  const key = useQuery({ queryKey: ['key', token], queryFn: () => api<{ version: number; final: boolean }>('examination/keys/current', token), retry: false });
  const objection = useMutation({
    mutationFn: async (fields: FormData) => {
      const row = await api<{ id: string }>('examination/objections', token, 'POST', {
        question: Number(fields.get('question')), reason: fields.get('reason'),
      });
      return api('examination/objections/' + row.id + '/pay', token, 'POST');
    },
  });
  if (!key.data) return null;
  return <article className="panel">
    <h2>Answer key</h2><p>Version {key.data.version} · {key.data.final ? 'Final' : 'Open for objections'}</p>
    {!key.data.final && <form onSubmit={event => { event.preventDefault(); objection.mutate(new FormData(event.currentTarget)); }}>
      <label>Question number<input type="number" name="question" min="1" max="150" required /></label>
      <label>Reason<textarea name="reason" minLength={3} required /></label>
      <button disabled={objection.isPending}>Submit objection and pay ₹100</button>
      {objection.error && <p role="alert" className="error">{objection.error.message}</p>}
      {objection.isSuccess && <p role="status" className="success">Paid objection submitted.</p>}
    </form>}
  </article>;
}
