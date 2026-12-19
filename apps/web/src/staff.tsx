import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { Role } from './api';
import { api, image } from './api';

type Field = { name: string; label: string; type?: 'number' | 'boolean' | 'date' | 'json' | 'file'; value?: string };
type Operation = { title: string; path: string; method: 'GET' | 'POST' | 'PUT'; fields?: Field[] };
const candidate = { name: 'candidateId', label: 'Candidate ID' };
const credential = { name: 'credential', label: 'Admit card credential' };
const reason = { name: 'reason', label: 'Reason' };
const make = (title: string, method: Operation['method'], path: string, fields?: Field[]): Operation => ({ title, method, path, fields });
const waiver = make('Approve fee waiver', 'POST', 'application/applications/:candidateId/waiver', [candidate, { name: 'evidence', label: 'Eligibility evidence reference' }]);
const key = make('Publish answer key', 'POST', 'examination/keys', [
  { name: 'papers', label: 'Answer key by shift', type: 'json', value: '{"Day 1 AM":[{"accepted":["A"]}]}' },
  { name: 'final', label: 'Final key', type: 'boolean' }, reason,
]);
const operations: Record<Exclude<Role, 'candidate'>, Operation[]> = {
  board: [
    make('List examination slots', 'GET', 'allocation/slots'),
    make('Create examination slot', 'POST', 'allocation/slots', [
      { name: 'id', label: 'Slot ID' }, { name: 'centre', label: 'Centre' }, { name: 'district', label: 'District' }, { name: 'shift', label: 'Shift' },
      { name: 'capacity', label: 'Capacity', type: 'number' }, { name: 'features', label: 'Accommodations', type: 'json', value: '[]' },
    ]),
    waiver, make('Run allocation', 'POST', 'allocation/allocate'),
    make('Check allocation job', 'GET', 'allocation/jobs/:job', [{ name: 'job', label: 'Job ID' }]),
    make('Cancel centre', 'POST', 'allocation/centres/cancel', [{ name: 'centre', label: 'Centre' }]),
    make('Resolve missing sheet', 'PUT', 'examination/missing/:candidateId', [candidate, reason]),
    key, make('Score final sheets', 'POST', 'examination/score'),
    make('Schedule publication', 'POST', 'results/schedule', [
      { name: 'runId', label: 'Scoring run ID' }, { name: 'publishAt', label: 'Publish at', type: 'date' },
      { name: 'vacancies', label: 'Vacancies', type: 'number' }, reason,
    ]),
    make('View published revisions', 'GET', 'results/revisions'),
  ],
  finance: [waiver, make('Reconcile exam payment', 'POST', 'application/payment/reconcile/:candidateId', [candidate])],
  scanner: [
    make('Record attendance', 'PUT', 'examination/attendance/:candidateId', [
      candidate, credential, { name: 'present', label: 'Present', type: 'boolean' }, { name: 'revision', label: 'Attendance revision', type: 'number', value: '1' },
    ]),
    make('Upload answer sheet', 'POST', 'examination/sheets', [
      candidate, credential, { name: 'image', label: 'Sheet image', type: 'file' },
      { name: 'answers', label: 'Scanner answer sequence', type: 'json', value: '["A",null]' }, { name: 'readable', label: 'Readable', type: 'boolean' },
    ]),
  ],
  expert: [key, make('Resolve paid objection', 'POST', 'examination/objections/:id/resolve', [
    { name: 'id', label: 'Objection ID' }, { name: 'upheld', label: 'Uphold and refund', type: 'boolean' }, reason,
  ])],
  reviewer: [
    make('List sheets awaiting review', 'GET', 'examination/review'),
    make('Review sheet', 'PUT', 'examination/sheets/:sheetId/review', [
      { name: 'sheetId', label: 'Sheet ID' }, { name: 'decision', label: 'Decision (accepted or rejected)' }, reason,
    ]),
  ],
  department: [
    make('View published revisions', 'GET', 'results/revisions'),
    make('View selected candidates', 'GET', 'results/revisions/:revision/selections', [{ name: 'revision', label: 'Revision' }]),
    make('View department dispatches', 'GET', 'notifications/departments'),
  ],
};
export const staffTitles: Record<Exclude<Role, 'candidate'>, string> = {
  board: 'Board administration', finance: 'Finance operations', scanner: 'Scanning hub',
  expert: 'Answer key and objections', reviewer: 'Sheet review', department: 'Recruiting department',
};

export function Staff({ role, token }: { role: Exclude<Role, 'candidate'>; token: string }) {
  const [index, setIndex] = useState(0);
  const options = operations[role];
  const active = options[index] ?? options[0];
  const operation = useMutation({
    mutationFn: async ({ action, form }: { action: Operation; form: FormData }) => {
      let path = action.path;
      const body: Record<string, unknown> = {};
      for (const field of action.fields ?? []) {
        const value = form.get(field.name);
        if (path.includes(':' + field.name)) { path = path.replace(':' + field.name, encodeURIComponent(String(value))); continue; }
        if (field.type === 'file' && value instanceof File) body[field.name] = await image(value);
        else if (field.type === 'boolean') body[field.name] = value === 'on';
        else if (field.type === 'number') body[field.name] = Number(value);
        else if (field.type === 'date') body[field.name] = new Date(String(value)).toISOString();
        else if (field.type === 'json') body[field.name] = JSON.parse(String(value));
        else body[field.name] = value;
      }
      return api(path, token, action.method, action.method === 'GET' ? undefined : body);
    },
  });
  return <>
    <section className="hero"><p className="board-name">Saptagiri State Recruitment Board</p><h1>{staffTitles[role]}</h1></section>
    <div className="staff-grid">
      <aside className="panel operations" aria-label="Operations">
        {options.map((option, number) => <button type="button" key={option.title} aria-pressed={index === number}
          onClick={() => { setIndex(number); operation.reset(); }}>{option.title}</button>)}
      </aside>
      {active && <article className="panel">
        <h2>{active.title}</h2>
        <form key={active.title} onSubmit={event => {
          event.preventDefault(); operation.mutate({ action: active, form: new FormData(event.currentTarget) });
        }}>
          {active.fields?.map(field => field.type === 'json'
            ? <label key={field.name}>{field.label}<textarea name={field.name} defaultValue={field.value} required /></label>
            : field.type === 'boolean'
              ? <label key={field.name} className="check"><input name={field.name} type="checkbox" />{field.label}</label>
              : <label key={field.name}>{field.label}<input name={field.name} type={field.type === 'date' ? 'datetime-local' : field.type ?? 'text'}
                accept={field.type === 'file' ? 'image/png,image/jpeg' : undefined} defaultValue={field.value} required /></label>)}
          <button disabled={operation.isPending}>{operation.isPending ? 'Working…' : active.method === 'GET' ? 'Load' : 'Submit'}</button>
        </form>
        {operation.error && <p role="alert" className="error">{operation.error.message}</p>}
        {operation.isSuccess && <pre aria-label="Operation result">{JSON.stringify(operation.data, null, 2)}</pre>}
      </article>}
    </div>
  </>;
}
