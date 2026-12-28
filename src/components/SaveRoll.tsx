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
  | { at: 'ready'; batch: number; total: number; hint?: string }
  | { at: 'packing'; total: number }
  | { at: 'saved'; count: number; total: number; next: boolean }
  | { at: 'all'; total: number; zip: boolean }
  | { at: 'partial'; saved: number; total: number; failed: PhotoDoc[] }
  | { at: 'none' }
  | { at: 'stopped'; saved: number; total: number }
  | { at: 'signedout' };

/**
 * "Save all N" on a developed album: every original you can see, full size, decrypted on the
 * phone for encrypted groups. Phones get share-sheet batches of 10 (one tap each, the sheet needs a
 * fresh tap); computers get one ZIP.
 */
export default function SaveRoll({ gid, rid, groupName, rollName, photos }: { gid: string; rid: string; groupName: string; rollName: string; photos: PhotoDoc[] }) {
  const online = useOnline();
  const [st, setSt] = useState<State>({ at: 'idle' });
  const [spoken, setSpoken] = useState('');
  const ctl = useRef<AbortController | null>(null);
  const phone = useRef<boolean | null>(null);
  // phone path: the batches, each fetched once (the next one while the share sheet is open)
  const batches = useRef<Promise<Got>[]>([]);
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
    if ((e as Error)?.name === 'AbortError') return;
    setSt(signedOut() ? { at: 'signedout' } : { at: 'none' });
  };

  /** Phone: get batch i (and keep the promise, so it's fetched once). */
  function batch(list: PhotoDoc[], i: number, signal: AbortSignal, onOne: () => void) {
    batches.current[i] ??= fetchAll(gid, rid, list.slice(i * BATCH, (i + 1) * BATCH), signal, onOne);
    return batches.current[i];
  }

  async function start(list: PhotoDoc[]) {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    phone.current = phoneShares();
    total.current = list.length;
    failedAll.current = [];
    savedCount.current = 0;
    batches.current = [];
    let done = 0;
    const tick = () => setSt({ at: 'getting', done: ++done, total: list.length });
    setSt({ at: 'getting', done: 0, total: list.length });
    try {
      if (phone.current) {
        listRef.current = list;
        const got = await batch(list, 0, c.signal, tick);
        afterBatch(got, 0);
      } else {
        const got = await fetchAll(gid, rid, list, c.signal, tick);
        failedAll.current = got.failed;
        if (!got.files.length) return setSt(signedOut() ? { at: 'signedout' } : { at: 'none' });
        setSt({ at: 'packing', total: list.length });
        const { makeZip } = await import('@/lib/zip');
        if (c.signal.aborted) return;
        const zip = await makeZip(got.files.map((f) => ({ name: f.name, data: f, date: new Date(f.lastModified) })));
        if (c.signal.aborted) return;
        download(zip, `filmroll-${slug(groupName)}-${slug(rollName)}.zip`);
        setSt(got.failed.length ? { at: 'partial', saved: got.files.length, total: list.length, failed: got.failed } : { at: 'all', total: got.files.length, zip: true });
      }
    } catch (e) {
      fail(e);
    }
  }
  const listRef = useRef<PhotoDoc[]>([]);

  function afterBatch(got: Got, i: number) {
    failedAll.current = [...failedAll.current, ...got.failed];
    if (!got.files.length && !got.failed.length) return setSt({ at: 'all', total: savedCount.current, zip: false });
    if (!got.files.length) {
      // nothing in this batch loaded: move on, or finish
      const more = (i + 1) * BATCH < listRef.current.length;
      if (more) return void nextBatch(i + 1);
      return finish();
    }
    setSt({ at: 'ready', batch: i, total: listRef.current.length });
  }

  async function nextBatch(i: number) {
    const c = ctl.current;
    if (!c) return;
    let done = i * BATCH;
    try {
      const p = batch(listRef.current, i, c.signal, () => setSt({ at: 'getting', done: ++done, total: listRef.current.length }));
      const got = await p;
      afterBatch(got, i);
    } catch (e) {
      fail(e);
    }
  }

  function finish() {
    const failed = failedAll.current;
    if (failed.length) setSt({ at: 'partial', saved: savedCount.current, total: total.current, failed });
    else setSt({ at: 'all', total: savedCount.current, zip: false });
  }

  /** Phone: one tap, one share sheet, for the batch that's ready. */
  async function shareBatch(i: number) {
    const c = ctl.current;
    if (!c) return;
    const got = await batches.current[i];
    const list = listRef.current;
    const more = (i + 1) * BATCH < list.length;
    // fetch the next 10 while the sheet is open, so the next tap is instant
    if (more) void batch(list, i + 1, c.signal, () => undefined).catch(() => undefined);
    try {
      await navigator.share({ files: got.files });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return setSt({ at: 'ready', batch: i, total: listRef.current.length, hint: 'Nothing was saved yet.' });
      return fail(e);
    }
    savedCount.current += got.files.length;
    if (!more) return finish();
    setSt({ at: 'saved', count: savedCount.current, total: list.length, next: true });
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

  const working = st.at === 'getting' || st.at === 'packing' || st.at === 'ready' || st.at === 'saved';
  const progress = st.at === 'getting' ? st.done / st.total
    : st.at === 'packing' ? 1
    : st.at === 'ready' ? Math.min(1, ((st.batch + 1) * BATCH) / total.current)
    : st.at === 'saved' ? st.count / st.total
    : st.at === 'all' ? 1
    : st.at === 'partial' || st.at === 'stopped' ? st.saved / st.total
    : 0;
  const icon = st.at === 'saved' || st.at === 'all' ? <Check className="size-4 shrink-0 text-ok" aria-hidden />
    : st.at === 'partial' || st.at === 'none' ? <AlertCircle className="size-4 shrink-0 text-danger" aria-hidden />
    : null;
  let action: { label: string; onClick: () => void } | null = null;
  let hint: string | undefined;
  if (st.at === 'getting' && phone.current) hint = 'Full-size originals, straight to this phone.';
  if (st.at === 'ready') {
    const n = batchSize(st.batch, total.current);
    action = { label: `Save ${n} photos`, onClick: () => void shareBatch(st.batch) };
    hint = st.hint ?? 'Then choose Save in the share sheet.';
  }
  if (st.at === 'saved') {
    const i = Math.ceil(st.count / BATCH);
    const n = batchSize(i, st.total);
    const last = (i + 1) * BATCH >= st.total;
    action = { label: last ? `Save the last ${n}` : `Save the next ${n}`, onClick: () => {
      const got = batches.current.at(i);
      void (got ? got.then((g) => (g.files.length ? shareBatch(i) : afterBatch(g, i)), () => nextBatch(i)) : nextBatch(i));
    } };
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
        <Button className="mt-3 w-full" icon={st.at === 'ready' || st.at === 'saved' ? <Download className="size-5" /> : undefined} onClick={action.onClick}>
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

function batchSize(i: number, total: number) {
  return Math.max(0, Math.min(BATCH, total - i * BATCH));
}

function lineOf(st: State): string {
  switch (st.at) {
    case 'idle': return '';
    case 'getting': return `Getting ${Math.max(1, Math.min(st.total, st.done + 1))} of ${st.total}…`;
    case 'packing': return 'Packing the zip…';
    case 'ready': return `Photos ${st.batch * BATCH + 1}–${st.batch * BATCH + batchSize(st.batch, st.total)} are ready`;
    case 'saved': return `Saved ${st.count} of ${st.total}`;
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
