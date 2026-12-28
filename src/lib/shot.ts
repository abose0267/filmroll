/**
 * One exposure, from shutter to saved. The shutter is final: processing,
 * reservation and upload start immediately in the background, the user gets a
 * short undo window, and the shot is committed when the window closes (or they
 * tap Done). The note (caption/location) can be added after committing.
 */
import { ref, uploadBytesResumable, type UploadTask } from 'firebase/storage';
import { storage } from './firebase';
import { api, errorCode, errorMessage } from './api';
import { processPhoto, type ProcessedPhoto } from './image';
import { randomRequestId } from './format';
import { PAGE_ID, enqueue, getQueued, isNetworkError, isQuotaError, isRetryable, removeQueued, updateQueued, type QueuedShot } from './queue';
import { clearNote, clearUndone, dropRaw, holdShotLock, keepNote, markUndone } from './rawShot';
import { sealBlob, sealNote, senderKey } from './e2ee';
import { SEALED_CONTENT_TYPE } from '@shared/sealed';
import { MAX_PENDING_PER_USER } from '@shared/constants';
import type { PresetId } from '@shared/types';

export type ShotState = 'working' | 'uploaded' | 'committing' | 'saved' | 'queued' | 'cancelled' | 'failed';

export interface ShotSnapshot {
  state: ShotState;
  progress: number;
  error: string | null;
  /** The roll filled up or developed before this shot could be added. */
  lost: boolean;
  photoId: string | null;
  remaining: number | null;
  rollStatus: string | null;
  /** The last failure was a lost connection: the shot will be kept on this phone. */
  network: boolean;
  /** The phone had no room to keep the shot: it's gone, and its exposure is given back. */
  storageFull: boolean;
  /** The processed shot is in the phone's storage (its journal entry, or the queue). */
  kept: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Resolves once the browser says it's offline (at once if it already is). */
function whenOffline(): Promise<void> {
  return new Promise((resolve) => {
    if (!navigator.onLine) return resolve();
    addEventListener('offline', () => resolve(), { once: true });
  });
}
let persistAsked = false;

/**
 * The server holds at most MAX_PENDING_PER_USER unfinished exposures per person. Shots taken
 * faster than they save wait here for a free one instead of being turned away.
 */
let reserving = 0;
const waitingForSlot: (() => void)[] = [];
function takeSlot(): Promise<void> {
  if (reserving < MAX_PENDING_PER_USER) {
    reserving++;
    return Promise.resolve();
  }
  return new Promise((r) => waitingForSlot.push(() => (reserving++, r())));
}
function giveSlot() {
  reserving = Math.max(0, reserving - 1);
  waitingForSlot.shift()?.();
}

interface Options {
  uid: string;
  groupId: string;
  rollId: string;
  preset: PresetId;
  dateStamp: boolean;
  seed?: number;
  capturedAt: number;
  /** Raw capture (processed in the pipeline)… */
  source?: ImageBitmap;
  /** …or an already-processed shot (from the offline queue). */
  processed?: ProcessedPhoto;
  /** Reuse a request id so retries keep the same exposure reservation. */
  requestId?: string;
  /** No connection: process now, keep on the device at commit. */
  offline?: boolean;
  /** Uploading a shot that waited in the offline queue (server allows an older capture time). */
  queued?: boolean;
  /** The group uses end-to-end encryption: seal the photo and note on the phone. */
  encrypt?: boolean;
  /** The shot's Web Lock, taken at the shutter press (see rawShot.ts). */
  lock?: Promise<() => void>;
  /** The raw frame being kept on the phone since the press; dropped once the processed shot is safe. */
  raw?: Promise<unknown>;
  onChange: (s: ShotSnapshot) => void;
}

export class Shot {
  private o: Options;
  private snap: ShotSnapshot = { state: 'working', progress: 0, error: null, lost: false, photoId: null, remaining: null, rollStatus: null, network: false, storageFull: false, kept: false };
  private requestId = randomRequestId();
  /** The shot's key in the on-device queue (its journal entry, then its waiting entry). Never changes. */
  private journalId: string;
  private journaled = false;
  private lockP: Promise<() => void> | null = null;
  private unlock: (() => void) | null = null;
  private processing: Promise<void> | null = null;
  private journaling: Promise<void> | null = null;
  private reservation: { reservationId: string; uploadPrefix: string } | null = null;
  private processed: ProcessedPhoto | null = null;
  private tasks: UploadTask[] = [];
  private pipeline: Promise<void> | null = null;
  private commitP: Promise<void> | null = null;
  private note = { caption: '', location: '' };
  private savedNote = { caption: '', location: '' };
  /** This device's key for the roll; photos and notes are sealed with it before they leave the phone. */
  private key: Awaited<ReturnType<typeof senderKey>> | null = null;

  constructor(o: Options) {
    this.o = o;
    if (o.processed) this.processed = o.processed;
    if (o.requestId) this.requestId = o.requestId;
    this.journalId = this.requestId;
    this.lockP = o.lock ?? null;
  }

  get snapshot() {
    return this.snap;
  }

  private set(p: Partial<ShotSnapshot>) {
    this.snap = { ...this.snap, ...p };
    // done with the server's exposure slot: saved, undone, kept on the phone, or lost
    const s = this.snap;
    if (this.hasSlot && (s.state === 'saved' || s.state === 'cancelled' || s.state === 'queued' || (s.state === 'failed' && (s.lost || s.storageFull)))) {
      this.hasSlot = false;
      giveSlot();
    }
    this.o.onChange(this.snap);
  }

  private hasSlot = false;
  /** Done with this shot here (the queue keeps it, or it failed for good): free its exposure slot. */
  dispose() {
    if (!this.hasSlot) return;
    this.hasSlot = false;
    giveSlot();
  }
  private async slot() {
    if (this.hasSlot) return;
    await takeSlot();
    this.hasSlot = true;
    if (this.isStopped()) {
      // undone or kept on the phone while waiting
      this.hasSlot = false;
      giveSlot();
    }
  }

  /** Process → reserve → upload. Safe to call again after a failure (resumes). */
  start(): Promise<void> {
    this.pipeline = this.run().catch((e) => this.fail(e));
    return this.pipeline;
  }

  private async run() {
    if (this.isStopped()) return;
    this.set({ state: 'working', error: null, network: false });
    const t0 = performance.now();
    // Reserve the exposure while the photo is still being processed (not possible offline).
    const reserving = this.o.offline ? null : this.reservation ? Promise.resolve(this.reservation) : this.slot().then(() => api.reserveExposure({ groupId: this.o.groupId, rollId: this.o.rollId, requestId: this.requestId }));
    reserving?.catch(() => undefined); // surfaced below
    const keying = this.o.offline || !this.o.encrypt ? null : this.key ? Promise.resolve(this.key) : senderKey(this.o.uid, this.o.groupId, this.o.rollId);
    keying?.catch(() => undefined);
    if (!this.processed && this.o.source) {
      const source = this.o.source;
      this.processing ??= processPhoto(source, { preset: this.o.preset, seed: this.o.seed ?? 7, dateStamp: this.o.dateStamp, capturedAt: this.o.capturedAt }).then((p) => {
        this.processed = p;
        source.close(); // the original pixels are no longer needed; nobody sees the shot until it develops
      });
      await this.processing;
    }
    // From here on a reload, a closed tab or a crash can't lose the shot: it's in the phone's queue.
    if (!this.o.queued) await (this.journaling ??= this.journal());
    if (this.isStopped()) {
      // undone meanwhile: give back the exposure the reservation in flight is about to hold
      if (this.isCancelled() && reserving) {
        this.reservation = await reserving.catch(() => null);
        if (this.reservation) markUndone(this.journalId, { groupId: this.o.groupId, rollId: this.o.rollId, reservationId: this.reservation.reservationId });
        await this.release();
        clearUndone(this.journalId);
      }
      return;
    }
    if (!reserving) {
      // offline: the shot is ready to be kept on the device when committed
      if (!this.isCancelled()) this.set({ state: 'uploaded', progress: 1 });
      return;
    }
    const t1 = performance.now();
    this.reservation = await reserving;
    this.key = keying ? await keying : null;
    const t2 = performance.now();
    if (this.isCancelled()) {
      markUndone(this.journalId, { groupId: this.o.groupId, rollId: this.o.rollId, reservationId: this.reservation.reservationId });
      await this.release();
      return clearUndone(this.journalId);
    }
    if (this.isStopped()) return;
    const prefix = this.reservation.uploadPrefix;
    const ph = this.processed;
    if (!ph) throw new Error('Nothing to upload.');
    // End-to-end encryption (when the group has it on): only sealed bytes are uploaded.
    const { groupId: g, rollId: r } = this.o;
    const key = this.key;
    const parts = await Promise.all((['thumb', 'display', 'original'] as const).map(async (v) => [v, key ? await sealBlob(key, ph[v].blob, g, r, v) : ph[v].blob] as const));
    const total = parts.reduce((s, [, b]) => s + b.size, 0);
    const sent: Record<string, number> = {};
    // All three files upload in parallel, each with its own retries.
    await Promise.all(parts.map(async ([name, blob]) => {
      for (let tries = 0; ; tries++) {
        try {
          const task = uploadBytesResumable(ref(storage, prefix + name), blob, { contentType: key ? SEALED_CONTENT_TYPE : 'image/jpeg', cacheControl: 'private, no-store' });
          this.tasks.push(task);
          task.on('state_changed', (s) => {
            sent[name] = s.bytesTransferred;
            this.set({ progress: Object.values(sent).reduce((a, b) => a + b, 0) / total });
          });
          await task;
          return;
        } catch (e) {
          if (this.isStopped()) return;
          if (tries >= 2 || errorCode(e) === 'storage/unauthorized') throw e;
          await new Promise((r) => setTimeout(r, 1000 * (tries + 1)));
        }
      }
    }));
    if (this.isStopped()) return;
    this.set({ state: 'uploaded', progress: 1 });
    this.timings = { process: t1 - t0, reserveWait: t2 - t1, upload: performance.now() - t2, bytes: total };
    if (import.meta.env.DEV) console.debug('[shot] pipeline', this.timings);
  }

  /** Step durations (ms) for diagnosing slow saves. */
  timings: Record<string, number> = {};

  private isCancelled() {
    return this.snap.state === 'cancelled';
  }
  /** Nothing more to do here: undone, kept on the phone or already saved. */
  private isStopped() {
    return this.snap.state === 'cancelled' || this.snap.state === 'queued' || this.snap.state === 'saved';
  }

  /** Write (or refresh) the journal entry: the processed shot, owned by this page while it's live here. */
  private async journal() {
    if (!this.processed || this.isStopped()) return;
    try {
      await this.holdLock();
      if (this.isStopped()) return this.release_lock();
      await updateQueued({ ...this.record(), owner: PAGE_ID });
      this.journaled = true;
      if (!this.isStopped()) this.set({ kept: true });
      // undone (or saved) while the write was in flight
      if (this.isCancelled() || this.snap.state === 'saved') await this.forget();
      else await this.dropRawFrame(); // the processed shot keeps it from here on
    } catch {
      /* no room to journal: the shot still saves online (and the raw frame stays as its journal) */
    }
  }

  private async holdLock() {
    if (this.unlock) return;
    const p = (this.lockP ??= holdShotLock(this.journalId));
    const unlock = await p;
    if (this.lockP !== p) return unlock(); // released while it was being taken
    this.unlock = unlock;
  }

  /** The frame kept at the press isn't needed once the processed shot is safe (or gone). */
  private async dropRawFrame() {
    if (!this.o.raw) return;
    const raw = this.o.raw;
    this.o.raw = undefined;
    await raw.catch(() => undefined);
    await dropRaw(this.journalId);
  }

  private record(): QueuedShot {
    return {
      id: this.journalId, uid: this.o.uid, groupId: this.o.groupId, rollId: this.o.rollId, preset: this.o.preset, capturedAt: this.o.capturedAt,
      caption: this.note.caption, location: this.note.location, requestId: this.requestId, photo: this.processed!, queuedAt: Date.now(), attempts: 0, encrypt: !!this.o.encrypt,
    };
  }

  /** The shot no longer needs its journal entry (saved, undone or lost). */
  private async forget() {
    clearNote(this.journalId);
    await this.dropRawFrame();
    this.release_lock();
    if (!this.journaled) return;
    this.journaled = false;
    await removeQueued(this.journalId).catch(() => undefined);
  }
  private release_lock() {
    const p = this.lockP;
    this.lockP = null;
    this.unlock?.();
    this.unlock = null;
    void p?.then((u) => u());
  }

  /** Before the page goes away: put the latest note in the journal (best effort). */
  persistNote() {
    if (this.journaled && this.processed && !this.isStopped()) this.journaling = (this.journaling ?? Promise.resolve()).then(() => (this.journaled && this.processed && !this.isStopped() ? updateQueued({ ...this.record(), owner: PAGE_ID }) : undefined)).catch(() => undefined);
  }

  private fail(e: unknown) {
    if (this.isStopped()) return;
    const code = errorCode(e);
    const msg = errorMessage(e);
    this.lastErr = { code, message: (e as Error)?.message ?? msg };
    if (code === 'functions/deadline-exceeded') this.reset(); // reservation expired: start over with a fresh exposure
    const lost = (code === 'functions/resource-exhausted' && /No exposures left/.test(msg)) || (code === 'functions/failed-precondition' && /developed|isn.t taking/i.test(msg));
    this.set({ state: 'failed', error: lost ? 'Someone just took the last shot, so this one didn’t make it onto the roll.' : msg, lost, network: !lost && isNetworkError(code, this.lastErr.message) });
    if (lost) void this.forget();
  }

  private reset() {
    this.reservation = null;
    this.requestId = randomRequestId();
  }

  /** Undo inside the window: stop uploads and give the exposure back. */
  async cancel() {
    if (this.snap.state === 'saved' || this.snap.state === 'committing') return false;
    const wasQueued = this.snap.state === 'queued';
    // undone for good from this moment, even if the page goes before the deletes below land
    markUndone(this.journalId, { groupId: this.o.groupId, rollId: this.o.rollId, reservationId: this.reservation?.reservationId });
    this.set({ state: 'cancelled' });
    this.tasks.forEach((t) => t.cancel());
    if (wasQueued) this.journaled = true; // its waiting entry goes too
    await this.forget();
    const pending = !this.reservation && this.pipeline != null && !this.o.offline;
    await this.release();
    // a reservation still in flight is given back by run(), which clears the mark then
    if (!pending) clearUndone(this.journalId);
    return true;
  }

  private async release() {
    if (!this.reservation) return;
    const r = this.reservation;
    this.reservation = null;
    await api.releaseExposure({ groupId: this.o.groupId, rollId: this.o.rollId, reservationId: r.reservationId }).catch(() => undefined);
  }

  setNote(caption: string, location: string) {
    this.note = { caption, location };
    // a live shot not yet on the roll: keep the note at once, where a page that dies now can't lose it
    // (the queue's own uploads pass `queued` and carry their note already)
    if (!this.o.queued && this.snap.state !== 'saved' && this.snap.state !== 'cancelled') keepNote(this.journalId, caption, location);
  }

  /**
   * Commit, and keep the shot on this phone unless the answer is a definite no: no connection,
   * or a server hiccup that outlasts a couple of retries, both end up in the queue, which retries by itself.
   */
  async commitOrKeep(): Promise<void> {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) {
        await sleep(1500 * attempt);
        this.retry();
      }
      await this.commit();
      const s = this.snap;
      if (s.state !== 'failed' || s.lost || s.storageFull || this.isStopped()) return;
      if (this.networkFailure) break;
      if (!this.lastErr || !isRetryable(this.lastErr.code, this.lastErr.message)) break;
    }
    try {
      if (this.snap.state === 'failed' && !this.snap.lost && !this.snap.storageFull) await this.toQueue();
    } finally {
      if (this.snap.state === 'failed') this.dispose();
    }
  }

  /** Finalize the exposure (waits for the upload). Idempotent. */
  commit(): Promise<void> {
    if (this.isCancelled()) return Promise.resolve();
    this.commitP ??= (async () => {
      // No connection: don't wait on uploads that can't finish, keep the shot on the phone.
      await Promise.race([this.pipeline, this.o.queued ? new Promise(() => undefined) : whenOffline()]);
      if (!this.o.queued && !navigator.onLine && !this.isStopped()) {
        await this.processing;
        return this.toQueue();
      }
      await this.pipeline;
      if (this.snap.state === 'queued') return;
      if (this.snap.state === 'failed' || this.isCancelled()) {
        this.commitP = null;
        return;
      }
      if (this.o.offline) return this.toQueue();
      this.set({ state: 'committing' });
      const p = this.processed!;
      const size = (k: keyof ProcessedPhoto) => ({ width: p[k].width, height: p[k].height });
      try {
        const tf = performance.now();
        const note = this.key
          ? { e2ee: { keyId: this.key.keyId }, noteEnc: await sealNote(this.key, this.o.groupId, this.o.rollId, this.note) }
          : { caption: this.note.caption, location: this.note.location };
        const out = await api.finalizeExposure({
          groupId: this.o.groupId, rollId: this.o.rollId, reservationId: this.reservation!.reservationId,
          ...note, capturedAt: this.o.capturedAt, clientNow: Date.now(), preset: this.o.preset, queued: !!this.o.queued,
          sizes: { original: size('original'), display: size('display'), thumb: size('thumb') },
        });
        this.timings.finalize = performance.now() - tf;
        if (import.meta.env.DEV) console.debug('[shot] saved', this.timings);
        this.savedNote = { ...this.note };
        this.processed = null; // drop every local copy of the hidden photo
        this.set({ state: 'saved', photoId: out.photoId, remaining: out.remaining, rollStatus: out.status });
        await this.forget();
      } catch (e) {
        this.commitP = null;
        this.fail(e);
      }
    })();
    return this.commitP;
  }

  /** After saving: push a changed note to the server. */
  async saveNote() {
    if (this.snap.state === 'queued') {
      // kept on the phone: the note goes with it when it uploads
      const q = await getQueued(this.journalId);
      if (q && (q.caption !== this.note.caption || q.location !== this.note.location)) await updateQueued({ ...q, ...this.note });
      return;
    }
    if (this.snap.state !== 'saved' || !this.snap.photoId) return;
    if (this.note.caption === this.savedNote.caption && this.note.location === this.savedNote.location) return;
    const note = this.key ? { noteEnc: await sealNote(this.key, this.o.groupId, this.o.rollId, this.note) } : { ...this.note };
    await api.setPhotoNote({ groupId: this.o.groupId, rollId: this.o.rollId, photoId: this.snap.photoId, ...note });
    this.savedNote = { ...this.note };
  }

  /** True when the last failure was a lost connection (worth keeping on the device). */
  get networkFailure() {
    return this.snap.state === 'failed' && !this.snap.lost && this.lastErr != null && isNetworkError(this.lastErr.code, this.lastErr.message);
  }
  private lastErr: { code: string; message: string } | null = null;

  /** True when the last failure was a server hiccup worth retrying later. */
  get retryable() {
    return this.snap.state === 'failed' && !this.snap.lost && this.lastErr != null && isRetryable(this.lastErr.code, this.lastErr.message);
  }

  /** Keep the processed shot on this device; it uploads when the connection is back. */
  async toQueue(): Promise<void> {
    // the journal entry is written first, so this write (without an owner) always lands last
    await this.journaling;
    if (!this.processed || this.isStopped()) return;
    this.tasks.forEach((t) => t.cancel());
    try {
      // same key as the journal entry, now without an owner: an ordinary waiting shot
      await enqueue({ ...this.record(), offline: !!this.o.offline || !navigator.onLine || this.networkFailure });
    } catch (e) {
      if (!isQuotaError(e)) throw e;
      this.set({ state: 'failed', error: 'Phone storage full. Shot not kept.', lost: false, network: false, storageFull: true, kept: false });
      this.processed = null;
      await this.forget();
      await this.release();
      return;
    }
    this.journaled = false;
    this.processed = null;
    this.set({ state: 'queued', error: null, kept: true });
    // the raw frame goes once its own write is done (the waiting entry keeps the shot meanwhile)
    await this.dropRawFrame();
    this.release_lock();
    // ask the browser not to clear the queue when space runs low (once)
    if (!persistAsked) {
      persistAsked = true;
      void navigator.storage?.persist?.().catch(() => undefined);
    }
  }

  /** Retry after a failure (keeps the processed photo and any live reservation). */
  retry() {
    if (this.snap.state !== 'failed' || this.snap.lost) return;
    this.start();
  }
}
