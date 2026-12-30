import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Download, WifiOff } from 'lucide-react';
import { useOnline } from '@/hooks/useData';
import { auth } from '@/lib/firebase';
import { fetchPhotoBlob } from '@/lib/photos';
import type { PhotoDoc } from '@shared/types';
import { Button, cx } from './ui';

const BATCH = 10;
const PARALLEL = 3;

const pad = (n: number) => String(n).padStart(2, '0');
const ext = (type: string) => (type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg');
/** `07-2026-12-27.jpg`: frame number, then the day it was shot. */
export function photoFileName(p: Pick<PhotoDoc, 'frame' | 'capturedAt'>, type: string) {
  const d = new Date(p.capturedAt);
  return `${pad(p.frame)}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.${ext(type)}`;
}
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'roll';

interface Got {
  files: File[];
  failed: PhotoDoc[];
}

/** Fetches the originals (a few at a time, in frame order), stopping at once on `signal`. */
async function fetchAll(gid: string, rid: string, photos: PhotoDoc[], signal: AbortSignal, onOne: () => void): Promise<Got> {
  const files: (File | null)[] = new Array(photos.length).fill(null);
  const failed: PhotoDoc[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, photos.length) }, async () => {
      while (next < photos.length && !signal.aborted) {
        const i = next++;
        const p = photos[i];
        try {
          const blob = await fetchPhotoBlob(gid, rid, p.id, 'original', true, signal);
          files[i] = new File([blob], photoFileName(p, blob.type), { type: blob.type || 'image/jpeg', lastModified: p.capturedAt });
        } catch {
          if (!signal.aborted) failed.push(p);
        }
        if (!signal.aborted) onOne();
      }
    }),
  );
  if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
  return { files: files.filter((f): f is File => !!f), failed: failed.sort((a, b) => a.frame - b.frame) };
}

/** The share sheet's "Save Images" puts photos in Photos on iPhone and Android; computers get one ZIP. */
function phoneShares(): boolean {
  try {
    const probe = new File([new Uint8Array([0xff, 0xd8])], 'probe.jpg', { type: 'image/jpeg' });
    return matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [probe] }) && !!navigator.share;
  } catch {
    return false;
  }
}

type State =
  | { at: 'idle'; note?: string }
  | { at: 'getting'; done: number; total: number }
  | { at: 'ready'; from: number; n: number; total: number; first: boolean; last: boolean; hint?: string }
  | { at: 'packing'; total: number }
  | { at: 'all'; total: number; zip: boolean }
  | { at: 'partial'; saved: number; total: number; failed: PhotoDoc[] }
  | { at: 'none' }
  | { at: 'stopped'; saved: number; total: number }
  | { at: 'signedout' };

/**
 * A share sheet takes at most this many photos and this many bytes at once. iPhone refuses (or the
 * page runs out of memory on) a sheet of ten full-size originals, which can be 15 MB each.
 */
const SHEET_MAX_FILES = BATCH;
const SHEET_MAX_BYTES = 24 * 1024 * 1024;

/** Is this error the person closing the share sheet themselves? */
const closedSheet = (e: unknown) => (e as Error)?.name === 'AbortError';

/**
 * "Save all N" on a developed album: every original you can see, full size, decrypted on the
 * phone for encrypted groups. Phones get share sheets of up to 10 (one tap each: the sheet must
 * open inside the tap, so a sheet's photos are always fetched before its button shows); computers
 * get one ZIP.
 */
export default function SaveRoll({ gid, rid, groupName, rollName, photos }: { gid: string; rid: string; groupName: string; rollName: string; photos: PhotoDoc[] }) {
  const online = useOnline();
  const [st, setSt] = useState<State>({ at: 'idle' });
  const [spoken, setSpoken] = useState('');
  const ctl = useRef<AbortController | null>(null);
  const phone = useRef<boolean | null>(null);
  // phone path: photos are fetched ahead in tens; fetched files wait in `pending` until a sheet takes them
  const list = useRef<PhotoDoc[]>([]);
  const next = useRef(0);
  const pending = useRef<File[]>([]);
  const chunk = useRef<File[] | null>(null);
  const loading = useRef<Promise<void> | null>(null);
  const maxFiles = useRef(SHEET_MAX_FILES);
  const savedCount = useRef(0);
  const failedAll = useRef<PhotoDoc[]>([]);
  const total = useRef(photos.length);
  useEffect(() => () => ctl.current?.abort(), []);

  const sorted = [...photos].sort((a, b) => a.frame - b.frame);

  // screen readers hear the line at most once a second while counting
  const line = lineOf(st);
  const lastSpoken = useRef(0);
  useEffect(() => {
    const t = setTimeout(() => {
      lastSpoken.current = Date.now();
      setSpoken(line);
    }, Math.max(0, 1000 - (Date.now() - lastSpoken.current)));
    return () => clearTimeout(t);
  }, [line]);

  const signedOut = () => !auth.currentUser;
  const fail = (e: unknown) => {
    if (closedSheet(e)) return;
    setSt(signedOut() ? { at: 'signedout' } : { at: 'none' });
  };

  /** Phone: fetch the next ten into `pending` (once at a time). */
  function load(signal: AbortSignal, onOne: () => void): Promise<void> {
    loading.current ??= (async () => {
      const from = next.current;
      const slice = list.current.slice(from, from + BATCH);
      next.current = from + slice.length;
      const got = await fetchAll(gid, rid, slice, signal, onOne);
      pending.current.push(...got.files);
      failedAll.current = [...failedAll.current, ...got.failed];
    })().finally(() => {
      loading.current = null;
    });
    return loading.current;
  }

  const nothingLeft = () => !pending.current.length && next.current >= list.current.length && !loading.current;

  /** Takes the next sheet's worth from `pending`: up to the file and byte limits, at least one photo. */
  function takeChunk(): File[] {
    const out: File[] = [];
    let bytes = 0;
    while (pending.current.length && out.length < maxFiles.current) {
      const f = pending.current[0];
      if (out.length && bytes + f.size > SHEET_MAX_BYTES) break;
      out.push(pending.current.shift()!);
      bytes += f.size;
    }
    return out;
  }

  /** Phone: get the next sheet ready (fetching if needed), then show its button. */
  async function prepare(first: boolean, hint?: string) {
    const c = ctl.current;
    if (!c) return;
    try {
      // fill up so a full sheet's worth is waiting, unless everything has been fetched
      while (pending.current.length < maxFiles.current && (next.current < list.current.length || loading.current)) {
        let done = savedCount.current + pending.current.length + failedAll.current.length;
        // say so while we wait: the old sheet's button must not stay up with nothing behind it
        setSt({ at: 'getting', done, total: total.current });
        await load(c.signal, () => setSt({ at: 'getting', done: ++done, total: total.current }));
        if (c.signal.aborted) return;
        if (pending.current.length >= maxFiles.current) break;
      }
      if (c.signal.aborted) return;
      if (!pending.current.length) return finish();
      chunk.current = takeChunk();
      const n = chunk.current.length;
      setSt({ at: 'ready', from: savedCount.current + 1, n, total: total.current, first, last: nothingLeft(), hint });
      // fetch the next ten while this sheet waits for its tap, so the next tap is instant
      if (next.current < list.current.length) void load(c.signal, () => undefined).catch(() => undefined);
    } catch (e) {
      fail(e);
    }
  }

  async function start(photoList: PhotoDoc[]) {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    phone.current = phoneShares();
    total.current = photoList.length;
    failedAll.current = [];
    savedCount.current = 0;
    list.current = photoList;
    next.current = 0;
    pending.current = [];
    chunk.current = null;
    loading.current = null;
    maxFiles.current = SHEET_MAX_FILES;
    let done = 0;
    const tick = () => setSt({ at: 'getting', done: ++done, total: photoList.length });
    setSt({ at: 'getting', done: 0, total: photoList.length });
    if (phone.current) return prepare(true);
    try {
      const got = await fetchAll(gid, rid, photoList, c.signal, tick);
      failedAll.current = got.failed;
      if (!got.files.length) return setSt(signedOut() ? { at: 'signedout' } : { at: 'none' });
      setSt({ at: 'packing', total: photoList.length });
      const { makeZip } = await import('@/lib/zip');
      if (c.signal.aborted) return;
      const zip = await makeZip(got.files.map((f) => ({ name: f.name, data: f, date: new Date(f.lastModified) })));
      if (c.signal.aborted) return;
      download(zip, `filmroll-${slug(groupName)}-${slug(rollName)}.zip`);
      setSt(got.failed.length ? { at: 'partial', saved: got.files.length, total: photoList.length, failed: got.failed } : { at: 'all', total: got.files.length, zip: true });
    } catch (e) {
      fail(e);
    }
  }

  function finish() {
    const failed = failedAll.current;
    if (failed.length) setSt({ at: 'partial', saved: savedCount.current, total: total.current, failed });
    else setSt({ at: 'all', total: savedCount.current, zip: false });
  }

  /** Puts the files back at the front of the queue and offers a smaller sheet, in a fresh tap. */
  function smaller(files: File[], hint: string) {
    maxFiles.current = Math.max(1, Math.ceil(files.length / 2));
    pending.current.unshift(...files);
    chunk.current = takeChunk();
    const n = chunk.current.length;
    const first = savedCount.current === 0;
    setSt({ at: 'ready', from: savedCount.current + 1, n, total: total.current, first, last: nothingLeft(), hint });
  }

  /**
   * Phone: one tap, one share sheet. The sheet opens synchronously inside the tap (no waiting
   * first), because iPhone only opens a share sheet straight from a tap.
   */
  function shareChunk() {
    const files = chunk.current;
    if (!files?.length || !ctl.current) return;
    let sheet: Promise<void>;
    try {
      // a sheet the phone says it can't take is halved before it's tried
      if (files.length > 1 && navigator.canShare && !navigator.canShare({ files })) {
        const keep = files.slice(0, Math.ceil(files.length / 2));
        pending.current.unshift(...files.slice(keep.length));
        maxFiles.current = keep.length;
        chunk.current = keep;
        return shareChunk();
      }
      sheet = navigator.share({ files });
    } catch (e) {
      sheet = Promise.reject(e);
    }
    chunk.current = null;
    sheet.then(
      () => {
        savedCount.current += files.length;
        if (nothingLeft()) return finish();
        void prepare(false);
      },
      (e: unknown) => {
        if (closedSheet(e)) {
          chunk.current = files;
          return setSt({ at: 'ready', from: savedCount.current + 1, n: files.length, total: total.current, first: savedCount.current === 0, last: nothingLeft(), hint: 'Nothing was saved yet.' });
        }
        // the phone refused the sheet (too many, too large, or the tap went stale): never "couldn't load"
        console.warn('FilmRoll: share sheet refused', (e as Error)?.name, (e as Error)?.message);
        if (files.length > 1) return smaller(files, 'Your phone took too many at once. Saving fewer at a time.');
        chunk.current = files;
        setSt({ at: 'ready', from: savedCount.current + 1, n: 1, total: total.current, first: savedCount.current === 0, last: nothingLeft(), hint: 'Your phone didn’t open the share sheet. Tap to try again.' });
      },
    );
  }

  function cancel() {
    ctl.current?.abort();
    ctl.current = null;
    if (phone.current && savedCount.current > 0) setSt({ at: 'stopped', saved: savedCount.current, total: total.current });
    else setSt({ at: 'idle', note: 'Stopped. Nothing was saved.' });
  }

  // the panel goes back to the button a while after a computer's download
  useEffect(() => {
    if (st.at !== 'all' || !st.zip) return;
    const t = setTimeout(() => setSt({ at: 'idle', note: `Saved ${st.total} photos to your downloads.` }), 6000);
    return () => clearTimeout(t);
  }, [st]);

  if (!sorted.length) return null;

  if (st.at === 'idle') {
    return (
      <div className="space-y-2" data-save-roll>
        {online ? (
          <Button size="lg" className="w-full" icon={<Download className="size-5" strokeWidth={1.75} />} onClick={() => void start(sorted)}>
            Save all {sorted.length}
          </Button>
        ) : (
          <div role="button" aria-disabled="true" className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-paper-2 text-label text-ink-soft ring-1 ring-line">
            <WifiOff className="size-5" aria-hidden /> Connect to save photos
          </div>
        )}
        {st.note && <p className="text-center text-small text-ink-soft">{st.note}</p>}
      </div>
    );
  }

  const working = st.at === 'getting' || st.at === 'packing' || st.at === 'ready';
  const progress = st.at === 'getting' ? st.done / st.total
    : st.at === 'packing' ? 1
    : st.at === 'ready' ? (st.from - 1) / st.total
    : st.at === 'all' ? 1
    : st.at === 'partial' || st.at === 'stopped' ? st.saved / st.total
    : 0;
  const icon = st.at === 'ready' && !st.first ? <Check className="size-4 shrink-0 text-ok" aria-hidden />
    : st.at === 'all' ? <Check className="size-4 shrink-0 text-ok" aria-hidden />
    : st.at === 'partial' || st.at === 'none' ? <AlertCircle className="size-4 shrink-0 text-danger" aria-hidden />
    : null;
  let action: { label: string; onClick: () => void } | null = null;
  let hint: string | undefined;
  if (st.at === 'getting' && phone.current) hint = 'Full-size originals, straight to this phone.';
  if (st.at === 'ready') {
    const label = st.first ? (st.n === 1 ? 'Save 1 photo' : `Save ${st.n} photos`) : st.last ? (st.n === 1 ? 'Save the last one' : `Save the last ${st.n}`) : `Save the next ${st.n}`;
    action = { label, onClick: shareChunk };
    hint = st.hint ?? (st.first ? 'Then choose Save in the share sheet.' : undefined);
  }
  if (st.at === 'partial') {
    action = { label: 'Try again', onClick: () => void start(st.failed) };
    hint = `Only the ${st.failed.length} that didn’t load.`;
  }
  if (st.at === 'none') action = { label: 'Try again', onClick: () => void start(failedAll.current.length ? failedAll.current : sorted) };
  if (st.at === 'stopped') action = { label: 'Save the rest', onClick: () => void start(sorted.slice(st.saved)) };

  return (
    <div className="rounded-[22px] bg-cream px-4 pb-4 pt-3 ring-1 ring-inset ring-line" data-save-roll>
      <div className="flex min-h-11 items-center justify-between gap-2">
        {/* the line is the live region; while counting it's busy, so screen readers hear it at most once a second */}
        <p className="flex min-w-0 items-center gap-1.5 text-label text-ink" role="status" aria-live="polite" aria-busy={st.at === 'getting' && line !== spoken ? true : undefined}>
          {icon}
          <span>{line}</span>
        </p>
        {working && st.at !== 'packing' && (
          <button type="button" onClick={cancel} className="-mr-3 h-11 shrink-0 rounded-full px-3 text-label text-ink-soft active:bg-ink/6">Cancel</button>
        )}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-paper-2">
        {/* done is full at once (no slide that the "All N are on your phone" line could beat) */}
        <div className={cx('h-full rounded-full bg-coral-deep', st.at !== 'all' && 'transition-[width] duration-200 motion-reduce:transition-none')} style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      {action && (
        <Button className="mt-3 w-full" icon={st.at === 'ready' ? <Download className="size-5" /> : undefined} onClick={action.onClick}>
          {action.label}
        </Button>
      )}
      {st.at === 'all' && !st.zip && (
        <button type="button" className="mx-auto mt-2 flex h-11 items-center rounded-full px-3 text-label text-ink-soft active:bg-ink/6" onClick={() => setSt({ at: 'idle' })}>Save again</button>
      )}
      {hint && <p className={cx('mt-2 text-center text-caption text-ink-soft')}>{hint}</p>}
    </div>
  );
}

function lineOf(st: State): string {
  switch (st.at) {
    case 'idle': return '';
    case 'getting': return `Getting ${Math.max(1, Math.min(st.total, st.done + 1))} of ${st.total}…`;
    case 'packing': return 'Packing the zip…';
    case 'ready': return st.first ? (st.n === 1 ? `Photo ${st.from} is ready` : `Photos ${st.from}–${st.from + st.n - 1} are ready`) : `Saved ${st.from - 1} of ${st.total}`;
    case 'all': return st.zip ? `Saved ${st.total} photos to your downloads.` : `All ${st.total} are on your phone.`;
    case 'partial': return `Saved ${st.saved} of ${st.total}. ${st.failed.length} couldn’t load.`;
    case 'none': return 'Couldn’t load the photos. Check your signal.';
    case 'stopped': return `Stopped. Saved ${st.saved} of ${st.total}.`;
    case 'signedout': return 'You’re signed out, so saving stopped.';
  }
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
