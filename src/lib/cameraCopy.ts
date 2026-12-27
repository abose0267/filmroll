/**
 * Camera copy and device settings that are pure logic (unit-tested): the short forms of
 * readout lines for narrow screens, the platform hint for a denied camera, and the
 * per-device flags (kept in localStorage, prefix `filmroll:`; nothing goes to the server).
 */

/** Long readout line → its short form (≤ 32 characters), for readouts too narrow for the long one. */
const SHORT: Record<string, string> = {
  'Offline · shots wait on this phone': 'Offline · shots wait on phone',
  'Saved. No one sees it till it develops.': 'Saved. Hidden till it develops.',
  'No signal. Kept on this phone for now.': 'No signal. Kept on this phone.',
  'Kept on this phone. Uploading soon.': 'Kept on phone. Uploading soon.',
  'Your offline shot is on the roll now.': 'Offline shot is on the roll.',
  'Shot discarded, the exposure is back.': 'Discarded. The exposure is back.',
  'A shot didn’t save. Check your signal.': 'Shot didn’t save. Check signal.',
  'Someone took the last frame first.': 'Someone got the last frame.',
  'Phone storage full. Shot not kept.': 'Phone full. Shot not kept.',
  'Only photos taken just now, please.': 'Only photos taken just now.',
  'Couldn’t read that photo. Try again.': 'Couldn’t read that photo.',
};
const PATTERNS: [RegExp, string][] = [
  [/^Offline · (\d+) waiting on this phone$/, 'Offline · $1 waiting on phone'],
  [/^You’re in\. (\d+) (shots?) left on this roll\.$/, 'You’re in. $1 $2 left.'],
  [/^(\d+) offline shots are on the roll now\.$/, '$1 offline shots on the roll.'],
  [/^(Develops .+) · in \d+ days$/, '$1'],
];
export function shortCopy(text: string): string {
  if (SHORT[text]) return SHORT[text];
  for (const [re, to] of PATTERNS) if (re.test(text)) return text.replace(re, to);
  return text;
}

/** One hint for turning the camera back on, for the platform the person is on. */
export function deniedHint(ua: string, standalone: boolean): string {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua));
  if (ios && standalone) return 'Settings › FilmRoll › Camera';
  if (ios && !/CriOS|FxiOS|EdgiOS/.test(ua)) return 'Tap aA › Website Settings › Camera › Allow';
  if (/Chrome\/|CriOS/.test(ua) && !/Edg\//.test(ua)) return 'Tap the icon left of the address › Permissions › Camera';
  return 'Allow the camera in your browser’s settings';
}

export function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(`filmroll:${key}`);
    return v == null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}
export function writeFlag(key: string, v: boolean) {
  try {
    localStorage.setItem(`filmroll:${key}`, v ? '1' : '0');
  } catch {
    /* private mode */
  }
}
export function readCount(key: string): number {
  try {
    return Number(localStorage.getItem(`filmroll:${key}`)) || 0;
  } catch {
    return 0;
  }
}
export function bumpCount(key: string): number {
  const n = readCount(key) + 1;
  try {
    localStorage.setItem(`filmroll:${key}`, String(n));
  } catch {
    /* private mode */
  }
  return n;
}

/** Device keys. */
export const KEYS = {
  /** Set once the first wind on this device completes: the coach never comes back. */
  coach: 'coach-wind',
  /** Shots taken after winding on this device: "Wind the film to shoot" shows for the first 3. */
  winds: 'winds',
  /** The first saved shot on this device has had its teaching line. */
  firstShot: 'first-shot',
  /** Wind wheel on the left (and in landscape the controls on the left edge). */
  leftHand: 'left-hand',
} as const;
