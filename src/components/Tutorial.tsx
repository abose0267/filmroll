import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronLeft } from 'lucide-react';
import { Button, cx } from './ui';
import { DisposableCamera, FilmCanister, FilmStrip, RollProgress } from './film';

interface Step {
  title: string;
  body: ReactNode;
  art: ReactNode;
}

function UndevelopedFrame({ n }: { n: number }) {
  return (
    <div className="relative grid aspect-[3/4] w-28 place-items-center rounded-md bg-gradient-to-br from-[#4a2a1a] to-[#1a100b] shadow-print">
      <div className="sprockets-rect absolute inset-x-1.5 top-1 h-2 opacity-60" />
      <div className="sprockets-rect absolute inset-x-1.5 bottom-1 h-2 opacity-60" />
      <div className="text-center">
        <div className="font-mono text-2xl text-amber/80">{String(n).padStart(2, '0')}</div>
        <div className="font-mono text-[8px] uppercase tracking-[0.2em] text-amber/60">undeveloped</div>
      </div>
    </div>
  );
}

function WheelArt() {
  return (
    <div className="flex items-center gap-6">
      <span className="grid size-[76px] place-items-center rounded-full bg-cream/15 ring-4 ring-cream/80">
        <span className="size-[58px] rounded-full bg-coral" />
      </span>
      <div className="relative">
        <div className="h-14 w-24 rounded-xl ring-1 ring-black/60" style={{ backgroundColor: '#1d1b1a', backgroundImage: 'repeating-linear-gradient(90deg, #3b3734 0 3px, #121110 3px 7px)' }} />
        <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-caption text-amber">wind ⟲</span>
      </div>
    </div>
  );
}

const STEPS: Step[] = [
  {
    title: 'Welcome to FilmRoll',
    body: 'A shared disposable camera for friends who live apart. Everyone adds little moments from their own life — and you see them all together, later.',
    art: <DisposableCamera preset="warmVintage" counter={false} width={220} />,
  },
  {
    title: 'Start a group',
    body: 'Groups are private and invite-only. Create one, then share the invite link or code with your friends. You can be in several groups.',
    art: (
      <div className="w-64 rounded-[24px] bg-[#5E5873] p-5 text-left text-[#F7EFE6]">
        <p className="font-display text-section">The Crew</p>
        <p className="text-small opacity-75">5 friends · 3 developed</p>
        <p className="mt-3 rounded-[10px] bg-black/15 px-3 py-2 font-mono text-sm tracking-widest">ABCD-EFGH</p>
      </div>
    ),
  },
  {
    title: 'Load a roll',
    body: 'A roll has 12, 24 or 36 exposures shared by the whole group. It develops when it’s full, on a date you pick, or whichever comes first.',
    art: (
      <div className="w-64 rounded-[22px] bg-cream p-5 text-left ring-1 ring-line">
        <p className="text-card">October</p>
        <p className="text-small text-ink-soft">Develops Oct 31</p>
        <RollProgress used={17} capacity={24} className="mt-4" />
        <p className="mt-2 text-small text-ink-soft">17 / 24 memories captured</p>
      </div>
    ),
  },
  {
    title: 'Wind, then shoot',
    body: (
      <>
        FilmRoll opens straight to the camera — the big button in the middle is the shutter. Like a real disposable, wind the film wheel before each shot (you can turn this off in Profile). The shutter is final — there’s <b>no preview</b>. You get 3 seconds to undo, and can add a short note.
      </>
    ),
    art: (
      <div className="rounded-[28px] bg-body px-8 py-7">
        <WheelArt />
      </div>
    ),
  },
  {
    title: 'No peeking',
    body: 'Every shot stays undeveloped — hidden from everyone, even you — until the roll develops. You’ll only see how full the roll is and who’s been shooting.',
    art: (
      <div className="flex gap-3">
        {[7, 8, 9].map((n, i) => (
          <div key={n} style={{ transform: `rotate(${(i - 1) * 5}deg)` }}>
            <UndevelopedFrame n={n} />
          </div>
        ))}
      </div>
    ),
  },
  {
    title: 'Develop together',
    body: 'When the roll is ready, everyone gets the reveal at once: a contact sheet of the whole group’s lives, side by side.',
    art: (
      <div className="flex items-end gap-4">
        <FilmCanister preset="classic35" title="October" className="h-32" />
        <FilmStrip className="w-44 -rotate-3">
          <div className="grid grid-cols-3 gap-1 py-1">
            {['#E9826A', '#E2A548', '#8FB3D9'].map((c) => <div key={c} className="aspect-square rounded-[2px]" style={{ background: c }} />)}
          </div>
        </FilmStrip>
      </div>
    ),
  },
  {
    title: 'Keep the memories',
    body: 'React, comment, save private favorites and download the originals. Developed rolls live under Groups → Past rolls forever, and old ones resurface on their anniversaries.',
    art: (
      <div className="flex gap-2 text-3xl">
        {['❤️', '😂', '🥹', '📸'].map((e) => <span key={e} className="grid size-14 place-items-center rounded-full bg-cream ring-1 ring-line">{e}</span>)}
      </div>
    ),
  },
];

/** Full-screen walkthrough of how FilmRoll works. Shown once after the first login; replayable from Profile. */
export default function Tutorial({ onDone }: { onDone: () => void }) {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const last = i === STEPS.length - 1;
  const go = (d: number) => {
    setDir(d);
    setI((x) => Math.min(STEPS.length - 1, Math.max(0, x + d)));
  };
  const step = STEPS[i];

  return (
    <div className="fixed inset-0 z-[55] flex flex-col bg-paper pb-safe pt-safe" role="dialog" aria-modal="true" aria-label="How FilmRoll works">
      <div className="mx-auto flex w-full max-w-lg items-center justify-between px-3 py-1">
        <button onClick={() => go(-1)} disabled={i === 0} className="grid size-11 place-items-center rounded-full active:bg-ink/6 disabled:invisible" aria-label="Previous">
          <ChevronLeft className="size-6" strokeWidth={1.75} />
        </button>
        <div className="flex gap-1.5" aria-hidden>
          {STEPS.map((_, k) => <span key={k} className={cx('h-1.5 rounded-full transition-all duration-200', k === i ? 'w-5 bg-ink' : 'w-1.5 bg-ink/15')} />)}
        </div>
        <button onClick={onDone} className="h-11 rounded-full px-4 text-label text-ink-soft active:bg-ink/6">Skip</button>
      </div>

      <div className="relative mx-auto flex w-full max-w-lg flex-1 overflow-hidden">
        <AnimatePresence initial={false} custom={dir} mode="popLayout">
          <motion.div
            key={i}
            className="absolute inset-0 overflow-y-auto px-6"
            initial={reduce ? { opacity: 0 } : { x: dir * 60, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { x: -dir * 60, opacity: 0 }}
            transition={{ duration: 0.25 }}
            drag={reduce ? false : 'x'}
            dragConstraints={{ left: 0, right: 0 }}
            onDragEnd={(_, info) => {
              if (info.offset.x < -60 && !last) go(1);
              if (info.offset.x > 60) go(-1);
            }}
          >
            <div className="flex min-h-full flex-col items-center justify-center py-2 text-center">
            <div className="grid h-[200px] shrink-0 place-items-center [@media(max-height:700px)]:h-[160px] [@media(max-height:700px)]:scale-[0.85]" aria-hidden>{step.art}</div>
            <p className="mt-6 text-caption text-ink-faint [@media(max-height:700px)]:mt-3">{i + 1} of {STEPS.length}</p>
            <h2 className="mt-1 font-display text-title">{step.title}</h2>
            <p className="mx-auto mt-2 max-w-[320px] text-copy text-ink-soft">{step.body}</p>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="mx-auto w-full max-w-lg px-5 pb-4 pt-2">
        <Button size="lg" className="w-full" onClick={() => (last ? onDone() : go(1))}>{last ? 'Start shooting' : 'Next'}</Button>
      </div>
    </div>
  );
}
