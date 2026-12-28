import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { Mail } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Button, cx, useToast } from '@/components/ui';
import { DisposableCamera } from '@/components/film';
import { errorMessage } from '@/lib/api';
import { TAGLINE } from '@shared/constants';

export function GoogleButton({ next, quiet }: { next?: string; quiet?: boolean }) {
  const { signInGoogle } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="lg"
      // on the email sign-up screen Create account is the one primary
      variant={quiet ? 'secondary' : 'dark'}
      className="w-full"
      loading={busy}
      icon={<GoogleMark />}
      onClick={async () => {
        setBusy(true);
        try {
          if (next) sessionStorage.setItem('filmroll:next', next);
          await signInGoogle();
        } catch (e) {
          toast(errorMessage(e), 'error');
        } finally {
          setBusy(false);
        }
      }}
    >
      Continue with Google
    </Button>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

const STEPS = [
  ['Make a roll.', 'Start a shared disposable camera with your friends.'],
  ['Capture life.', 'Everyone adds moments, but the photos stay hidden.'],
  ['Develop together.', 'Reveal everyone’s memories when the roll is ready.'],
];

export default function LandingPage() {
  const reduce = useReducedMotion();
  // on a short phone it all tightens, so the first way in is in view without scrolling
  const short = typeof matchMedia !== 'undefined' && matchMedia('(max-height: 719px)').matches;
  return (
    <main className="mx-auto flex min-h-full max-w-lg flex-col px-6 pb-safe pt-safe">
      <div className={cx('flex flex-1 flex-col items-center justify-center text-center', short ? 'gap-5 py-3' : 'gap-8 py-8')}>
        <motion.div initial={reduce ? false : { y: 24, rotate: -6, opacity: 0 }} animate={{ y: 0, rotate: -3, opacity: 1 }} transition={{ type: 'spring', damping: 14 }}>
          <DisposableCamera preset="warmVintage" remaining={24} width={short ? 190 : 250} />
        </motion.div>
        <div className="space-y-3">
          <h1 className="font-display text-5xl font-semibold tracking-tight">FilmRoll</h1>
          <p className="font-display text-xl text-ink-soft">{TAGLINE}</p>
        </div>
        <ol className="w-full space-y-2 text-left">
          {STEPS.map(([t, d], i) => (
            <li key={t} className={cx('flex gap-3 rounded-2xl bg-cream/70 px-4 ring-1 ring-line/60', short ? 'py-2' : 'py-3')}>
              <span className="font-mono text-sm text-coral-deep">0{i + 1}</span>
              <span>
                <span className="font-semibold">{t}</span> <span className="text-ink-soft">{d}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className="space-y-3 pb-4">
        <GoogleButton />
        <Link to="/signin?mode=email" className="flex h-14 items-center justify-center gap-2 rounded-full bg-cream font-semibold ring-1 ring-line active:bg-paper-2">
          <Mail className="size-5" /> Continue with email
        </Link>
        <p className="px-4 text-center text-xs text-ink-soft">Private, invite-only groups. No followers, no streaks, no feeds.</p>
      </div>
    </main>
  );
}
