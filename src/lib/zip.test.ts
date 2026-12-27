import { describe, expect, it } from 'vitest';
import { crc32, makeZip } from './zip';

/** Reads a stored ZIP back through its central directory. */
function unzip(buf: Uint8Array) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const end = buf.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out: { name: string; data: Uint8Array; crc: number }[] = [];
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nlen));
    const off = v.getUint32(p + 42, true);
    expect(v.getUint32(off, true)).toBe(0x04034b50);
    const lnlen = v.getUint16(off + 26, true);
    const data = buf.subarray(off + 30 + lnlen, off + 30 + lnlen + size);
    out.push({ name, data, crc });
    p += 46 + nlen;
  }
  return out;
}

describe('zip', () => {
  it('crc32 matches the standard check values', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new TextEncoder().encode('hello'))).toBe(0x3610a686);
    expect(crc32(new Uint8Array())).toBe(0);
  });
  it('stores files byte for byte, with names and checksums', async () => {
    const a = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const b = new Uint8Array(70_000).map((_, i) => (i * 31) & 0xff);
    const zip = await makeZip([
      { name: '01-2026-12-27.jpg', data: new Blob([a]), date: new Date(2026, 11, 27, 20, 15) },
      { name: '02-2026-12-28.jpg', data: new Blob([b]) },
    ]);
    const files = unzip(new Uint8Array(await zip.arrayBuffer()));
    expect(files.map((f) => f.name)).toEqual(['01-2026-12-27.jpg', '02-2026-12-28.jpg']);
    expect(Array.from(files[0].data)).toEqual(Array.from(a));
    expect(files[1].data.length).toBe(b.length);
    expect(files[1].crc).toBe(crc32(b));
    expect(zip.type).toBe('application/zip');
  });
  it('an empty archive is just the end record', async () => {
    expect((await makeZip([])).size).toBe(22);
  });
});
