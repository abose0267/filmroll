/**
 * Text on a colour surface (a group theme, a film canister): the surface's own text colour when it
 * reads at 4.5:1, otherwise ink (or cream on a dark surface). Secondary lines are a touch softer
 * only where they still pass at that opacity.
 */
import { GROUP_THEMES } from '@shared/constants';
import type { GroupTheme } from '@shared/types';

const INK = '#2b2622';
/** A surface with SCRIM over it (for tests and the hero). */
export const scrimmed = (bg: string) => over('#000000', bg, 0.25);
const CREAM = '#fff8ef';

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminance([r, g, b]: [number, number, number]) {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
/** WCAG contrast ratio of two colours (#rrggbb). */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(rgb(a)), luminance(rgb(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** `fg` at `alpha` over `bg`, as #rrggbb. */
function over(fg: string, bg: string, alpha: number): string {
  const [f, b] = [rgb(fg), rgb(bg)];
  return '#' + f.map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('');
}

export interface OnTheme {
  /** Text colour for titles and body text. */
  fg: string;
  /** Class for secondary lines: softer where that still reads at 4.5:1, else none. */
  soft: string;
  /** Neither ink nor cream reads at 4.5:1 on this colour: put the text on a scrim (SCRIM). */
  scrim: boolean;
}
/** A band behind small text on a mid-tone surface: with it, white text reads at 4.5:1 or more. */
export const SCRIM = 'rgba(0,0,0,0.25)';

/** The text colour for a surface of colour `bg` whose own text colour is `preferred`. */
export function textOn(bg: string, preferred: string): OnTheme {
  if (contrast(preferred, bg) >= 4.5) return { fg: preferred, soft: contrast(over(preferred, bg, 0.85), bg) >= 4.5 ? 'opacity-[.85]' : '', scrim: false };
  const best = contrast(INK, bg) >= contrast(CREAM, bg) ? INK : CREAM;
  if (contrast(best, bg) >= 4.5) return { fg: best, soft: contrast(over(best, bg, 0.85), bg) >= 4.5 ? 'opacity-[.85]' : '', scrim: false };
  // a mid tone: light text on a darkening band
  return { fg: preferred === INK ? CREAM : preferred, soft: '', scrim: true };
}

export function themeOf(g: { theme?: GroupTheme } | GroupTheme | undefined) {
  const id = typeof g === 'string' ? g : g?.theme;
  return GROUP_THEMES.find((t) => t.id === id) ?? GROUP_THEMES[0];
}

/** A group theme with the text colour to use on it (cream on coral is 2.5:1, so coral gets ink). */
export function textOnTheme(g: { theme?: GroupTheme } | GroupTheme | undefined) {
  const t = themeOf(g);
  return { ...t, ...textOn(t.bg, t.fg) };
}

/** The button on a group-coloured card: filled with the card's text colour; an ink (near-black) fill takes cream text (coral on ink reads muddy). */
export function buttonOnTheme<T extends { bg: string; fg: string }>(t: T): T {
  return luminance(rgb(t.fg)) < 0.05 ? { ...t, bg: CREAM } : t;
}
