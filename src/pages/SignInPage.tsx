import { useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { Button, Field, PageHeader, TextInput, cx, useToast } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { displayNameError } from '@shared/validation';
import { GoogleButton } from './LandingPage';

type Mode = 'signin' | 'signup' | 'reset';
/** The page's text buttons: 44 px tall, so they're easy to hit. */
const LINK = 'inline-flex min-h-11 items-center rounded-full px-4 text-label active:bg-paper-2';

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
      <div className="px-5 pb-6">
        {invited && mode === 'signup' && <p className="text-body text-ink-soft">Make an account to join your friends’ roll. It takes a minute.</p>}
        {mode !== 'reset' && (
          <div className={cx('space-y-5', invited && mode === 'signup' ? 'mt-6' : 'mt-2')}>
            <GoogleButton next={next} />
            <div className="flex items-center gap-3 text-caption text-ink-faint" aria-hidden>
              <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
            </div>
          </div>
        )}
        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          {mode === 'signup' && (
            <Field label="Your name">
              <TextInput value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="What friends call you" maxLength={40} />
            </Field>
          )}
          <Field label="Email">
            <TextInput type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" required aria-invalid={!!error || undefined} />
          </Field>
          {mode !== 'reset' && (
            <Field label="Password" hint={mode === 'signup' ? 'At least 6 characters.' : undefined}>
              <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required minLength={6} aria-invalid={!!error || undefined} />
            </Field>
          )}
          {error && (
            <p className="flex items-start gap-1.5 text-small text-danger" role="alert">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
            </p>
          )}
          <div className="pt-2">
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
            </Button>
          </div>
        </form>
        <div className="mt-4 flex flex-col items-center text-center">
          {mode === 'signin' && (
            <>
              <button className={cx(LINK, 'text-terra')} onClick={() => setMode('signup')}>New here? Create an account</button>
              <button className={cx(LINK, 'font-medium text-ink-soft')} onClick={() => setMode('reset')}>Forgot your password?</button>
            </>
          )}
          {mode !== 'signin' && <button className={cx(LINK, 'text-terra')} onClick={() => setMode('signin')}>I already have an account</button>}
          <Link to="/" className={cx(LINK, 'font-medium text-ink-soft')}>What’s FilmRoll?</Link>
        </div>
      </div>
    </div>
  );
}
