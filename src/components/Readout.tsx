import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, Clock3, WifiOff } from 'lucide-react';
import { readoutForms } from '@/lib/cameraCopy';
import { cx } from './ui';

/** What the camera says when nothing has just happened. */
export interface ReadoutRest {
  text: string;
  kind: 'wind' | 'coach' | 'offline' | 'uploading' | 'clock';
}

interface ReadoutEvent {
  id: number;
  text: string;
  tone: 'info' | 'error';
  /** Longer detail for screen readers only (never on screen). */
  detail?: string;
}

const EVENT_MS = 3000;
const ERROR_MS = 6000;

/**
 * Short events for the readout: each replaces the one before at once (nothing
 * queues or stacks) and then gives way to the resting text. Errors stay longer.
 * `clear` quiets it at once (the shutter fires, or is pressed again).
 */
export function useReadout() {
  const [event, setEvent] = useState<ReadoutEvent | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((text: string, tone: ReadoutEvent['tone'] = 'info', detail?: string, ms?: number) => {
    clearTimeout(timer.current);
    const id = Date.now() + Math.random();
    setEvent({ id, text, tone, detail: detail && detail !== text ? detail : undefined });
    timer.current = setTimeout(() => setEvent((e) => (e?.id === id ? null : e)), ms ?? (tone === 'error' ? ERROR_MS : EVENT_MS));
  }, []);
  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setEvent(null);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { event, say, clear };
}

/**
 * What screen readers hear on the camera: one polite line per action (wind, shutter, save,
 * undo, connection), so the readout's resting text (the develop clock) never announces itself.
 */
export function useAnnouncer() {
  const [text, setText] = useState('');
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  const announce = useCallback((s: string) => {
    clearTimeout(t.current);
    // clear first, so the same words said twice are heard twice
    setText('');
    t.current = setTimeout(() => setText(s), 30);
  }, []);
  useEffect(() => () => clearTimeout(t.current), []);
  const node = (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-announcer>
      {text}
    </div>
  );
  return { announce, node };
}

/**
 * The camera's one status line, like the LCD on a camera body. It keeps its
 * height when empty (and draws nothing then) so the viewfinder never moves.
 * `pulse` flashes it once (shutter pressed before winding). When the long line
 * doesn't fit, the short form shows, then a tiny one, then the text shrinks a little (to 75 %);
 * only past that would it truncate. The full text is in `title` and `aria-label` whenever it's cut down.
 */
export function Readout({ event, rest, pulse, className, style }: { event: ReadoutEvent | null; rest: ReadoutRest | null; pulse: number; className?: string; style?: React.CSSProperties }) {
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  // the box's width: a change (rotation, resize, the web font arriving) means measuring again
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    void document.fonts?.ready.then(() => setWidth((w) => w + 0.001));
    return () => ro.disconnect();
  }, []);
  const error = event?.tone === 'error';
  const full = event ? event.text : rest?.text ?? null;
  // Long form first, then the short and the tiny one, picked by measuring the rendered line
  // (glyph, letter-spacing and text size all count). Past the tiny form the text shrinks a little.
  const forms = full ? readoutForms(full) : [];
  const [fit, setFit] = useState({ text: full, width, level: 0, scale: 1 });
  const current = fit.text === full && fit.width === width ? fit : { text: full, width, level: 0, scale: 1 };
  const shown = full ? forms[Math.min(current.level, forms.length - 1)] : null;
  // the clock keeps one key, so a tick changes the words without replaying the slide
  const line = full ? { key: event ? `e${event.id}` : rest!.kind === 'clock' ? 'rclock' : `r${rest!.text}`, text: shown! } : null;
  useLayoutEffect(() => {
    if (!line) return;
    const el = box.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(line.key)}"]`);
    if (!el || el.scrollWidth <= el.clientWidth + 0.5) return;
    if (current.level < forms.length - 1) setFit({ ...current, level: current.level + 1 });
    else if (current.scale > 0.75) setFit({ ...current, scale: Math.max(0.75, Math.floor(current.scale * (el.clientWidth / el.scrollWidth) * 100 - 1) / 100) });
  });
  const glyph = error ? (
    <AlertCircle className="size-3 shrink-0" strokeWidth={2.25} aria-hidden />
  ) : event ? (
    <span className="size-2 shrink-0 rounded-full bg-amber" />
  ) : rest?.kind === 'offline' ? (
    <WifiOff className="size-3 shrink-0 text-amber" strokeWidth={2.25} aria-hidden />
  ) : rest?.kind === 'clock' ? (
    <Clock3 className="size-3 shrink-0 text-amber" strokeWidth={2.25} aria-hidden />
  ) : rest?.kind === 'uploading' ? (
    <span className="size-2 shrink-0 animate-pulse rounded-full bg-amber motion-reduce:animate-none" />
  ) : (
    <span className="size-2 shrink-0 rounded-full ring-[1.5px] ring-inset ring-amber" />
  );
  return (
    <div
      ref={box}
      // errors speak for themselves; everything else is announced once per action by the camera's announcer
      role={error ? 'alert' : 'status'}
      aria-live={error ? 'assertive' : 'off'}
      aria-atomic="true"
      title={full && (shown !== full || current.scale < 1) ? full : undefined}
      aria-label={full && shown !== full ? full : undefined}
      data-readout
      className={cx(
        className?.includes('absolute') ? '' : 'relative',
        // the camera's printed LCD: DM Mono 12 on a flat dark strip, 28 px tall
        'flex h-7 shrink-0 items-center overflow-hidden rounded-[8px] px-3 font-mono text-[0.75rem] leading-none tracking-[0.01em] whitespace-nowrap',
        line ? 'bg-[#1F1C1A] ring-1 ring-inset' : 'bg-transparent ring-0',
        error ? 'text-[#f2a08f] ring-[#f2a08f]/35' : rest && !event && (rest.kind === 'wind' || rest.kind === 'coach') ? 'text-amber ring-white/6' : 'text-cream/80 ring-white/6',
        className,
      )}
      style={style}
    >
      {pulse > 0 && <motion.span key={pulse} aria-hidden className="pointer-events-none absolute inset-0 bg-amber/20" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.3 }} />}
      <AnimatePresence mode="popLayout" initial={false}>
        {line && (
          <motion.span
            key={line.key}
            className="flex min-w-0 items-center gap-2"
            initial={reduce ? { opacity: 0 } : { y: 6, opacity: 0 }}
            animate={{ y: 0, opacity: 1, transition: { duration: reduce ? 0.12 : 0.16, ease: 'easeOut' } }}
            exit={{ opacity: 0, transition: { duration: 0 } }}
          >
            {glyph}
            <span className="truncate" data-line={line.key} style={current.scale < 1 ? { fontSize: `${current.scale}em` } : undefined}>{line.text}</span>
            {event?.detail && <span className="sr-only">{event.detail}</span>}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
