/**
 * Offline shots. When there's no connection (or a save keeps failing because
 * of the network) the processed shot is kept on this device in IndexedDB and
 * uploaded automatically when the connection returns.
 */
import { useEffect, useState } from 'react';
import type { ProcessedPhoto } from './image';
import type { PresetId } from '@shared/types';

export interface QueuedShot {
  id: string;
  uid: string;
  groupId: string;
  rollId: string;
  preset: PresetId;
  capturedAt: number;
  caption: string;
  location: string;
  /** Stable request id so retries reuse the same exposure reservation. */
  requestId: string;
  photo: ProcessedPhoto;
  queuedAt: number;
  attempts: number;
  /** Seal it before upload (the group uses end-to-end encryption). */
  encrypt?: boolean;
  /**
   * Set while a shot is still live on the page that took it (the undo window, or saving after Done):
   * that page's id. The record is the shot's journal, so a reload or a closed tab can't lose it.
   * Older versions ignore the field and simply upload it.
   */
  owner?: string;
  /** Kept because there was no signal (not a server hiccup or a page that went): says "offline" when it lands. */
  offline?: boolean;
}

/** This page load. Journal records it owns are the camera's own business, not "waiting" shots. */
export const PAGE_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);

/** The Web Lock a live shot holds, so other tabs (and the next page load) know whether its owner is gone. */
export const shotLock = (id: string) => `filmroll-shot-${id}`;

/** Journal records whose page is gone (its lock was released) are ordinary waiting shots. */
export async function orphaned(items: QueuedShot[]): Promise<QueuedShot[]> {
  const owned = items.filter((q) => q.owner && q.owner !== PAGE_ID);
  if (!owned.length) return items.filter((q) => q.owner !== PAGE_ID);
  let held = new Set<string>();
  try {
    const s = await navigator.locks?.query();
    held = new Set((s?.held ?? []).map((l) => l.name ?? ''));
  } catch {
    /* no Web Locks: treat other pages' records as orphaned */
  }
  return items.filter((q) => q.owner !== PAGE_ID && !(q.owner && held.has(shotLock(q.id))));
}

const DB = 'filmroll';
const STORE = 'queue';
export const QUEUE_EVENT = 'filmroll:queue';
const EVENT = QUEUE_EVENT;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const r = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(r.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

const changed = () => dispatchEvent(new Event(EVENT));

export async function enqueue(item: QueuedShot): Promise<void> {
  await tx('readwrite', (s) => s.put(item));
  changed();
}

export async function listQueued(uid: string): Promise<QueuedShot[]> {
  try {
    const all = (await tx('readonly', (s) => s.getAll())) as QueuedShot[];
    return all.filter((q) => q.uid === uid).sort((a, b) => a.capturedAt - b.capturedAt);
  } catch {
    return [];
  }
}

export async function updateQueued(item: QueuedShot): Promise<void> {
  await tx('readwrite', (s) => s.put(item));
}

export async function getQueued(id: string): Promise<QueuedShot | undefined> {
  try {
    return (await tx('readonly', (s) => s.get(id))) as QueuedShot | undefined;
  } catch {
    return undefined;
  }
}

export async function removeQueued(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
  changed();
}

/** Live list of this user's waiting shots. */
export function useQueue(uid: string | undefined): QueuedShot[] {
  const [items, setItems] = useState<QueuedShot[]>([]);
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    // the camera counts its own live shots; everything else (other tabs' too) is waiting
    const load = () => listQueued(uid).then((q) => alive && setItems(q.filter((x) => x.owner !== PAGE_ID)));
    load();
    addEventListener(EVENT, load);
    return () => {
      alive = false;
      removeEventListener(EVENT, load);
    };
  }, [uid]);
  return items;
}

export function notifyQueueChanged() {
  changed();
}

/** IndexedDB refused the write because the phone's storage is full. */
export function isQuotaError(e: unknown): boolean {
  const n = (e as { name?: string } | null)?.name ?? '';
  return n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/**
 * Worth trying again later, as opposed to a definite no: server hiccups (5xx, timeouts) and
 * "slow down / finish your other upload first" (too many shots saving at once). A full roll is a
 * definite no; callers check that first.
 */
export function isRetryable(code: string, message: string): boolean {
  return isNetworkError(code, message) || ['functions/internal', 'functions/unknown', 'functions/unavailable', 'functions/deadline-exceeded', 'functions/resource-exhausted', 'internal', 'unknown'].includes(code);
}

/** Errors that mean "no connection" rather than "the server said no". */
export function isNetworkError(code: string, message: string): boolean {
  return !navigator.onLine || ['functions/unavailable', 'functions/deadline-exceeded-network', 'storage/retry-limit-exceeded', 'storage/unknown', 'unavailable'].includes(code) || /network|offline|Failed to fetch/i.test(message);
}
