import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { Mail } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Button, buttonClass, cx, useToast } from '@/components/ui';
import { DisposableCamera } from '@/components/film';
import { errorMessage } from '@/lib/api';
import { TAGLINE } from '@shared/constants';

/** The secondary way in: on Landing and Sign in, email (Continue with email / Create account) is the one primary. */
export function GoogleButton({ next }: { next?: string }) {
  const { signInGoogle } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="lg"
      variant="secondary"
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
  ['Make a roll', 'Start a shared disposable camera with your friends.'],
  ['Capture life', 'Everyone adds moments, but the photos stay hidden.'],
  ['Develop together', 'Reveal everyone’s memories when the roll is ready.'],
];

/** Sideways phones (short landscape, the `[@media(orientation:landscape)_and_(max-height:500px)]` classes): art and title on the left, the ways in on the right. */
export default function LandingPage() {
  const reduce = useReducedMotion();
  return (
    <main className={cx('mx-auto flex min-h-full max-w-lg flex-col px-5 pb-safe pt-safe', '[@media(orientation:landscape)_and_(max-height:500px)]:max-w-3xl [@media(orientation:landscape)_and_(max-height:500px)]:flex-row [@media(orientation:landscape)_and_(max-height:500px)]:items-center [@media(orientation:landscape)_and_(max-height:500px)]:gap-10')}>
      <div className={cx('flex flex-1 flex-col items-center pt-8 text-center [@media(max-height:700px)]:pt-3', '[@media(orientation:landscape)_and_(max-height:500px)]:pt-0')}>
        <motion.div initial={reduce ? false : { y: 16, rotate: -5, opacity: 0 }} animate={{ y: 0, rotate: -3, opacity: 1 }} transition={{ type: 'spring', damping: 16 }}>
          <DisposableCamera preset="classic35" counter={false} width={200} className={cx('[@media(max-height:700px)]:w-[170px] [@media(max-height:700px)]:h-auto', '[@media(orientation:landscape)_and_(max-height:500px)]:w-[180px] [@media(orientation:landscape)_and_(max-height:500px)]:h-auto')} />
        </motion.div>
        <h1 className="mt-6 font-display text-hero [@media(max-height:700px)]:mt-4">FilmRoll</h1>
        <p className="mt-2 text-copy text-ink-soft">{TAGLINE}</p>
        <ol className={cx('mt-8 w-full divide-y divide-line overflow-hidden rounded-[14px] bg-cream text-left ring-1 ring-line [@media(max-height:700px)]:mt-5', '[@media(orientation:landscape)_and_(max-height:500px)]:hidden')}>
          {STEPS.map(([t, d], i) => (
            <li key={t} className="flex min-h-14 items-center gap-3 px-4 py-3 [@media(max-height:700px)]:min-h-12 [@media(max-height:700px)]:py-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-paper-2 font-mono text-sm text-ink" aria-hidden>{i + 1}</span>
              <span className="min-w-0">
                <span className="block text-label text-ink">{t}</span>
                <span className="block text-small text-ink-soft [@media(max-height:700px)]:hidden">{d}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className={cx('mt-8 space-y-2 pb-4 [@media(max-height:700px)]:mt-5', '[@media(orientation:landscape)_and_(max-height:500px)]:mt-0 [@media(orientation:landscape)_and_(max-height:500px)]:w-80 [@media(orientation:landscape)_and_(max-height:500px)]:shrink-0 [@media(orientation:landscape)_and_(max-height:500px)]:pb-0')}>
        <Link to="/signin?mode=email" className={cx(buttonClass('primary', 'lg'), 'w-full')}>
          <Mail className="size-5" strokeWidth={1.75} aria-hidden /> Continue with email
        </Link>
        <GoogleButton />
        <p className="px-4 pt-2 text-center text-caption text-ink-soft">Private, invite-only groups. No followers, no streaks.</p>
      </div>
    </main>
  );
}
