/**
 * The develop clock: when a roll's photos appear, in the user's own words and clock,
 * from data the app already has. Pure (unit-tested); the camera, the roll cards and
 * the roll switcher all use it.
 */
import type { RollDoc } from '@shared/types';

type RollLike = Pick<RollDoc, 'status' | 'developMode' | 'developAt' | 'capacity' | 'exposuresUsed'>;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Locale-aware hour: "8 PM" / "8:30 PM" on a 12-hour clock, "20:00" on a 24-hour one. */
export function clockTime(at: number, locale?: string): string {
  const cycle = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hourCycle;
  const twelve = cycle === 'h12' || cycle === 'h11';
  const d = new Date(at);
  const opts: Intl.DateTimeFormatOptions = twelve && d.getMinutes() === 0 ? { hour: 'numeric' } : { hour: 'numeric', minute: '2-digit' };
  if (!twelve) opts.hourCycle = 'h23';
  return new Intl.DateTimeFormat(locale, opts).format(d).replace(/\s/g, ' ');
}

/** Whole calendar days from `now` to `at` in local time (0 = today, 1 = tomorrow). */
export function calendarDays(now: number, at: number): number {
  const a = new Date(now);
  const b = new Date(at);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(b) - day(a)) / DAY);
}

/** The date part: "Fri 8 PM · in 3 days", "tomorrow, 8 PM", "in 40 min"… (`withIn` adds the "· in N days"). */
function datePart(at: number, now: number, locale: string | undefined, withIn: boolean): string | null {
  const diff = at - now;
  if (diff <= 0) return null; // due: "Developing any minute"
  if (diff < HOUR) return `in ${Math.max(1, Math.ceil(diff / MIN))} min`;
  const days = calendarDays(now, at);
  const time = clockTime(at, locale);
  if (days <= 0) return `${new Date(at).getHours() >= 17 ? 'tonight' : 'today'}, ${time}`;
  if (days === 1) return `tomorrow, ${time}`;
  const when = days < 7
    ? `${new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(at)} ${time}`
    : `${new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(at)}, ${time}`;
  return withIn ? `${when} · in ${days} days` : when;
}

/**
 * "Develops Fri 8 PM · in 3 days", "Develops when full · 7 to go", "Developing now"…
 * `left` is the exposures left as the camera counts them (so it ticks with the shutter);
 * it defaults to the roll's own count. Returns '' when there's nothing true to say.
 * `count: false` drops the "· N to go" tail, for cards that already show the count beside it.
 */
export function developLine(roll: RollLike, now: number, left?: number, locale?: string, { count = true }: { count?: boolean } = {}): string {
  if (roll.status === 'developing') return 'Developing now';
  if (roll.status !== 'active') return '';
  const togo = Math.max(0, left ?? roll.capacity - roll.exposuresUsed);
  // the shot that fills a "when full" roll sets it developing: say the moment, not "0 to go"
  if (togo === 0 && roll.capacity && (roll.developMode === 'full' || roll.developMode === 'either' || roll.developAt == null)) return 'Developing now';
  const full = count ? `Develops when full · ${togo} to go` : 'Develops when full';
  if (roll.developMode === 'full') return full;
  if (roll.developAt == null) return roll.capacity ? full : '';
  const part = datePart(roll.developAt, now, locale, roll.developMode === 'date');
  if (!part) return 'Developing any minute';
  return roll.developMode === 'either' ? `Develops ${part}, or when full` : `Develops ${part}`;
}

/** How often the line can change: every minute near the time, otherwise every few minutes is plenty. */
export const CLOCK_TICK_MS = 30_000;
