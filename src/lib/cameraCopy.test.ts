import { describe, expect, it } from 'vitest';
import { deniedHint, readoutForms, shortCopy, tinyCopy } from './cameraCopy';

describe('shortCopy', () => {
  it('maps every long line to ≤ 32 characters', () => {
    for (const t of ['Offline · shots wait on this phone', 'Offline · 3 waiting on this phone', 'You’re in. 18 shots left on this roll.', 'You’re in. 1 shot left on this roll.', 'Saved. No one sees it till it develops.', 'No signal. Kept on this phone for now.', 'Kept on this phone. Uploading soon.', 'Your offline shot is on the roll now.', '2 offline shots are on the roll now.', 'Your shot is on the roll now.', '3 shots are on the roll now.', 'A shot was lost when the app closed: your phone had no room to keep it. Its exposure is free again.', 'A shot was lost when the app closed: it wasn’t kept in time. Its exposure is free again.', '2 shots were lost when the app closed: your phone had no room to keep them. Their exposures are free again.', '2 shots were lost when the app closed. Their exposures are free again.', 'Shot discarded, the exposure is back.', 'A shot didn’t save. Check your signal.', 'Phone storage full. Shot not kept.', 'Develops Jan 5, 8:30 PM · in 7 days']) {
      expect(shortCopy(t).length, t).toBeLessThanOrEqual(32);
    }
    expect(shortCopy('You’re in. 18 shots left on this roll.')).toBe('You’re in. 18 shots left.');
    expect(shortCopy('Develops Fri 8 PM · in 3 days')).toBe('Develops Fri 8 PM');
    expect(shortCopy('Wind the film to shoot')).toBe('Wind the film to shoot');
    expect(tinyCopy('Developing now')).toBe('Developing');
    expect(tinyCopy('3 shots are on the roll now.')).toBe('3 shots added.');
  });
});

describe('tinyCopy', () => {
  it('keeps the number and fits the narrowest readout', () => {
    expect(tinyCopy('Develops when full · 11 to go')).toBe('11 to go · when full');
    expect(tinyCopy('Develops Fri 8 PM · in 3 days')).toBe('Fri 8 PM · 3 days');
    expect(tinyCopy('Develops Fri 8 PM, or when full')).toBe('Fri 8 PM or full');
    expect(tinyCopy('Develops tomorrow, 8 PM')).toBe('tomorrow, 8 PM');
    expect(tinyCopy('Drag the wheel to wind the film')).toBe('Drag the wheel ›');
    expect(tinyCopy('Offline · shots wait on this phone')).toBe('Offline · kept here');
    expect(tinyCopy('Offline · 3 waiting on this phone')).toBe('Offline · 3 waiting');
    expect(tinyCopy('You’re in. 12 shots left on this roll.')).toBe('You’re in · 12 left');
    expect(tinyCopy('Uploading 2 waiting shots…')).toBe('Uploading 2…');
    for (const t of ['Saved. No one sees it till it develops.', 'Kept on this phone. Uploading soon.', 'Shot discarded, the exposure is back.', 'Click. That one’s on the roll.', 'Develops Jan 15, 8:30 PM · in 17 days']) {
      expect(tinyCopy(t).length, t).toBeLessThanOrEqual(24);
    }
  });
  it('lists the forms longest first, without repeats', () => {
    expect(readoutForms('Wind the film to shoot')).toEqual(['Wind the film to shoot', 'Wind to shoot']);
    expect(readoutForms('Copied!')).toEqual(['Copied!']);
    expect(readoutForms('Offline · 2 waiting on this phone')).toEqual(['Offline · 2 waiting on this phone', 'Offline · 2 waiting on phone', 'Offline · 2 waiting']);
  });
});

describe('deniedHint', () => {
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const desktop = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
  it('picks the platform', () => {
    expect(deniedHint(safari, false)).toBe('Tap aA › Website Settings › Camera › Allow');
    expect(deniedHint(safari, true)).toBe('Settings › FilmRoll › Camera');
    expect(deniedHint(android, false)).toMatch(/icon left of the address/);
    expect(deniedHint(desktop, false)).toMatch(/icon left of the address/);
    expect(deniedHint(firefox, false)).toBe('Allow the camera in your browser’s settings');
  });
});
