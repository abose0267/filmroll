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
  'Your shot is on the roll now.': 'Your shot is on the roll.',
  'A shot was lost when the app closed: your phone had no room to keep it. Its exposure is free again.': 'Shot lost: phone storage full.',
  'A shot was lost when the app closed: it wasn’t kept in time. Its exposure is free again.': 'Shot lost as the app closed.',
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
  [/^(\d+) shots are on the roll now\.$/, '$1 shots on the roll.'],
  [/^(\d+) shots were lost when the app closed: your phone had no room to keep them\. .*$/, '$1 shots lost: phone full.'],
  [/^(\d+) shots were lost when the app closed\. .*$/, '$1 shots lost as the app closed.'],
  [/^(Develops .+) · in \d+ days$/, '$1'],
  [/^Uploading (\d+) waiting (shots?)…$/, 'Uploading $1 $2…'],
];
export function shortCopy(text: string): string {
  if (SHORT[text]) return SHORT[text];
  for (const [re, to] of PATTERNS) if (re.test(text)) return text.replace(re, to);
  return text;
}

/**
 * The tiny form (large text, the narrowest readouts), used only when the short form still
 * doesn't fit. It keeps the fact that matters, the number above all.
 */
const TINY: Record<string, string> = {
  'Drag the wheel to wind the film': 'Drag the wheel ›',
  'Wind the film to shoot': 'Wind to shoot',
  'Offline · shots wait on this phone': 'Offline · kept here',
  'Saved. No one sees it till it develops.': 'Saved. Hidden till then.',
  'No signal. Kept on this phone for now.': 'No signal · kept here',
  'Kept on this phone. Uploading soon.': 'Kept · uploading soon',
  'Your offline shot is on the roll now.': 'Offline shot added.',
  'Your shot is on the roll now.': 'Shot added.',
  'A shot was lost when the app closed: your phone had no room to keep it. Its exposure is free again.': 'Shot lost · phone full',
  'A shot was lost when the app closed: it wasn’t kept in time. Its exposure is free again.': 'Shot lost.',
  'Shot discarded, the exposure is back.': 'Discarded. Frame back.',
  'A shot didn’t save. Check your signal.': 'Didn’t save. Signal?',
  'Someone took the last frame first.': 'Last frame taken.',
  'Phone storage full. Shot not kept.': 'Phone full. Not kept.',
  'One more memory captured.': 'Memory captured.',
  'Click. That one’s on the roll.': 'Click. On the roll.',
  'Saved for later. No peeking!': 'Saved. No peeking!',
  'No exposures left on this roll.': 'No exposures left',
  'Developing any minute': 'Any minute now',
  'Developing now': 'Developing',
  'Keep winding…': 'Keep winding…',
};
const TINY_PATTERNS: [RegExp, string][] = [
  [/^Develops when full · (\d+) to go$/, '$1 to go · when full'],
  [/^Develops ([^,·]+), [^·]+ · in (\d+) days$/, '$1 · $2 days'],
  [/^Develops (.+) · in (\d+) days$/, '$1 · $2 days'],
  [/^Develops (.+), or when full$/, '$1 or full'],
  [/^Develops (.+)$/, '$1'],
  [/^Offline · (\d+) waiting on this phone$/, 'Offline · $1 waiting'],
  [/^You’re in\. (\d+) shots? left on this roll\.$/, 'You’re in · $1 left'],
  [/^Uploading (\d+) waiting shots?…$/, 'Uploading $1…'],
  [/^(\d+) offline shots are on the roll now\.$/, '$1 offline shots added.'],
  [/^(\d+) shots are on the roll now\.$/, '$1 shots added.'],
  [/^(\d+) shots were lost when the app closed.*$/, '$1 shots lost.'],
  [/^(\d+) left\. Make them count\.$/, '$1 left.'],
];
export function tinyCopy(text: string): string {
  if (TINY[text]) return TINY[text];
  for (const [re, to] of TINY_PATTERNS) if (re.test(text)) return text.replace(re, to);
  return shortCopy(text);
}

/** The forms a readout line can take, longest first (duplicates dropped). */
export function readoutForms(text: string): string[] {
  return [...new Set([text, shortCopy(text), tinyCopy(text)])];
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
