/**
 * The shutter's own journal. At the press, before any processing, the captured frame is kept on
 * the phone (its own IndexedDB database, so older builds never see it and the queue's version
 * stays put). If the page dies before the processed shot reaches the queue (a reload, a closed
 * tab, a full-page Back), the next launch develops the frame and queues it under the same request
 * id, so the exposure reserved at the press is settled by that upload.
 */
import { PAGE_ID, enqueue, getQueued, isQuotaError, shotLock } from './queue';
import type { PresetId } from '@shared/types';

export interface RawShot {
  /** The shot's request id (also its queue key). */
  id: string;
  uid: string;
  groupId: string;
  rollId: string;
  preset: PresetId;
  dateStamp: boolean;
  seed: number;
  capturedAt: number;
  encrypt: boolean;
  /**
   * The frame as captured (cropped and turned upright), before the film look: a JPEG, or the
   * pixels themselves when the page was going away too fast to encode one.
   */
  frame: Blob | ImageData;
  /** The page that took it. Its Web Lock says whether that page still lives. */
  owner: string;
}

const DB = 'filmroll-raw';
const STORE = 'raw';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
// One connection for the page, kept open: a write at the press (or in an unload handler) goes
// out in the same task, with no wait for a database to open.
let conn: Promise<IDBDatabase> | null = null;
let ready: IDBDatabase | null = null;
const db = () =>
  (conn ??= open().then(
    (d) => {
      d.onclose = () => ((ready = null), (conn = null));
      return (ready = d);
    },
    (e) => ((conn = null), Promise.reject(e)),
  ));

function run<T>(d: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
    // nothing else goes in this transaction: commit now rather than at the end of the task
    if (mode === 'readwrite') t.commit?.();
  });
}
function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  if (ready) {
    try {
      return run(ready, mode, fn);
    } catch {
      /* the connection went away: open it again */
    }
  }
  return db().then((d) => run(d, mode, fn));
}

/** Open the database ahead of the first shot (the camera mounts). */
export function warmRaw() {
  void db().catch(() => undefined);
}

/** Holds the shot's Web Lock until the returned function is called (a no-op without Web Locks). */
export function holdShotLock(id: string): Promise<() => void> {
  return new Promise((held) => {
    if (!navigator.locks) return held(() => undefined);
    navigator.locks
      .request(shotLock(id), () => new Promise<void>((release) => held(release)))
      .catch(() => held(() => undefined));
  });
}

/**
 * A shot pressed but not (yet) kept on the phone: a synchronous mark, set before the frame's write and
 * cleared once the frame (or, later, the shot) is safe. If the page dies with the mark still there (the
 * phone had no room, or the write never landed), the next launch knows a shot was lost: it says so and
 * gives back the exposure its reservation holds, instead of leaving it reserved for 15 minutes.
 */
const UNKEPT = 'filmroll:unkept:';
export interface Unkept { uid: string; groupId: string; rollId: string; at: number; full?: boolean; owner: string }
function setUnkept(id: string, u: Unkept) {
  try {
    localStorage.setItem(UNKEPT + id, JSON.stringify(u));
  } catch {
    /* ignore */
  }
}
export function clearUnkept(id: string) {
  try {
    localStorage.removeItem(UNKEPT + id);
  } catch {
    /* ignore */
  }
}
export function isUnkept(id: string): boolean {
  try {
    return localStorage.getItem(UNKEPT + id) != null;
  } catch {
    return false;
  }
}
export function unkeptShots(): [string, Unkept][] {
  const out: [string, Unkept][] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(UNKEPT)) out.push([k.slice(UNKEPT.length), JSON.parse(localStorage.getItem(k) ?? '{}') as Unkept]);
    }
  } catch {
    /* ignore */
  }
  return out;
}

/** Keep the frame on the phone. Best effort: with no room the shot still saves online (and stays marked unkept). */
export function keepRaw(r: Omit<RawShot, 'owner'>): Promise<void> {
  const mark: Unkept = { uid: r.uid, groupId: r.groupId, rollId: r.rollId, at: Date.now(), owner: PAGE_ID };
  setUnkept(r.id, mark);
  return tx('readwrite', (s) => s.put({ ...r, owner: PAGE_ID })).then(
    () => clearUnkept(r.id),
    (e) => setUnkept(r.id, { ...mark, full: isQuotaError(e) }),
  );
}

/** The canvas the shutter drew, as a JPEG for the journal. */
export function canvasBlob(c: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.95));
}

/** The frame isn't needed any more: the shot is safe elsewhere, saved, undone or lost (its unkept mark goes too). */
export function dropRaw(id: string): Promise<void> {
  clearUnkept(id);
  return tx('readwrite', (s) => s.delete(id)).then(() => undefined, () => undefined);
}

/** Whether the frame of this shot is kept on the phone. */
export function hasRaw(id: string): Promise<boolean> {
  return tx('readonly', (s) => s.getKey(id)).then((k) => k != null, () => false);
}

function listRaw(): Promise<RawShot[]> {
  return tx('readonly', (s) => s.getAll() as IDBRequest<RawShot[]>).catch(() => []);
}

/** Runs `fn` only if no live page holds the shot's lock (and holds it meanwhile). */
export async function ifOrphaned(id: string, fn: () => Promise<void>) {
  if (!navigator.locks) return fn();
  await navigator.locks.request(shotLock(id), { ifAvailable: true }, async (lock) => {
    if (lock) await fn();
  });
}

/**
 * Undo is final at once, also for a page that goes away a moment later: the mark is synchronous
 * (localStorage), so a frame or journal entry whose delete didn't land is never uploaded, and the
 * exposure reserved for it is given back on the next launch.
 */
const UNDONE = 'filmroll:undone:';
export interface Undone { groupId: string; rollId: string; reservationId?: string; at: number }
export function markUndone(id: string, u: Omit<Undone, 'at'>) {
  try {
    localStorage.setItem(UNDONE + id, JSON.stringify({ ...u, at: Date.now() }));
  } catch {
    /* private mode: the deletes still run */
  }
}
export function clearUndone(id: string) {
  try {
    localStorage.removeItem(UNDONE + id);
  } catch {
    /* ignore */
  }
}
export function isUndone(id: string): boolean {
  try {
    return localStorage.getItem(UNDONE + id) != null;
  } catch {
    return false;
  }
}
export function undoneShots(): [string, Undone][] {
  const out: [string, Undone][] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(UNDONE)) out.push([k.slice(UNDONE.length), JSON.parse(localStorage.getItem(k) ?? '{}') as Undone]);
    }
  } catch {
    /* ignore */
  }
  return out;
}

/**
 * The note typed on a shot that isn't saved yet, kept synchronously as it's typed (localStorage), so a
 * caption written in the first moments after the shutter survives a page that dies before the shot's
 * journal entry exists. Whichever upload settles the shot (this page, the next launch) carries it.
 */
const NOTE = 'filmroll:note:';
export interface KeptNote { caption: string; location: string; at: number }
export function keepNote(id: string, caption: string, location: string) {
  try {
    if (caption || location) localStorage.setItem(NOTE + id, JSON.stringify({ caption, location, at: Date.now() } satisfies KeptNote));
    else localStorage.removeItem(NOTE + id);
  } catch {
    /* private mode or full: the journal entry still carries the note once it exists */
  }
}
export function keptNote(id: string): KeptNote | null {
  try {
    const v = localStorage.getItem(NOTE + id);
    return v ? (JSON.parse(v) as KeptNote) : null;
  } catch {
    return null;
  }
}
export function clearNote(id: string) {
  try {
    localStorage.removeItem(NOTE + id);
  } catch {
    /* ignore */
  }
}
/** Notes left behind by shots that are long settled (their shot never needed them). */
function sweepNotes(keep: Set<string>) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k?.startsWith(NOTE)) continue;
      const id = k.slice(NOTE.length);
      const n = keptNote(id);
      if (!keep.has(id) && (!n || Date.now() - n.at > 24 * 60 * 60_000)) localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

let recovering: Promise<number> | null = null;
/**
 * Develop the frames whose page died before their shot reached the queue, and queue them.
 * Runs offline too: the camera then counts them as waiting. Resolves to how many were queued.
 */
export function recoverRaw(uid: string): Promise<number> {
  return (recovering ??= (async () => {
    let queued = 0;
    try {
      const all = await listRaw();
      sweepNotes(new Set(all.map((r) => r.id)));
      const mine = all.filter((r) => r.uid === uid && r.owner !== PAGE_ID);
      if (!mine.length) return 0;
      const { decode, processPhoto } = await import('./image');
      for (const r of mine) {
        await ifOrphaned(r.id, async () => {
          // undone (the delete didn't land), or the processed shot made it to the queue before the page went
          if (isUndone(r.id) || (await getQueued(r.id))) return dropRaw(r.id);
          try {
            const bitmap = r.frame instanceof Blob ? await decode(r.frame) : await createImageBitmap(r.frame);
            const photo = await processPhoto(bitmap, { preset: r.preset, seed: r.seed, dateStamp: r.dateStamp, capturedAt: r.capturedAt });
            bitmap.close();
            // the note typed before the page went (kept as it was typed)
            const note = keptNote(r.id);
            await enqueue({
              id: r.id, uid: r.uid, groupId: r.groupId, rollId: r.rollId, preset: r.preset, capturedAt: r.capturedAt,
              caption: note?.caption ?? '', location: note?.location ?? '', requestId: r.id, photo, queuedAt: Date.now(), attempts: 0, encrypt: r.encrypt,
            });
            queued++;
          } catch {
            // can't develop it (or no room to queue it): try again on the next launch
            return;
          }
          await dropRaw(r.id);
        });
      }
    } finally {
      recovering = null;
    }
    return queued;
  })());
}
