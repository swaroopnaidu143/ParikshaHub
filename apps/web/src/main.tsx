import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { api, type Session } from './api';
import { Candidate } from './candidate';
import { Staff } from './staff';
import './style.css';

const query = new QueryClient({ defaultOptions: { queries: { staleTime: 1500, retry: false } } });

function Login({ onLogin }: { onLogin: (session: Session) => void }) {
  const [register, setRegister] = useState(false);
  const auth = useMutation({
    mutationFn: async (data: FormData) => {
      const input = { email: data.get('email'), password: data.get('password') };
      if (register) await api('application/register', undefined, 'POST', input);
      return api<Session>('application/login', undefined, 'POST', input);
    },
    onSuccess: onLogin,
  });
  return <div className="welcome">
    <section className="hero">
      <p className="board-name">Saptagiri State Recruitment Board</p>
      <h1>Recruitment examinations</h1>
      <p>Apply for an examination, download your admit card, and see your results when the board publishes them.</p>
    </section>
    <article className="panel">
      <h2>{register ? 'Create a candidate account' : 'Sign in'}</h2>
      <form onSubmit={event => { event.preventDefault(); auth.mutate(new FormData(event.currentTarget)); }}>
        <label>Email address<input type="email" name="email" autoComplete="username" required /></label>
        <label>Password<input type="password" name="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={10} required /></label>
        {auth.error && <p role="alert" className="error">{auth.error.message}</p>}
        <button disabled={auth.isPending}>{auth.isPending ? 'Signing in…' : register ? 'Create account' : 'Sign in'}</button>
      </form>
      <button className="text" onClick={() => { setRegister(!register); auth.reset(); }}>{register ? 'Use an existing account' : 'Register as a candidate'}</button>
    </article>
  </div>;
}

function Verify() {
  const { kind, credential } = useParams();
  const result = useQuery({
    queryKey: ['verify', kind, credential],
    queryFn: () => api<{ valid: boolean; centre?: string; shift?: string; number?: number; rank?: number }>(
      (kind === 'card' ? 'allocation/cards' : 'results/selections') + '/verify/' + credential,
    ),
  });
  return <article className="panel verify">
    <h1>{kind === 'card' ? 'Admit card verification' : 'Selection verification'}</h1>
    {result.isPending && <p>Checking with the board…</p>}
    {result.error && <p role="alert" className="error">{result.error.message}</p>}
    {result.data && <>
      <p role="status" className="success">Valid</p>
      <p>{result.data.centre ? [result.data.centre, result.data.shift, 'Seat ' + result.data.number].join(' · ') : 'Merit rank ' + result.data.rank}</p>
    </>}
    <Link to="/">Return to portal</Link>
  </article>;
}

function App() {
  const [session, setSession] = useState<Session | null>(() => {
    try { return JSON.parse(sessionStorage.getItem('pariksha-session') ?? 'null'); }
    catch { return null; }
  });
  function login(next: Session) {
    sessionStorage.setItem('pariksha-session', JSON.stringify(next));
    setSession(next);
  }
  function logout() {
    if (session) void api('application/logout', session.token, 'POST').catch(() => undefined);
    sessionStorage.removeItem('pariksha-session');
    query.clear();
    setSession(null);
  }
  return <div className="site">
    <header className="masthead"><div className="frame top"><Link className="brand" to="/"><span className="seal" aria-hidden="true">P</span>ParikshaHub</Link>
      {session && <button className="signout" onClick={logout}>Sign out</button>}
    </div></header>
    {session?.user.role === 'candidate' && <nav className="frame portal-nav" aria-label="Candidate portal">
      <a href="/#application">Application</a><a href="/#admit-card">Admit card</a><a href="/#results">Results</a>
    </nav>}
    <main className="frame" id="main">
      <Routes>
        <Route path="/verify/:kind/:credential" element={<Verify />} />
        <Route path="/" element={session ? session.user.role === 'candidate'
          ? <Candidate token={session.token} /> : <Staff key={session.user.role} role={session.user.role} token={session.token} /> : <Login onLogin={login} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </main>
    <footer><div className="frame">Saptagiri State Recruitment Board</div></footer>
  </div>;
}

const mount = document.getElementById('root');
if (!mount) throw new Error('Missing portal root');
createRoot(mount).render(<QueryClientProvider client={query}><BrowserRouter><App /></BrowserRouter></QueryClientProvider>);
