import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion, useAnimate, useReducedMotion } from 'motion/react';
import { ArrowDown, ArrowRight, Check, ChevronLeft, ChevronRight, ChevronsLeftRight, ChevronsUpDown } from 'lucide-react';
import { playAdvance, playTick, vibrate } from '@/lib/sound';
import { cx } from './ui';

/**
 * Drag distance (px) for one full wind: three quarters of the wheel's 96 px, one comfortable thumb
 * stroke that starts on the wheel. The coach's thumb travels exactly this far, so copying it winds.
 * The short vertical wheel (80 px, small landscape) scales it the same way.
 */
export const WIND_DISTANCE = 72;
const windDistance = (vertical?: boolean, compact?: boolean) => (vertical && compact ? 60 : WIND_DISTANCE);
const NOTCHES = 10;

const GLOW = 'shadow-[0_0_0_2px_rgba(226,165,72,0.75),0_0_18px_2px_rgba(226,165,72,0.35)]';
const CHIP = 'pointer-events-none absolute flex h-[20px] items-center rounded-full font-mono text-[12px] font-medium uppercase leading-none tracking-[0.16em] whitespace-nowrap';

/**
 * The film-advance thumbwheel. Like a real disposable, you wind it after every
 * shot before the shutter will fire. Drag it (either direction), scroll over
 * it, tap it notch by notch, or use the arrow keys. Until it's wound it glows
 * amber with a hollow "‹ WIND ›" chip; then the glow stops and the chip turns
 * solid "READY". `turn` is set while the phone is held sideways: the chip
 * shrinks to an icon dot that turns to face you.
 *
 * For anyone who can't drag: Enter or Space, or an assistive-tech activation (a click with
 * no pointer movement, as VoiceOver and TalkBack send), winds it fully in one go.
 * `coach` shows a ghost thumb sliding along it (first use); it never takes a pointer.
 */
export function WindWheel({ wound, onWound, onEngage, onShort, sound, nudge, vertical, compact, turn, coach, calm }: { wound: boolean; onWound: () => void; onEngage?: () => void; onShort?: () => void; sound: boolean; nudge: number; vertical?: boolean; compact?: boolean; turn?: CSSProperties; coach?: boolean; calm?: boolean }) {
  const reduce = useReducedMotion();
  const WIND = windDistance(vertical, compact);
  const [travel, setTravel] = useState(wound ? WIND : 0);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [flare, setFlare] = useState(false);
  const lastNotch = useRef(0);
  const done = useRef(wound);
  const [scope, animate] = useAnimate();
  const sideways = !!turn;
  // the end of a pointer press (a drag or a tap) or a key press: the click that follows it isn't an
  // assistive activation; a click with neither just before it is
  const pressEnd = useRef(0);
  const travelRef = useRef(travel);
  travelRef.current = travel;
  const [hideCoach, setHideCoach] = useState(false);
  const coachBack = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(coachBack.current), []);

  // Shake (and glow at full) when someone presses the shutter without winding.
  useEffect(() => {
    if (!nudge) return;
    if (scope.current && !reduce) animate(scope.current, vertical ? { y: [0, -7, 7, -5, 5, 0] } : { x: [0, -7, 7, -5, 5, 0] }, { duration: 0.4 });
    setFlare(true);
    const t = setTimeout(() => setFlare(false), 300);
    return () => clearTimeout(t);
  }, [nudge, animate, scope, reduce, vertical]);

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
      // (a hair short counts as full: ten notches of 7.2 px add up to 71.999…)
      const sum = t + Math.abs(px);
      const next = sum >= WIND - 0.5 ? WIND : sum;
      const notch = Math.floor((next / WIND) * NOTCHES);
      if (notch > lastNotch.current) {
        lastNotch.current = notch;
        vibrate(6);
        if (sound) playTick();
      }
      if (next >= WIND && !done.current) {
        done.current = true;
        vibrate([12, 30, 18]);
        if (sound) playAdvance();
        queueMicrotask(onWound);
      }
      return next;
    });
  }

  /** Wind it all the way in one go (keyboard, switch access, screen readers). */
  const windFully = () => advance(WIND);

  const progress = travel / WIND;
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
      aria-valuetext={wound ? 'Wound, ready' : progress > 0 ? `${Math.round(progress * 100)}% wound` : 'Not wound'}
      data-wheel
      className={cx(
        'relative touch-none select-none rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream/80',
        // px, not rem: the camera's controls keep their size at large text (the viewfinder gives way instead)
        vertical ? (compact ? 'h-[80px] w-[56px]' : 'h-[96px] w-[56px]') : compact ? 'h-[48px] w-[96px]' : 'h-[56px] w-[96px]',
      )}
      animate={!wound && !reduce && !calm ? { x: vertical ? 0 : [0, -3, 3, 0], y: vertical ? [0, -3, 3, 0] : 0 } : { x: 0, y: 0 }}
      transition={!wound && !reduce && !calm ? { duration: 0.5, repeat: Infinity, repeatDelay: 1.6 } : { duration: 0 }}
      onPointerDown={(e) => {
        onEngage?.();
        clearTimeout(coachBack.current);
        setHideCoach(true);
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
        pressEnd.current = Date.now();
        // a plain tap turns it one notch (for anyone who can't drag)
        if (drag.current && !drag.current.moved) advance(WIND / NOTCHES);
        // a drag that stopped short: the camera says to keep going
        else if (drag.current?.moved && !done.current && travelRef.current > 0) onShort?.();
        drag.current = null;
        setDragging(false);
        coachBack.current = setTimeout(() => setHideCoach(false), 1500);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setDragging(false);
        coachBack.current = setTimeout(() => setHideCoach(false), 1500);
      }}
      onClick={() => {
        // VoiceOver/TalkBack double-tap and switch access send a click with no pointer press before it
        if (Date.now() - pressEnd.current > 400) {
          onEngage?.();
          windFully();
        }
      }}
      onWheel={(e) => advance(Math.abs(e.deltaY) + Math.abs(e.deltaX))}
      onKeyDown={(e) => {
        onEngage?.();
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pressEnd.current = Date.now(); // the click that follows a key press isn't a second activation
          windFully();
        } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault();
          advance(WIND / NOTCHES);
        }
      }}
    >
      {/* the amber glow asks to be wound: it breathes, holds steady while dragging and flares on a nudge */}
      {/* (behind a camera notice it rests: still usable, but it doesn't ask for attention) */}
      {!wound && !calm && (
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
        className="absolute inset-0 overflow-hidden rounded-xl"
        style={{
          backgroundColor: '#1d1b1a',
          backgroundImage: vertical
            ? 'repeating-linear-gradient(180deg, #3b3734 0 3px, #121110 3px 7px)'
            : 'repeating-linear-gradient(90deg, #3b3734 0 3px, #121110 3px 7px)',
          backgroundPosition: vertical ? `0 ${offset}px` : `${offset}px 0`,
          boxShadow: 'inset 0 6px 10px rgba(255,255,255,0.08), inset 0 -8px 12px rgba(0,0,0,0.6)',
        }}
      />
      {/* its edge, drawn on its own layer (the wheel's inset shading would override a ring): 3:1 on the body when wound */}
      <div aria-hidden className={cx('pointer-events-none absolute inset-0 rounded-xl ring-1', wound ? 'ring-cream/45' : 'ring-black/60')} />
      {/* cylindrical shading */}
      <div className={cx('pointer-events-none absolute inset-0 rounded-xl', vertical ? 'bg-gradient-to-b' : 'bg-gradient-to-r', 'from-black/60 via-transparent to-black/60')} />
      {/* progress lip */}
      <div className={cx('pointer-events-none absolute overflow-hidden rounded-full bg-white/10', vertical ? '-right-2 top-1 bottom-1 w-1' : '-bottom-2 left-1 right-1 h-1')}>
        <div className={cx('bg-amber', vertical ? 'w-full' : 'h-full')} style={vertical ? { height: `${progress * 100}%` } : { width: `${progress * 100}%` }} />
      </div>
      {/* the chip: hollow WIND → solid READY (the slider's value text says the same to screen readers) */}
      {/* the ghost thumb starts on the wheel and travels the wind distance itself: copying it winds the film */}
      {coach && !wound && !hideCoach && <Coach vertical={!!vertical} travel={WIND} />}
      <span className={cx('pointer-events-none absolute left-1/2 -translate-x-1/2', vertical ? 'top-full mt-1.5' : '-top-[26px]')}>
        <AnimatePresence initial={false}>
          <motion.span
            key={wound ? 'ready' : 'wind'}
            className={cx(
              CHIP,
              'left-1/2 top-0 -translate-x-1/2',
              sideways ? 'w-5 justify-center px-0' : wound ? 'px-2' : 'gap-0.5 px-1.5',
              wound ? 'bg-cream text-body' : calm ? 'text-cream/50 ring-1 ring-inset ring-cream/20' : 'text-amber ring-1 ring-inset ring-amber/80',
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
            ) : vertical ? (
              <>
                <ChevronsUpDown className="size-3 stroke-[2.5]" />wind
              </>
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

/** First use: a ghost thumb slides along the wheel the way it winds (still, under reduced motion). */
function Coach({ vertical, travel }: { vertical: boolean; travel: number }) {
  const reduce = useReducedMotion();
  return (
    // the disc starts 8 px in from the wheel's edge; its trail is clipped to the wheel's start, and sideways the
    // disc may run just past the far end (the full stroke), where nothing else sits
    <span aria-hidden data-coach className={cx('pointer-events-none absolute z-10 overflow-hidden rounded-xl', vertical ? 'inset-0' : 'inset-y-0 left-0 -right-4')}>
      <span
        className={cx('absolute flex items-center', vertical ? 'left-1/2 top-[-22px] -ml-[15px] flex-col' : 'left-[-22px] top-1/2 -mt-[15px] flex-row', !reduce && (vertical ? 'coach-y' : 'coach-x'))}
        style={{ '--coach': `${travel}px`, transform: reduce ? (vertical ? `translateY(${Math.round(travel / 3)}px)` : `translateX(${Math.round(travel / 3)}px)`) : undefined } as CSSProperties}
      >
        <span className={cx(vertical ? 'h-[30px] w-0.5 bg-gradient-to-b' : 'h-0.5 w-[30px] bg-gradient-to-r', 'from-amber/0 to-amber/80')} />
        <span className="grid size-[30px] place-items-center rounded-full bg-cream/90 shadow-[0_2px_8px_rgba(0,0,0,.5)] ring-2 ring-amber">
          {vertical ? <ArrowDown className="size-4 stroke-[2.6] text-ink" /> : <ArrowRight className="size-4 stroke-[2.6] text-ink" />}
        </span>
      </span>
    </span>
  );
}
