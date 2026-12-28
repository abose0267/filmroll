import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { doc, updateDoc } from 'firebase/firestore';
import { useAuth } from '@/hooks/useAuth';
import { db } from '@/lib/firebase';
import { markSeen, seen } from '@/lib/format';
import { KEYS, readFlag } from '@/lib/cameraCopy';
import { Bell, UsersRound, WifiOff, X } from 'lucide-react';
import { useNotifications, useOnline } from '@/hooks/useData';
import { Avatar, cx, useToast, useToastsSunk } from './ui';
import { useViewportLandscape } from '@/lib/orientation';
import { ShutterFace, type ShutterFaceKind } from './Shutter';

/**
 * Legacy: the home camera used to hand its shutter to the tab bar's center button. The bar is
 * flat now and the Camera tab is always a link; the camera has its own shutter. While a camera
 * still registers one (until CameraPage drops useNavShutter), it is drawn *inside* the flat bar's
 * center cell, never above it.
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

/** Same query as the `--nav-h: 0` rule in index.css: a phone held sideways (landscape, ≤ 500 px tall). */
const SIDEWAYS = '(orientation: landscape) and (max-height: 500px)';
/** True on a sideways phone, where every AppShell route gets the left NavRail instead of the bottom bar. */
export function useSideways(): boolean {
  const [on, setOn] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(SIDEWAYS).matches);
  useEffect(() => {
    const m = matchMedia(SIDEWAYS);
    const f = () => setOn(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return on;
}

/** Unread Activity, for the tab bar's badge, the landscape rail and the home-screen icon. */
function useUnread() {
  const { data: notes } = useNotifications();
  return notes.filter((n) => !n.read).length;
}

function Badge({ n }: { n: number }) {
  if (!n) return null;
  // ink on coral 4.6:1, on the light bar and the dark one alike
  return <span aria-hidden className="absolute left-0 top-0 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-coral px-1 text-[11px] font-bold leading-none text-ink">{n > 9 ? '9+' : n}</span>;
}

export function useNavShutter(s: NavShutter | null) {
  const set = useContext(ShutterCtx);
  const { kind, ready, arming, label, inert, fire } = s ?? {};
  useEffect(() => {
    set(fire ? { kind: kind ?? 'shutter', ready: !!ready, arming, label: label ?? 'Take photo', inert, fire } : null);
  }, [set, kind, ready, arming, label, inert, fire]);
  useEffect(() => () => set(null), [set]);
}

/** The Camera tab's icon: the shutter motif (a coral disc with a cream dot), inside the bar. */
function CameraGlyph() {
  return (
    <span aria-hidden className="grid size-[26px] place-items-center rounded-full bg-coral ring-[1.5px] ring-inset ring-cream/80">
      <span className="size-2.5 rounded-full bg-cream" />
    </span>
  );
}

type Dest = 'groups' | 'camera' | 'activity';
const DESTS: { id: Dest; to: string; label: string }[] = [
  { id: 'groups', to: '/groups', label: 'Groups' },
  { id: 'camera', to: '/', label: 'Camera' },
  { id: 'activity', to: '/notifications', label: 'Activity' },
];

/** One destination: icon (with the active pill behind it) over a caption. The whole cell is the link. */
function NavItem({ d, dark, unread, className }: { d: (typeof DESTS)[number]; dark?: boolean; unread: number; className?: string }) {
  const icon = d.id === 'groups' ? <UsersRound className="size-[22px]" strokeWidth={1.75} /> : d.id === 'activity' ? <Bell className="size-[22px]" strokeWidth={1.75} /> : <CameraGlyph />;
  return (
    <NavLink
      to={d.to}
      end={d.id === 'camera'}
      aria-label={d.id === 'activity' && unread ? `Activity, ${unread} new` : d.id === 'camera' ? 'Camera' : undefined}
      className={({ isActive }) =>
        cx(
          'group flex flex-col items-center justify-center gap-0.5 text-caption transition-colors duration-200',
          dark ? (isActive ? 'text-cream' : 'text-cream/68') : isActive ? 'text-ink' : 'text-ink-faint',
          className,
        )
      }
    >
      {({ isActive }) => (
        <>
          <span className={cx('relative grid h-[28px] w-[52px] place-items-center rounded-full transition-colors duration-200', isActive && (dark ? 'bg-white/10' : 'bg-ink/8'))}>
            {icon}
            {d.id === 'activity' && (
              <span className="absolute left-1/2 top-0 ml-[4px]">
                <Badge n={unread} />
              </span>
            )}
          </span>
          <span className="whitespace-nowrap">{d.label}</span>
        </>
      )}
    </NavLink>
  );
}

/** Transitional: a shutter the home camera still registers, drawn inside the bar's center cell. */
function BarShutter({ shutter }: { shutter: NavShutter }) {
  const save = shutter.kind === 'save';
  const face: ShutterFaceKind = save ? (shutter.ready ? 'saveArmed' : shutter.arming ? 'arming' : 'saveInert') : shutter.ready ? 'cocked' : 'hollow';
  return (
    <div className="grid place-items-center">
      <button
        type="button"
        onClick={shutter.fire}
        aria-label={shutter.label}
        aria-disabled={(save && !shutter.ready) || shutter.inert ? true : undefined}
        data-shutter
        className="grid size-14 place-items-center rounded-full transition-transform active:scale-90 aria-disabled:active:scale-100 motion-reduce:active:scale-100"
      >
        <ShutterFace face={face} ringed />
      </button>
    </div>
  );
}

/** The upright bottom bar: flat, 56 px + the home indicator, nothing above its top edge. */
export function TabBar({ dark, shutter }: { dark?: boolean; shutter?: NavShutter | null }) {
  const unread = useUnread();
  return (
    <nav
      aria-label="Main"
      className={cx('fixed inset-x-0 bottom-0 z-40 border-t transition-colors duration-200', dark ? 'border-white/6 bg-body' : 'border-line bg-cream/95 backdrop-blur-md')}
      style={{ paddingBottom: 'var(--safe-bottom)' }}
    >
      <div className="mx-auto grid h-[56px] max-w-[480px] grid-cols-3">
        {DESTS.map((d) => (d.id === 'camera' && shutter ? <BarShutter key={d.id} shutter={shutter} /> : <NavItem key={d.id} d={d} dark={dark} unread={unread} className="h-[56px]" />))}
      </div>
    </nav>
  );
}

/** Kept for existing imports: the bottom bar as AppShell draws it on the current route. */
export function BottomNav({ shutter }: { shutter: NavShutter | null }) {
  const onHome = useLocation().pathname === '/';
  const cameraUp = useToastsSunk();
  return <TabBar dark={onHome && (!!shutter || cameraUp)} shutter={onHome ? shutter : null} />;
}

/**
 * The sideways navigation: a rail down one edge with Groups, Camera, Activity (same order as the
 * bar), and with `withProfile` the avatar link at the bottom. Light routes get it fixed at the left
 * (72 px + the notch inset); the camera places it inside its own stage with `position="absolute"`.
 */
export function NavRail({ side = 'left', dark, withProfile, position = 'fixed' }: { side?: 'left' | 'right'; dark?: boolean; withProfile?: boolean; position?: 'fixed' | 'absolute' }) {
  const unread = useUnread();
  const inset = side === 'left' ? 'env(safe-area-inset-left, 0px)' : 'env(safe-area-inset-right, 0px)';
  return (
    <nav
      aria-label="Main"
      className={cx(
        'inset-y-0 z-40 flex flex-col items-center gap-2 pb-3',
        position === 'fixed' ? 'fixed w-[calc(var(--rail-w)+var(--inset))]' : 'absolute w-16',
        side === 'left' ? 'left-0 border-r' : 'right-0 border-l',
        dark ? 'border-white/6 bg-body' : 'border-line bg-cream/95 backdrop-blur-md',
      )}
      style={{ ['--inset' as string]: position === 'fixed' ? inset : '0px', paddingTop: 'max(var(--safe-top), 12px)', ...(position === 'fixed' && (side === 'left' ? { paddingLeft: inset } : { paddingRight: inset })) }}
    >
      {DESTS.map((d) => (
        <NavItem key={d.id} d={d} dark={dark} unread={unread} className={cx('h-14 w-16 shrink-0 rounded-[14px]', dark ? 'active:bg-white/8' : 'active:bg-ink/6')} />
      ))}
      {withProfile && <ProfileButton className="mt-auto" />}
    </nav>
  );
}

/**
 * The camera's rail. On `/camera` (`onClose`) it holds only the ✕; on Home it is the dark NavRail
 * with the avatar, inside the camera's stage (64 px, where the stage expects it).
 */
export function CameraRail({ side, onClose }: { side: 'left' | 'right'; onClose?: () => void }) {
  if (!onClose) return <NavRail side={side} dark withProfile position="absolute" />;
  return (
    <nav aria-label="Camera" className={cx('absolute inset-y-0 z-10 flex w-16 flex-col items-center gap-2 bg-body py-3', side === 'left' ? 'left-0 border-r' : 'right-0 border-l', 'border-white/6')}>
      <button type="button" onClick={onClose} aria-label="Close camera" className="grid size-11 place-items-center rounded-full text-cream active:bg-white/10">
        <X className="size-6" />
      </button>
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
/**
 * The first launch on a new build says so once ("FilmRoll updated"), so nobody wonders which version
 * their phone is running. Never on a phone's very first launch, never twice for one build.
 */
const LAST_BUILD = 'filmroll:last-build';
function UpdatedNote() {
  const toast = useToast();
  useEffect(() => {
    const sha = typeof __BUILD_SHA__ !== 'undefined' ? __BUILD_SHA__ : '';
    if (!sha) return;
    try {
      const prev = localStorage.getItem(LAST_BUILD);
      localStorage.setItem(LAST_BUILD, sha);
      if (prev && prev !== sha) toast('FilmRoll updated');
    } catch {
      /* private mode */
    }
  }, [toast]);
  return null;
}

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
  const onHome = loc.pathname === '/';
  // the home camera is up while it holds the toasts (its readout shows them)
  const cameraUp = useToastsSunk();
  const sideways = useSideways();
  const landscape = useViewportLandscape();
  // a landscape home camera draws its own rail (one shutter, at the side): no nav from here
  const cameraOwnsNav = onHome && cameraUp && landscape;
  const rail = sideways && !cameraOwnsNav;
  const dark = onHome && (!!shutter || cameraUp);
  return (
    <ShutterCtx.Provider value={setShutter}>
      <TutorialCtx.Provider value={tutorial.shown}>
        <div className={cx('min-h-full pb-nav', rail && 'pl-rail')}>
          <div className="mx-auto max-w-lg">
            <div key={loc.pathname.split('/').slice(0, 3).join('/')}>
              <Outlet />
            </div>
          </div>
          {cameraOwnsNav ? null : rail ? <NavRail side="left" dark={dark} /> : <TabBar dark={dark} shutter={onHome ? shutter : null} />}
          <FirstRunTutorial {...tutorial} />
          <AppBadge />
          <UpdatedNote />
        </div>
      </TutorialCtx.Provider>
    </ShutterCtx.Provider>
  );
}
