import { describe, expect, it } from 'vitest';
import { qrMatrix, rsRemainder } from './qr';

describe('qr', () => {
  it('Reed–Solomon matches the standard example (HELLO WORLD, 1-M)', () => {
    // ISO 18004 annex example: data codewords for "HELLO WORLD" at 1-M and its 10 ECC codewords
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    // the degree-10 generator polynomial (without its leading 1)
    const ecc = rsRemainder(data, [216, 194, 159, 111, 199, 94, 95, 113, 157, 193]);
    expect(ecc).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });
  it('sizes by length and draws the finder patterns', () => {
    const m = qrMatrix('https://arkaprabho.com/filmroll/join/ABCD2345');
    expect(m.length).toBe(33); // 46 bytes: version 4
    const finder = (x0: number, y0: number) => [0, 1, 2, 3, 4, 5, 6].every((i) => m[y0][x0 + i] && m[y0 + 6][x0 + i] && m[y0 + i][x0] && m[y0 + i][x0 + 6]);
    expect(finder(0, 0) && finder(m.length - 7, 0) && finder(0, m.length - 7)).toBe(true);
    expect(m[m.length - 8][8]).toBe(true); // the dark module
    expect(qrMatrix('hi').length).toBe(21);
  });
  it('refuses text past version 10', () => {
    expect(() => qrMatrix('x'.repeat(300))).toThrow();
  });
});
