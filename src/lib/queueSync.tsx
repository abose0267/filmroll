/** Uploads shots that waited in the offline queue: on start, when the connection returns, and every minute while any are waiting. */
import { useEffect } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { GroupDoc } from '@shared/types';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/ui';
import { Shot } from './shot';
import { QUEUE_EVENT, listQueued, orphaned, removeQueued, updateQueued } from './queue';
import { listenForeground } from './push';
import { clearNote, clearUndone, dropRaw, isUndone, keptNote, recoverRaw, undoneShots } from './rawShot';
import { api } from './api';

let running = false;

/** Shots queued by an older version don't record it; ask the group (the server refuses plain photos in encrypted groups anyway). */
async function groupEncrypts(gid: string): Promise<boolean> {
  const g = await getDoc(doc(db, 'groups', gid)).catch(() => null);
  return !!(g?.data() as GroupDoc | undefined)?.settings?.e2ee;
}

/**
 * Shots undone just before their page went: drop whatever of them is still on the phone, and give
 * back the exposure their reservation holds (needs a signal; the mark stays until then).
 */
export async function settleUndone(): Promise<void> {
  for (const [id, u] of undoneShots()) {
    await dropRaw(id);
    await removeQueued(id).catch(() => undefined);
    if (!navigator.onLine) continue;
    // Undone before its reservation came back: asking again with the same request id hands back that
    // same reservation (or, if the first ask never arrived, a new one), and both are given back.
    const reservationId = u.reservationId ?? (await api.reserveExposure({ groupId: u.groupId, rollId: u.rollId, requestId: id }).then((r) => r.reservationId, () => null));
    const ok = reservationId ? await api.releaseExposure({ groupId: u.groupId, rollId: u.rollId, reservationId }).then(() => true, () => false) : true;
    // the reservation runs out by itself after a while anyway: don't keep trying for ever
    if (!ok && Date.now() - u.at < 60 * 60_000) continue;
    clearUndone(id);
  }
}

export async function syncQueue(uid: string): Promise<{ saved: number; savedOffline: number; lost: number; left: number }> {
  const out = { saved: 0, savedOffline: 0, lost: 0, left: 0 };
  if (running || !navigator.onLine) return out;
  running = true;
  try {
    // journal entries of shots still live in an open tab (this one or another) aren't ours to send
    for (const q of await orphaned(await listQueued(uid))) {
      // undone just before its page went (the delete didn't land): it never uploads
      if (isUndone(q.id)) {
        await removeQueued(q.id);
        clearNote(q.id);
        continue;
      }
      const s = new Shot({
        uid, groupId: q.groupId, rollId: q.rollId, preset: q.preset, dateStamp: false, capturedAt: q.capturedAt,
        processed: q.photo, requestId: q.requestId, queued: true, encrypt: q.encrypt ?? (await groupEncrypts(q.groupId)), onChange: () => undefined,
      });
      // a journal entry whose page died: the note as last typed there may be newer than the entry's
      const typed = q.owner ? keptNote(q.id) : null;
      const note = { caption: typed?.caption ?? q.caption, location: typed?.location ?? q.location };
      s.setNote(note.caption, note.location);
      await s.start();
      await s.commit();
      s.dispose();
      const snap = s.snapshot;
      if (snap.state === 'saved' || /already added/i.test(snap.error ?? '')) {
        await removeQueued(q.id);
        clearNote(q.id);
        // only the tab that added it says so (another tab racing for the same shot hears "already added");
        // and "offline" only for a shot that really waited for a signal
        if (snap.state === 'saved') {
          if (q.offline) out.savedOffline++;
          else out.saved++;
        }
      } else if (s.networkFailure || (!snap.lost && s.retryable)) {
        // still offline-ish, or the server is having a moment: try again later
        const { owner: _owner, ...rest } = q;
        await updateQueued({ ...rest, ...note, attempts: q.attempts + 1 });
        out.left++;
        break;
      } else {
        // the roll filled up or developed meanwhile, or the shot is too old: it can't go anywhere
        await removeQueued(q.id);
        clearNote(q.id);
        out.lost++;
      }
    }
  } finally {
    running = false;
  }
  return out;
}

export function QueueSync() {
  const { user } = useAuth();
  const toast = useToast();
  useEffect(() => {
    if (!user) return;
    let again: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    // a frame whose page died right after the shutter is developed and queued first (offline too)
    const run = (): Promise<void> =>
      settleUndone().catch(() => undefined).then(() => recoverRaw(user.uid)).catch(() => 0).then(() => syncQueue(user.uid)).then(({ saved, savedOffline, lost, left }) => {
        // still waiting with a signal (the server was busy): try again soon, not on the next tick
        clearTimeout(again);
        tries = left ? tries + 1 : 0;
        if (left && navigator.onLine) again = setTimeout(run, Math.min(60_000, 5000 * 2 ** (tries - 1)));
        if (savedOffline) toast(savedOffline === 1 ? 'Your offline shot is on the roll now.' : `${savedOffline} offline shots are on the roll now.`);
        if (saved) toast(saved === 1 ? 'Your shot is on the roll now.' : `${saved} shots are on the roll now.`);
        if (lost) toast(lost === 1 ? 'A shot taken offline couldn’t be added — the roll had already filled up or developed.' : `${lost} offline shots couldn’t be added — their roll had filled up or developed.`, 'error');
      });
    run();
    const onVis = () => !document.hidden && run();
    // a shot that just joined the queue while there is signal goes up right away (not on the next tick)
    let soon: ReturnType<typeof setTimeout> | undefined;
    const onQueue = () => {
      clearTimeout(soon);
      soon = setTimeout(() => navigator.onLine && run(), 800);
    };
    addEventListener('online', run);
    addEventListener(QUEUE_EVENT, onQueue);
    document.addEventListener('visibilitychange', onVis);
    const t = setInterval(run, 20_000);
    return () => {
      removeEventListener('online', run);
      removeEventListener(QUEUE_EVENT, onQueue);
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(t);
      clearTimeout(soon);
      clearTimeout(again);
    };
  }, [user, toast]);
  return null;
}

/** Pushes that arrive while the app is open show as toasts. */
export function PushForeground() {
  const { user } = useAuth();
  const toast = useToast();
  useEffect(() => {
    if (!user) return;
    let off = () => undefined as void;
    listenForeground((title, body) => toast(body ? `${title} — ${body}` : title)).then((f) => (off = f), () => undefined);
    return () => off();
  }, [user, toast]);
  return null;
}
