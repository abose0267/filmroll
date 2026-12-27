import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, WifiOff } from 'lucide-react';
import { cx } from './ui';

/** What the camera says when nothing has just happened. */
export interface ReadoutRest {
  text: string;
  kind: 'wind' | 'offline' | 'uploading';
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
  const say = useCallback((text: string, tone: ReadoutEvent['tone'] = 'info', detail?: string) => {
    clearTimeout(timer.current);
    const id = Date.now() + Math.random();
    setEvent({ id, text, tone, detail: detail && detail !== text ? detail : undefined });
    timer.current = setTimeout(() => setEvent((e) => (e?.id === id ? null : e)), tone === 'error' ? ERROR_MS : EVENT_MS);
  }, []);
  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setEvent(null);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { event, say, clear };
}

/**
 * The camera's one status line, like the LCD on a camera body. It keeps its
 * height when empty so the viewfinder never moves. `pulse` flashes it once
 * (shutter pressed before winding).
 */
export function Readout({ event, rest, pulse, className }: { event: ReadoutEvent | null; rest: ReadoutRest | null; pulse: number; className?: string }) {
  const reduce = useReducedMotion();
  const error = event?.tone === 'error';
  const line = event ? { key: `e${event.id}`, text: event.text } : rest ? { key: `r${rest.text}`, text: rest.text } : null;
  const glyph = error ? (
    <AlertCircle className="size-3.5 shrink-0" />
  ) : event ? (
    <span className="size-1.5 shrink-0 rounded-full bg-amber" />
  ) : rest?.kind === 'offline' ? (
    <WifiOff className="size-3.5 shrink-0 text-amber" />
  ) : rest?.kind === 'uploading' ? (
    <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-amber" />
  ) : (
    <span className="size-1.5 shrink-0 rounded-full ring-1 ring-amber" />
  );
  return (
    <div
      role={error ? 'alert' : 'status'}
      aria-live={error ? 'assertive' : 'polite'}
      aria-atomic="true"
      className={cx(
        'relative flex h-7 shrink-0 items-center overflow-hidden rounded-lg px-3 font-mono text-[12px] leading-none tracking-[0.02em] whitespace-nowrap',
        line ? 'bg-[#1a1816] shadow-[inset_0_1px_3px_rgba(0,0,0,0.6)] ring-1 ring-inset' : 'bg-black/20 shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]',
        error ? 'text-[#f2a08f] ring-[#f2a08f]/40' : event ? 'text-cream/85 ring-white/5' : rest?.kind === 'wind' ? 'text-amber ring-white/5' : 'text-cream/85 ring-white/5',
        className,
      )}
    >
      {pulse > 0 && <motion.span key={pulse} aria-hidden className="pointer-events-none absolute inset-0 bg-amber/20" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.3 }} />}
      <AnimatePresence mode="popLayout" initial={false}>
        {line && (
          <motion.span
            key={line.key}
            className="flex min-w-0 items-center gap-2"
            initial={reduce ? { opacity: 0 } : { y: 6, opacity: 0 }}
            animate={{ y: 0, opacity: 1, transition: { duration: 0.16, ease: 'easeOut' } }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
          >
            {glyph}
            <span className="truncate">{line.text}</span>
            {event?.detail && <span className="sr-only">{event.detail}</span>}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
