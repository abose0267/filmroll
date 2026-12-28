import { describe, expect, it } from 'vitest';
import { GROUP_THEMES } from '@shared/constants';
import { PRESETS } from '@shared/presets';
import { contrast, scrimmed, textOn, textOnTheme } from './theme';

describe('textOnTheme', () => {
  it('gives every theme text that reads at 4.5:1', () => {
    for (const t of GROUP_THEMES) expect(contrast(textOnTheme(t.id).fg, t.bg), t.id).toBeGreaterThanOrEqual(4.5);
  });
  it('turns cream on coral into ink', () => {
    expect(textOnTheme('coral').fg).toBe('#2b2622');
    expect(textOnTheme('dusk').fg).toBe(GROUP_THEMES.find((t) => t.id === 'dusk')!.fg);
  });
  it('also covers the film canisters (album hero)', () => {
    for (const p of Object.values(PRESETS)) {
      const o = textOn(p.canister.body, p.canister.text);
      expect(contrast(o.fg, o.scrim ? scrimmed(p.canister.body) : p.canister.body), p.name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
