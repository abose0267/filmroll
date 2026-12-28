import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { Button, Field, PageHeader, TextInput, cx, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { displayNameError } from '@shared/validation';
import { GoogleButton } from './LandingPage';

type Mode = 'signin' | 'signup' | 'reset';
/** The page's text buttons: 44 px tall, so they're easy to hit. */
const LINK = 'inline-flex min-h-11 items-center rounded-full px-3 active:bg-paper-2';

export default function SignInPage() {
  const { user, loading, signInEmail, signUpEmail, resetPassword } = useAuth();
  const [params] = useSearchParams();
  const toast = useToast();
  const next = params.get('next') || sessionStorage.getItem('filmroll:next') || '/';
  // An invite link, signed out: most invitees are new, so the page starts on making an account.
  const invited = next.startsWith('/join/');
  const [mode, setMode] = useState<Mode>(invited ? 'signup' : 'signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loading && user) {
    sessionStorage.removeItem('filmroll:next');
    return <Navigate to={next.startsWith('/') ? next : '/'} replace />;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === 'signup') {
      const err = displayNameError(name);
      if (err) return setError(err);
    }
    setBusy(true);
    try {
      if (mode === 'signin') await signInEmail(email, password);
      else if (mode === 'signup') await signUpEmail(name, email, password);
      else {
        await resetPassword(email);
        toast('Check your inbox for a reset link.');
        setMode('signin');
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto min-h-full max-w-lg pb-safe">
      <PageHeader back="/" title={mode === 'reset' ? 'Reset password' : invited ? (mode === 'signup' ? 'You’re invited' : 'Sign in to join') : mode === 'signup' ? 'Create your account' : 'Welcome back'} />
      <div className="space-y-6 px-5 pt-2">
        {invited && mode === 'signup' && <p className="-mt-2 text-ink-soft">Make an account to join your friends’ roll. It takes a minute.</p>}
        {mode !== 'reset' && (
          <>
            <GoogleButton next={next} quiet={mode === 'signup'} />
            <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-widest text-ink-faint">
              <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
            </div>
          </>
        )}
        <form onSubmit={submit} className="space-y-4" noValidate>
          {mode === 'signup' && (
            <Field label="Your name">
              <TextInput value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="What friends call you" maxLength={40} />
            </Field>
          )}
          <Field label="Email">
            <TextInput type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" required />
          </Field>
          {mode !== 'reset' && (
            <Field label="Password" hint={mode === 'signup' ? 'At least 6 characters.' : undefined}>
              <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={6} />
            </Field>
          )}
          {error && <p className="text-sm text-[#B5443A]" role="alert">{error}</p>}
          <Button type="submit" size="lg" className="w-full" loading={busy}>
            {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          </Button>
        </form>
        <div className="flex flex-col items-center text-center text-sm">
          {mode === 'signin' && (
            <>
              <button className={cx(LINK, 'font-semibold text-coral-deep')} onClick={() => setMode('signup')}>New here? Create an account</button>
              <button className={cx(LINK, 'text-ink-soft')} onClick={() => setMode('reset')}>Forgot your password?</button>
            </>
          )}
          {mode !== 'signin' && <button className={cx(LINK, 'font-semibold text-coral-deep')} onClick={() => setMode('signin')}>I already have an account</button>}
        </div>
        <p className="text-center text-xs text-ink-faint"><Link to="/">What’s FilmRoll?</Link></p>
      </div>
    </div>
  );
}
