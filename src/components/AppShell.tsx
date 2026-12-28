import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { doc, updateDoc } from 'firebase/firestore';
import { useAuth } from '@/hooks/useAuth';
import { db } from '@/lib/firebase';
import { markSeen, seen } from '@/lib/format';
import { KEYS, readFlag } from '@/lib/cameraCopy';
import { Bell, UsersRound, WifiOff, X } from 'lucide-react';
import { useNotifications, useOnline } from '@/hooks/useData';
import { Avatar, cx, useToastsSunk } from './ui';
import { useViewportLandscape } from '@/lib/orientation';
import { ShutterFace, type ShutterFaceKind } from './Shutter';

/**
 * The camera on the home tab hands its shutter to the big center button, so the
 * tab bar's camera button *is* the shutter while you're looking through it. On
 * the note screen the same button saves the shot (✓), so both taps land on the
 * same spot.
 */
export interface NavShutter {
  kind: 'shutter' | 'save';
  ready: boolean;
  /** save: still arming (a ring sweeps round; taps are ignored). */
  arming?: boolean;
  label: string;
  /** shutter: nothing left to shoot (end of roll, roll developed): it ignores taps. */
  inert?: boolean;
  fire: () => void;
}
const ShutterCtx = createContext<(s: NavShutter | null) => void>(() => undefined);
/** True while the first-run tutorial is on screen (the camera's coach waits for it). */
const TutorialCtx = createContext(false);
export const useTutorialOpen = () => useContext(TutorialCtx);

/** Unread Activity, for the tab bar's badge, the landscape rail and the home-screen icon. */
function useUnread() {
  const { data: notes } = useNotifications();
  return notes.filter((n) => !n.read).length;
}

function Badge({ n, dark }: { n: number; dark?: boolean }) {
  if (!n) return null;
  // cream on the dark bar; ink on coral on the light one (cream on coral was too faint)
  return <span className={cx('absolute -right-2.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[12px] font-bold leading-5', dark ? 'bg-cream text-body' : 'bg-coral text-ink')}>{n > 9 ? '9+' : n}</span>;
}

export function useNavShutter(s: NavShutter | null) {
  const set = useContext(ShutterCtx);
  const { kind, ready, arming, label, inert, fire } = s ?? {};
  useEffect(() => {
    set(fire ? { kind: kind ?? 'shutter', ready: !!ready, arming, label: label ?? 'Take photo', inert, fire } : null);
  }, [set, kind, ready, arming, label, inert, fire]);
  useEffect(() => () => set(null), [set]);
}

function Tab({ to, label, icon, badge, dark }: { to: string; label: string; icon: React.ReactNode; badge?: number; dark?: boolean }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cx('relative flex h-full flex-1 flex-col items-center justify-center gap-0.5 text-[12px] font-semibold transition-colors', dark ? (isActive ? 'text-cream' : 'text-cream/65') : isActive ? 'text-ink' : 'text-ink-faint')
      }
    >
      <span className="relative">
        {icon}
        <Badge n={badge ?? 0} dark={dark} />
      </span>
      {label}
    </NavLink>
  );
}

/** Center tab: goes to the camera, and is the shutter (or the ✓ that saves a shot) once you're there. */
function CameraTab({ shutter, onHome, dark }: { shutter: NavShutter | null; onHome: boolean; dark: boolean }) {
  if (onHome && shutter) {
    const save = shutter.kind === 'save';
    const face: ShutterFaceKind = save ? (shutter.ready ? 'saveArmed' : shutter.arming ? 'arming' : 'saveInert') : shutter.ready ? 'cocked' : 'hollow';
    return (
      <div className="-mt-[28px] flex flex-1 justify-center">
        <button
          type="button"
          onClick={shutter.fire}
          aria-label={shutter.label}
          aria-disabled={(save && !shutter.ready) || shutter.inert ? true : undefined}
          data-shutter
          className="grid size-[70px] place-items-center rounded-full bg-body shadow-soft ring-4 ring-body transition-transform active:scale-90 aria-disabled:active:scale-100 motion-reduce:active:scale-100"
        >
          <ShutterFace face={face} ringed />
        </button>
      </div>
    );
  }
  return (
    <NavLink to="/" end aria-label="Camera" className="-mt-[28px] flex flex-1 justify-center">
      <span className={cx('grid size-[70px] place-items-center rounded-full bg-body shadow-soft ring-4 transition active:scale-90', dark ? 'ring-body' : 'ring-paper')}>
        <span className="grid size-[54px] place-items-center rounded-full bg-coral ring-2 ring-cream/80">
          <span className="size-5 rounded-full bg-cream/90" />
        </span>
      </span>
    </NavLink>
  );
}

export function BottomNav({ shutter }: { shutter: NavShutter | null }) {
  const loc = useLocation();
  const onHome = loc.pathname === '/';
  // dark whenever the home camera is up (it takes over toasts), also in landscape where it keeps its own shutter
  const cameraUp = useToastsSunk();
  const landscape = useViewportLandscape();
  const dark = onHome && (!!shutter || cameraUp);
  const unread = useUnread();
  // the landscape camera has its own rail at the side (and only one shutter)
  if (onHome && cameraUp && landscape) return null;
  return (
    <nav
      aria-label="Main"
      className={cx('fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur-md transition-colors', dark ? 'border-white/5 bg-body' : 'border-line/70 bg-cream/95')}
      style={{ paddingBottom: 'var(--safe-bottom)' }}
    >
      {/* with the camera up the bar lines up with the camera's own 480 px column */}
      <div className={cx('mx-auto flex h-[var(--nav-h)] items-center', dark ? 'max-w-[480px]' : 'max-w-lg')}>
        <Tab to="/groups" label="Groups" icon={<UsersRound className="size-[22px]" />} dark={dark} />
        <CameraTab shutter={shutter} onHome={onHome} dark={dark} />
        <Tab to="/notifications" label="Activity" icon={<Bell className="size-[22px]" />} badge={unread} dark={dark} />
      </div>
    </nav>
  );
}

/**
 * The landscape camera's navigation: a slim rail at the edge, so the viewfinder gets the
 * height and there's only one shutter (under the thumb on the other side). On `/camera`
 * it holds only the ✕.
 */
export function CameraRail({ side, onClose }: { side: 'left' | 'right'; onClose?: () => void }) {
  const unread = useUnread();
  const item = 'flex size-14 flex-col items-center justify-center gap-0.5 rounded-2xl text-[0.75rem] font-semibold active:bg-white/10';
  return (
    <nav aria-label={onClose ? 'Camera' : 'Main'} className={cx('absolute inset-y-0 z-10 flex w-16 flex-col items-center gap-2 bg-body py-3', side === 'left' ? 'left-0 border-r' : 'right-0 border-l', 'border-white/5')}>
      {onClose ? (
        <button type="button" onClick={onClose} aria-label="Close camera" className="grid size-11 place-items-center rounded-full text-cream active:bg-white/10">
          <X className="size-6" />
        </button>
      ) : (
        <>
          <NavLink to="/groups" className={({ isActive }) => cx(item, isActive ? 'text-cream' : 'text-cream/65')}>
            <UsersRound className="size-[22px]" />
            Groups
          </NavLink>
          <NavLink to="/notifications" className={({ isActive }) => cx(item, isActive ? 'text-cream' : 'text-cream/65')} aria-label={unread ? `Activity, ${unread} new` : 'Activity'}>
            <span className="relative">
              <Bell className="size-[22px]" />
              <Badge n={unread} dark />
            </span>
            Activity
          </NavLink>
          <ProfileButton className="mt-auto" />
        </>
      )}
    </nav>
  );
}

/** Your avatar in the top-right corner; opens Profile & settings. */
export function ProfileButton({ className }: { className?: string }) {
  const { profile } = useAuth();
  return (
    <Link to="/profile" aria-label="Profile and settings" className={cx('grid size-11 shrink-0 place-items-center rounded-full active:scale-95', className)}>
      <Avatar name={profile?.displayName || 'You'} url={profile?.photoURL} size={36} />
    </Link>
  );
}

/** Hidden while the camera is up: its readout says it there, once. */
export function OfflineBanner() {
  const online = useOnline();
  const cameraUp = useToastsSunk();
  if (online || cameraUp) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-[65] flex items-center justify-center gap-2 bg-ink px-4 pb-2 pt-safe text-sm font-medium text-cream" role="status">
      <WifiOff className="size-4 shrink-0" /> You’re offline. Shots wait on your phone until you reconnect.
    </div>
  );
}

const Tutorial = lazy(() => import('./Tutorial'));

const POSTPONED = 'filmroll:tutorial-postponed';
function readPostponed(): 'join' | 'left' | null {
  try {
    const v = sessionStorage.getItem(POSTPONED);
    return v === 'join' || v === 'left' ? v : null;
  } catch {
    return null;
  }
}
function writePostponed(v: 'join' | 'left' | null) {
  try {
    if (v) sessionStorage.setItem(POSTPONED, v);
    else sessionStorage.removeItem(POSTPONED);
  } catch {
    /* private mode */
  }
}

/**
 * The tutorial shows once per account, right after onboarding. Someone who just joined from an
 * invite lands on the camera instead (its greeting and coach teach it), so there it waits: it
 * opens on their next visit to Home, or never if they've saved a first shot by then.
 */
function useTutorialShown() {
  const { user, profile } = useAuth();
  const loc = useLocation();
  const [dismissed, setDismissed] = useState(false);
  const joinedNow = !!(loc.state as { joined?: unknown } | null)?.joined;
  const [postponed, setPostponed] = useState(readPostponed);
  const done = useCallback(() => {
    setDismissed(true);
    if (!user) return;
    markSeen(`tutorial:${user.uid}`);
    void updateDoc(doc(db, 'users', user.uid), { tutorialDone: true }).catch(() => undefined);
  }, [user]);
  useEffect(() => {
    let next = postponed;
    if (joinedNow) next = 'join';
    else if (postponed === 'join' && loc.pathname !== '/') next = 'left';
    else if (postponed === 'left' && loc.pathname === '/') {
      next = null;
      // they've already saved a shot: the camera taught itself, so the tutorial stays in Profile
      if (readFlag(KEYS.firstShot, false)) done();
    }
    if (next === postponed) return;
    writePostponed(next);
    setPostponed(next);
  }, [joinedNow, postponed, loc.pathname, done]);
  // Also remembered on this device, so it can't pop back up while the server write is in flight.
  const due = !!user && !!profile?.onboarded && !profile.tutorialDone && !dismissed && !seen(`tutorial:${user.uid}`);
  return { shown: due && !postponed && !joinedNow, dismiss: done };
}

function FirstRunTutorial({ shown, dismiss }: { shown: boolean; dismiss: () => void }) {
  if (!shown) return null;
  return (
    <Suspense fallback={null}>
      <Tutorial onDone={dismiss} />
    </Suspense>
  );
}

/** The home-screen icon shows the unread Activity count (where the platform supports it; it never asks). */
function AppBadge() {
  const unread = useUnread();
  useEffect(() => {
    const n = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    try {
      if (unread > 0) void n.setAppBadge?.(unread)?.catch(() => undefined);
      else void n.clearAppBadge?.()?.catch(() => undefined);
    } catch {
      /* not supported */
    }
  }, [unread]);
  return null;
}

export default function AppShell() {
  const loc = useLocation();
  const [shutter, setShutter] = useState<NavShutter | null>(null);
  const tutorial = useTutorialShown();
  return (
    <ShutterCtx.Provider value={setShutter}>
      <TutorialCtx.Provider value={tutorial.shown}>
        <div className="mx-auto min-h-full max-w-lg pb-nav">
          <div key={loc.pathname.split('/').slice(0, 3).join('/')}>
            <Outlet />
          </div>
          <BottomNav shutter={shutter} />
          <FirstRunTutorial {...tutorial} />
          <AppBadge />
        </div>
      </TutorialCtx.Provider>
    </ShutterCtx.Provider>
  );
}
