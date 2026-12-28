import { motion, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';
import { cx } from './ui';

/**
 * hollow: not wound yet (or nothing to shoot) · cocked: ready to fire ·
 * arming: the ✓ on the note screen, a coral ring sweeps round until it can save ·
 * saveInert: the ✓ can't save (the shot failed) · saveArmed: the ✓ saves the shot.
 */
export type ShutterFaceKind = 'hollow' | 'cocked' | 'arming' | 'saveInert' | 'saveArmed';

/** How long the ✓ waits after the shutter before it will save (so a double tap can't skip the note). */
export const SAVE_ARM_MS = 700;

const WELL = 'bg-[#1a1816] shadow-[inset_0_3px_8px_rgba(0,0,0,0.7)]';
const SWEEP = 2 * Math.PI * 26;
const POP = { scale: [0.82, 1.06, 1] };
const REST = { scale: 1 };

/**
 * The shutter's inner disc. The state is in its shape, not just its colour:
 * a dark hollow well until the film is wound, then a solid coral disc that
 * "cocks" with a quick pop. `ringed` is the tab-bar shutter (54 px, with an
 * inner ring); otherwise it's the 64 px full-screen one (54 px in the compact landscape shutter).
 */
export function ShutterFace({ face, ringed, size = 'lg' }: { face: ShutterFaceKind; ringed?: boolean; size?: 'md' | 'lg' }) {
  const reduce = useReducedMotion();
  const solid = face === 'cocked' || face === 'saveArmed';
  const check = face !== 'hollow' && face !== 'cocked';
  return (
    <motion.span
      // the fill swaps instantly (a colour fade made a muddy brown mid-state); only the size pops
      initial={false}
      animate={solid && !reduce ? POP : REST}
      transition={{ duration: face === 'saveArmed' ? 0.16 : 0.18 }}
      className={cx(
        'relative grid place-items-center rounded-full',
        ringed ? 'size-[54px] ring-2 ring-inset' : size === 'md' ? 'size-[54px]' : 'size-16',
        solid ? 'bg-coral shadow-[inset_0_-4px_0_rgba(0,0,0,0.2)]' : WELL,
        ringed && (solid ? 'ring-cream/80' : 'ring-cream/45'),
      )}
    >
      {check && <Check className={cx('size-[26px] stroke-[3]', solid ? 'text-ink' : 'text-cream/45')} aria-hidden />}
      {face === 'arming' && !reduce && (
        <svg viewBox="0 0 56 56" className="pointer-events-none absolute -inset-px -rotate-90" aria-hidden>
          <motion.circle cx="28" cy="28" r="26" fill="none" stroke="#d9714e" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={SWEEP} initial={{ strokeDashoffset: SWEEP }} animate={{ strokeDashoffset: 0 }} transition={{ duration: SAVE_ARM_MS / 1000, ease: 'linear' }} />
        </svg>
      )}
    </motion.span>
  );
}
