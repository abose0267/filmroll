import { describe, expect, it } from 'vitest';
import { calendarDays, clockTime, developLine } from './develop';

const base = { status: 'active' as const, capacity: 24 as const, exposuresUsed: 17 };
// A Tuesday, 10:00 local time.
const now = new Date(2026, 11, 29, 10, 0).getTime();
const at = (d: number, h: number, m = 0) => new Date(2026, 11, 29 + d, h, m).getTime();

describe('developLine', () => {
  it('full rolls count what is left', () => {
    expect(developLine({ ...base, developMode: 'full', developAt: null }, now, undefined, 'en-US')).toBe('Develops when full · 7 to go');
    expect(developLine({ ...base, developMode: 'full', developAt: null }, now, 6, 'en-US')).toBe('Develops when full · 6 to go');
  });
  it('count: false drops the "· N to go" tail and nothing else', () => {
    const opt = { count: false };
    expect(developLine({ ...base, developMode: 'full', developAt: null }, now, undefined, 'en-US', opt)).toBe('Develops when full');
    expect(developLine({ ...base, developMode: 'date', developAt: null }, now, undefined, 'en-US', opt)).toBe('Develops when full');
    expect(developLine({ ...base, developMode: 'full', developAt: null }, now, 0, 'en-US', opt)).toBe('Developing now');
    expect(developLine({ ...base, developMode: 'date', developAt: at(3, 20) }, now, undefined, 'en-US', opt)).toBe('Develops Fri 8 PM · in 3 days');
    expect(developLine({ ...base, developMode: 'either', developAt: at(1, 20) }, now, undefined, 'en-US', opt)).toBe('Develops tomorrow, 8 PM, or when full');
  });
  it('the shot that fills the roll reads as the moment, not "0 to go"', () => {
    expect(developLine({ ...base, developMode: 'full', developAt: null }, now, 0, 'en-US')).toBe('Developing now');
    expect(developLine({ ...base, developMode: 'either', developAt: at(3, 20) }, now, 0, 'en-US')).toBe('Developing now');
    // a date roll still develops on its date
    expect(developLine({ ...base, developMode: 'date', developAt: at(3, 20) }, now, 0, 'en-US')).toBe('Develops Fri 8 PM · in 3 days');
  });
  it('date rolls more than two days out show the weekday and the days', () => {
    expect(developLine({ ...base, developMode: 'date', developAt: at(3, 20) }, now, undefined, 'en-US')).toBe('Develops Fri 8 PM · in 3 days');
  });
  it('a week or more out shows the date', () => {
    expect(developLine({ ...base, developMode: 'date', developAt: at(7, 20) }, now, undefined, 'en-US')).toBe('Develops Jan 5, 8 PM · in 7 days');
  });
  it('tomorrow, tonight, today', () => {
    expect(developLine({ ...base, developMode: 'date', developAt: at(1, 20) }, now, undefined, 'en-US')).toBe('Develops tomorrow, 8 PM');
    expect(developLine({ ...base, developMode: 'date', developAt: at(0, 20) }, now, undefined, 'en-US')).toBe('Develops tonight, 8 PM');
    expect(developLine({ ...base, developMode: 'date', developAt: at(0, 14) }, now, undefined, 'en-US')).toBe('Develops today, 2 PM');
    expect(developLine({ ...base, developMode: 'date', developAt: at(0, 14, 30) }, now, undefined, 'en-US')).toBe('Develops today, 2:30 PM');
  });
  it('under an hour counts minutes, then any minute, never negative', () => {
    expect(developLine({ ...base, developMode: 'date', developAt: now + 40 * 60_000 }, now, undefined, 'en-US')).toBe('Develops in 40 min');
    expect(developLine({ ...base, developMode: 'date', developAt: now - 1000 }, now, undefined, 'en-US')).toBe('Developing any minute');
    expect(developLine({ ...base, developMode: 'date', developAt: now - 5 * 3600_000 }, now, undefined, 'en-US')).toBe('Developing any minute');
  });
  it('either mode', () => {
    expect(developLine({ ...base, developMode: 'either', developAt: at(3, 20) }, now, undefined, 'en-US')).toBe('Develops Fri 8 PM, or when full');
    expect(developLine({ ...base, developMode: 'either', developAt: at(1, 20) }, now, undefined, 'en-US')).toBe('Develops tomorrow, 8 PM, or when full');
  });
  it('developing, other statuses, bad data', () => {
    expect(developLine({ ...base, status: 'developing', developMode: 'full', developAt: null }, now)).toBe('Developing now');
    expect(developLine({ ...base, status: 'developed', developMode: 'full', developAt: null }, now)).toBe('');
    expect(developLine({ ...base, developMode: 'date', developAt: null }, now, undefined, 'en-US')).toBe('Develops when full · 7 to go');
  });
  it('follows the 24-hour clock', () => {
    expect(developLine({ ...base, developMode: 'date', developAt: at(1, 20) }, now, undefined, 'en-GB')).toBe('Develops tomorrow, 20:00');
    expect(clockTime(at(0, 20), 'en-US')).toBe('8 PM');
  });
  it('fits 40 characters', () => {
    for (const d of [0, 1, 3, 6, 7, 30]) for (const mode of ['date', 'either'] as const) {
      expect(developLine({ ...base, developMode: mode, developAt: at(d, 20, 30) }, now, undefined, 'en-US').length).toBeLessThanOrEqual(40);
    }
  });
  it('calendar days', () => {
    expect(calendarDays(now, at(0, 23))).toBe(0);
    expect(calendarDays(now, at(1, 0, 5))).toBe(1);
  });
});
