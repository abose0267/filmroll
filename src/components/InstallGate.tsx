import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, Copy, Download, PlusSquare, Share } from 'lucide-react';
import { Button } from './ui';
import { platform, skipInstall, useInstallPrompt } from '@/lib/install';
import { normalizeInviteCode } from '@shared/validation';

export const PENDING_INVITE_KEY = 'filmroll:pending-invite';

/** Invite code from a /join/CODE link, so it survives the trip to the home screen. */
function inviteFromPath(): string | null {
  const m = location.pathname.match(/\/join\/([^/?#]+)/);
  return m ? normalizeInviteCode(decodeURIComponent(m[1])) : null;
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex min-h-14 items-center gap-3 px-4 py-3 text-left">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink font-mono text-sm text-cream" aria-hidden>{n}</span>
      <span className="min-w-0 text-copy leading-snug text-ink">{children}</span>
    </li>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return <span className="mx-0.5 inline-flex items-center gap-1 rounded-lg bg-paper-2 px-2 py-1 align-middle text-[13px] font-semibold leading-none text-ink [&>svg]:size-3.5">{children}</span>;
}

const STEPS_CLASS = 'w-full divide-y divide-line overflow-hidden rounded-[14px] bg-cream ring-1 ring-line';

/**
 * Shown on phones, in the browser, before signing up: FilmRoll asks to be
 * added to the home screen first so the account lives in the installed app.
 */
export default function InstallGate({ onSkip }: { onSkip: () => void }) {
  const reduce = useReducedMotion();
  const os = platform();
  const { canPrompt, installed, prompt } = useInstallPrompt();
  const [invite] = useState(inviteFromPath);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Android shares storage with the installed app, so the invite is picked up there automatically.
    if (invite) {
      try {
        localStorage.setItem(PENDING_INVITE_KEY, invite);
      } catch {
        /* ignore */
      }
    }
  }, [invite]);

  const copy = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(true);
    } catch {
      /* the code is on screen anyway */
    }
  };

  return (
    <main className="mx-auto flex min-h-full max-w-lg flex-col px-5 pb-safe pt-safe" aria-labelledby="install-title">
      <div className="flex flex-1 flex-col items-center justify-center py-6 text-center [@media(max-height:700px)]:py-3">
        <motion.img
          src={`${import.meta.env.BASE_URL}icons/icon-192.png`}
          alt=""
          className="size-[72px] rounded-[16px] ring-1 ring-black/6 [@media(orientation:landscape)_and_(max-height:500px)]:hidden"
          initial={reduce ? false : { scale: 0.85, rotate: -6, opacity: 0 }}
          animate={{ scale: 1, rotate: 0, opacity: 1 }}
          transition={{ type: 'spring', damping: 16 }}
        />
        <h1 id="install-title" className="mt-6 font-display text-title [@media(max-height:700px)]:mt-4 [@media(orientation:landscape)_and_(max-height:500px)]:mt-0">Put FilmRoll on your home screen</h1>
        <p className="mt-2 text-copy text-ink-soft">It’s a camera — keep it one tap away. Installed, it opens full-screen and can tell you when your film develops.</p>

        {invite && (
          <div className="mt-6 w-full rounded-[22px] bg-cream p-5 ring-1 ring-line">
            <p className="text-small text-ink-soft">You’ve been invited! After installing, join with this code:</p>
            <button onClick={copy} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-paper-2 px-5 font-mono text-xl tracking-widest text-ink active:scale-[0.97]" aria-label={`Copy invite code ${invite}`}>
              {invite} {copied ? <Check className="size-5 text-ok" aria-hidden /> : <Copy className="size-5 text-ink-faint" aria-hidden />}
            </button>
          </div>
        )}

        <div className="mt-6 w-full [@media(max-height:700px)]:mt-4">
          {installed ? (
            <p className="rounded-[14px] bg-cream px-4 py-3 text-label ring-1 ring-line">Installed! Open FilmRoll from your home screen.</p>
          ) : canPrompt ? (
            <Button size="lg" className="w-full" icon={<Download className="size-5" />} onClick={() => void prompt()}>Install FilmRoll</Button>
          ) : os === 'in-app' ? (
            <ol className={STEPS_CLASS}>
              <Step n={1}>Tap <Key>•••</Key> in this app’s corner</Step>
              <Step n={2}>Choose <Key>Open in browser</Key> (Safari on iPhone)</Step>
              <Step n={3}>Then add FilmRoll to your home screen from there</Step>
            </ol>
          ) : os === 'android' ? (
            <ol className={STEPS_CLASS}>
              <Step n={1}>Tap <Key>⋮</Key> in your browser’s menu</Step>
              <Step n={2}>Choose <Key>Install app</Key> or <Key>Add to Home screen</Key></Step>
              <Step n={3}>Open FilmRoll from your home screen</Step>
            </ol>
          ) : (
            <ol className={STEPS_CLASS}>
              <Step n={1}>Tap <Key><Share aria-hidden /> Share</Key> — on newer iPhones it’s inside <Key>•••</Key> next to the address bar</Step>
              <Step n={2}>Scroll and tap <Key><PlusSquare aria-hidden /> Add to Home Screen</Key></Step>
              <Step n={3}>Open FilmRoll from your home screen</Step>
            </ol>
          )}
        </div>
      </div>

      <div className="pb-4 text-center">
        <Button
          variant="ghost"
          onClick={() => {
            skipInstall();
            onSkip();
          }}
        >
          Use it in the browser instead
        </Button>
      </div>
    </main>
  );
}
