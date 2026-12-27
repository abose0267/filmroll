import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion, useAnimate, useReducedMotion } from 'motion/react';
import { Check, ChevronLeft, ChevronRight, ChevronsLeftRight } from 'lucide-react';
import { playAdvance, playTick, vibrate } from '@/lib/sound';
import { cx } from './ui';

/** Drag distance (px) for one full wind. */
const WIND_DISTANCE = 200;
const NOTCHES = 10;

const GLOW = 'shadow-[0_0_0_2px_rgba(226,165,72,0.75),0_0_18px_2px_rgba(226,165,72,0.35)]';
const CHIP = 'pointer-events-none absolute flex h-5 items-center rounded-full font-mono text-[12px] font-medium uppercase leading-none tracking-[0.16em] whitespace-nowrap';

/**
 * The film-advance thumbwheel. Like a real disposable, you wind it after every
 * shot before the shutter will fire. Drag it (either direction), scroll over
 * it, tap it notch by notch, or use the arrow keys. Until it's wound it glows
 * amber with a hollow "‹ WIND ›" chip; then the glow stops and the chip turns
 * solid "READY". `turn` is set while the phone is held sideways: the chip
 * shrinks to an icon dot that turns to face you.
 */
export function WindWheel({ wound, onWound, onEngage, sound, nudge, vertical, turn }: { wound: boolean; onWound: () => void; onEngage?: () => void; sound: boolean; nudge: number; vertical?: boolean; turn?: CSSProperties }) {
  const reduce = useReducedMotion();
  const [travel, setTravel] = useState(wound ? WIND_DISTANCE : 0);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [flare, setFlare] = useState(false);
  const lastNotch = useRef(0);
  const done = useRef(wound);
  const [scope, animate] = useAnimate();
  const sideways = !!turn;

  // Shake (and glow at full) when someone presses the shutter without winding.
  useEffect(() => {
    if (!nudge) return;
    if (scope.current) animate(scope.current, { x: [0, -7, 7, -5, 5, 0] }, { duration: reduce ? 0 : 0.4 });
    setFlare(true);
    const t = setTimeout(() => setFlare(false), 300);
    return () => clearTimeout(t);
  }, [nudge, animate, scope, reduce]);

  // Re-arm when the camera needs winding again.
  useEffect(() => {
    if (!wound) {
      done.current = false;
      lastNotch.current = 0;
      setTravel(0);
    }
  }, [wound]);

  function advance(px: number) {
    if (done.current) return;
    setTravel((t) => {
      const next = Math.min(WIND_DISTANCE, t + Math.abs(px));
      const notch = Math.floor((next / WIND_DISTANCE) * NOTCHES);
      if (notch > lastNotch.current) {
        lastNotch.current = notch;
        vibrate(6);
        if (sound) playTick();
      }
      if (next >= WIND_DISTANCE && !done.current) {
        done.current = true;
        vibrate([12, 30, 18]);
        if (sound) playAdvance();
        queueMicrotask(onWound);
      }
      return next;
    });
  }

  const progress = travel / WIND_DISTANCE;
  // ridges slide as the wheel turns
  const offset = travel * 1.6;

  return (
    <div ref={scope}>
    <motion.div
      role="slider"
      tabIndex={0}
      aria-label="Wind the film"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      aria-valuetext={wound ? 'Wound — ready to shoot' : `${Math.round(progress * 100)}% wound`}
      className={cx('relative touch-none select-none outline-none', vertical ? 'h-24 w-14' : 'h-14 w-24')}
      animate={!wound && !reduce ? { x: vertical ? 0 : [0, -3, 3, 0], y: vertical ? [0, -3, 3, 0] : 0 } : { x: 0, y: 0 }}
      transition={!wound && !reduce ? { duration: 0.5, repeat: Infinity, repeatDelay: 1.6 } : undefined}
      onPointerDown={(e) => {
        onEngage?.();
        (e.target as Element).setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, moved: false };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const delta = vertical ? e.clientY - d.y : e.clientX - d.x;
        if (Math.abs(delta) > 1) {
          d.moved = true;
          advance(delta);
          d.x = e.clientX;
          d.y = e.clientY;
        }
      }}
      onPointerUp={() => {
        // a plain tap turns it one notch (for anyone who can't drag)
        if (drag.current && !drag.current.moved) advance(WIND_DISTANCE / NOTCHES);
        drag.current = null;
        setDragging(false);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setDragging(false);
      }}
      onWheel={(e) => advance(Math.abs(e.deltaY) + Math.abs(e.deltaX))}
      onKeyDown={(e) => {
        onEngage?.();
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Enter'].includes(e.key)) {
          e.preventDefault();
          advance(WIND_DISTANCE / NOTCHES);
        }
      }}
    >
      {/* the amber glow asks to be wound: it breathes, holds steady while dragging and flares on a nudge */}
      {!wound && (
        <motion.div
          aria-hidden
          className={cx('pointer-events-none absolute inset-0 rounded-xl', GLOW)}
          initial={false}
          animate={reduce || dragging || flare ? { opacity: 1 } : { opacity: [0.55, 1, 0.55] }}
          transition={reduce || dragging || flare ? { duration: 0.1 } : { duration: 1.6, ease: 'easeInOut', repeat: Infinity }}
        />
      )}
      {/* knurled wheel */}
      <div
        className="absolute inset-0 overflow-hidden rounded-xl ring-1 ring-black/60"
        style={{
          backgroundColor: '#1d1b1a',
          backgroundImage: vertical
            ? 'repeating-linear-gradient(180deg, #3b3734 0 3px, #121110 3px 7px)'
            : 'repeating-linear-gradient(90deg, #3b3734 0 3px, #121110 3px 7px)',
          backgroundPosition: vertical ? `0 ${offset}px` : `${offset}px 0`,
          boxShadow: 'inset 0 6px 10px rgba(255,255,255,0.08), inset 0 -8px 12px rgba(0,0,0,0.6)',
        }}
      />
      {/* cylindrical shading */}
      <div className={cx('pointer-events-none absolute inset-0 rounded-xl', vertical ? 'bg-gradient-to-b' : 'bg-gradient-to-r', 'from-black/60 via-transparent to-black/60')} />
      {/* progress lip */}
      <div className={cx('pointer-events-none absolute overflow-hidden rounded-full bg-white/10', vertical ? '-right-2 top-1 bottom-1 w-1' : '-bottom-2 left-1 right-1 h-1')}>
        <div className={cx('bg-amber', vertical ? 'w-full' : 'h-full')} style={vertical ? { height: `${progress * 100}%` } : { width: `${progress * 100}%` }} />
      </div>
      {/* the chip: hollow WIND → solid READY (the slider's value text says the same to screen readers) */}
      <span className={cx('pointer-events-none absolute', vertical ? 'right-full top-1/2 mr-2 -translate-y-1/2' : '-top-[26px] left-1/2 -translate-x-1/2')}>
        <AnimatePresence initial={false}>
          <motion.span
            key={wound ? 'ready' : 'wind'}
            className={cx(
              CHIP,
              vertical ? 'right-0 top-1/2 -translate-y-1/2' : 'left-1/2 top-0 -translate-x-1/2',
              sideways ? 'w-5 justify-center px-0' : wound ? 'px-2' : 'gap-0.5 px-1.5',
              wound ? 'bg-cream text-body' : 'text-amber ring-1 ring-inset ring-amber/80',
            )}
            style={sideways ? turn : undefined}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            {sideways ? (
              <>
                {wound ? <Check className="size-3 stroke-[3]" /> : <ChevronsLeftRight className="size-3 stroke-[2.5]" />}
                <span className="sr-only">{wound ? 'ready' : 'wind'}</span>
              </>
            ) : wound ? (
              'ready'
            ) : (
              <>
                <ChevronLeft className="size-3 stroke-[2.5]" />wind<ChevronRight className="size-3 stroke-[2.5]" />
              </>
            )}
          </motion.span>
        </AnimatePresence>
      </span>
    </motion.div>
    </div>
  );
}
