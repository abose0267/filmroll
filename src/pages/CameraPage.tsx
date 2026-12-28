import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'motion/react';
import { Check, ChevronDown, Lock, MapPin, RotateCcw, SwitchCamera, Volume2, VolumeX, X, Zap, ZapOff } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useActiveRolls, useMyGroups, useOnline, useRoll } from '@/hooks/useData';
import { FullScreenLoader, IconButton, Sheet, TextArea, TextInput, buttonClass, cx, useStatusBarColor, useToastSink } from '@/components/ui';
import { Readout, useAnnouncer, useReadout, type ReadoutRest } from '@/components/Readout';
import { CameraNotice } from '@/components/CameraNotice';
import { SAVE_ARM_MS, ShutterFace } from '@/components/Shutter';
import { CameraRail, NavRail, ProfileButton, useTutorialOpen } from '@/components/AppShell';
import { DisposableCamera, FilmStrip } from '@/components/film';
import { errorMessage } from '@/lib/api';
import { decode } from '@/lib/image';
import { warmFilm } from '@/lib/film';
import { Shot, type ShotSnapshot } from '@/lib/shot';
import { useQueue } from '@/lib/queue';
import { canvasBlob, dropRaw, holdShotLock, keepRaw, warmRaw } from '@/lib/rawShot';
import { WindWheel } from '@/components/WindWheel';
import { cropToAspect, rotatedSize, rotationFor, useDeviceTilt, useViewportLandscape } from '@/lib/orientation';
import { playShutter, vibrate } from '@/lib/sound';
import { randomRequestId } from '@/lib/format';
import { CLOCK_TICK_MS, developLine } from '@/lib/develop';
import { KEYS, bumpCount, deniedHint, readCount, readFlag, writeFlag } from '@/lib/cameraCopy';
import { FALLBACK_FILE_MAX_AGE_MS, LIMITS } from '@shared/constants';
import { PRESETS, dateStampText, seedFrom } from '@shared/presets';
import { shotsRemaining } from '@shared/rolls';
import type { GroupDoc, RollDoc } from '@shared/types';
import { cardTheme } from './GroupsPage';

type Facing = 'environment' | 'user';
type Stage = 'camera' | 'note' | 'last';

/** Seconds to change your mind after the shutter. */
const UNDO_SECONDS = 3;
/** A shutter press while the camera is starting fires when it's live, if that's within this long. */
const PRESS_HOLD_MS = 2000;
/** "Keep winding…" stays until the wind is done (or this long). */
const KEEP_WINDING_MS = 15_000;
/** How long "You're in…" stays after joining. */
const GREETING_MS = 4000;

/** CSS approximation of the film so the viewfinder hints at the look. */
function viewfinderFilter(roll: RollDoc): string {
  const p = PRESETS[roll.preset].params;
  return [p.mono ? 'grayscale(1)' : `saturate(${1 + p.saturation * 0.8})`, `contrast(${1 + p.contrast * 0.6})`, `brightness(${1 + p.exposure * 0.4})`, p.warmth > 0.15 ? `sepia(${p.warmth * 0.6})` : ''].join(' ');
}

/** The readout after Done (one line each, 40 characters at most; the counter already shows what's left). */
const STORAGE_FULL = 'Phone storage full. Shot not kept.';
const SAVED = ['One more memory captured.', 'Safely tucked away.', 'Click. That one’s on the roll.', 'Saved for later. No peeking!'];

function readPref(key: string, fallback: boolean) {
  try {
    const v = localStorage.getItem(`filmroll:${key}`);
    return v == null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}
function writePref(key: string, v: boolean) {
  try {
    localStorage.setItem(`filmroll:${key}`, v ? '1' : '0');
  } catch {
    /* ignore */
  }
}

const LAST_GROUP_KEY = 'filmroll:camera-group';
function lastGroup(): string | null {
  try {
    return localStorage.getItem(LAST_GROUP_KEY);
  } catch {
    return null;
  }
}

export interface CameraChoice {
  roll: RollDoc;
  group: GroupDoc;
}

/**
 * Which roll the camera is loaded with: the one asked for (?g=), else the last
 * one you shot on, else any roll with exposures left. You can switch from the
 * shutter view. A roll you just finished stays put so its "whole roll!" screen
 * can play out.
 */
export function useCameraSelection(requested: string | null) {
  const { groups, loading: gLoading } = useMyGroups();
  const { rolls, loading: rLoading } = useActiveRolls(groups);
  const [picked, setPicked] = useState<string | null>(() => requested ?? lastGroup());
  useEffect(() => {
    if (requested) setPicked(requested);
  }, [requested]);
  const pinned = useRef<RollDoc | null>(null);

  const choices: CameraChoice[] = rolls
    .filter((r) => r.status === 'active' && shotsRemaining(r) > 0)
    .map((r) => ({ roll: r, group: groups.find((g) => g.id === r.groupId)! }))
    .filter((c) => c.group);

  const pickedRoll = picked ? rolls.find((r) => r.groupId === picked) : undefined;
  let roll: RollDoc | null = null;
  if (pickedRoll && pickedRoll.status === 'active' && (shotsRemaining(pickedRoll) > 0 || pinned.current?.id === pickedRoll.id)) roll = pickedRoll;
  else if (pinned.current && (!picked || pinned.current.groupId === picked)) roll = rolls.find((r) => r.id === pinned.current!.id) ?? { ...pinned.current, status: 'developed' };
  else if (!requested) roll = choices[0]?.roll ?? null;
  if (roll?.status === 'active') pinned.current = roll;
  const group = roll ? groups.find((g) => g.id === roll.groupId) ?? null : null;

  const pick = useCallback((gid: string) => {
    setPicked(gid);
    try {
      localStorage.setItem(LAST_GROUP_KEY, gid);
    } catch {
      /* ignore */
    }
  }, []);

  return {
    loading: gLoading || rLoading,
    groups,
    rolls,
    choices,
    current: roll && group ? { roll, group } : null,
    /** The roll asked for by ?g= is developing (no more shots). */
    requestedDeveloping: !!requested && !!pickedRoll && pickedRoll.status !== 'active',
    pick,
  };
}

/** No roll to shoot on (full-screen camera). */
function NothingLoaded({ groups }: { groups: GroupDoc[] }) {
  const nav = useNavigate();
  return (
    <main className="mx-auto flex min-h-full max-w-lg flex-col items-center justify-center gap-4 bg-body px-5 pb-safe pt-safe text-center text-cream">
      <div className="fixed left-3 top-0 pt-safe">
        <IconButton label="Close camera" onClick={() => nav(-1)} className="text-cream active:bg-white/10"><X className="size-6" /></IconButton>
      </div>
      <DisposableCamera preset="classic35" width={180} counter={false} />
      <h1 className="font-display text-section">No roll in the camera</h1>
      <p className="max-w-[300px] text-body text-cream/68">{groups.length ? 'Start a roll in one of your groups to begin shooting.' : 'Create or join a group first.'}</p>
      <Link to="/groups" className={cx(buttonClass('onDark', 'lg'), 'mt-2')}>Go to my groups</Link>
    </main>
  );
}

export default function CameraPage() {
  const [params] = useSearchParams();
  const gid = params.get('g');
  const sel = useCameraSelection(gid);
  if (sel.loading) return <div className="h-full bg-body"><FullScreenLoader /></div>;
  if (sel.current) return <Camera key={sel.current.roll.id} roll={sel.current.roll} group={sel.current.group} choices={sel.choices} onPick={sel.pick} />;
  if (sel.requestedDeveloping && gid) {
    return (
      <main className="flex h-full flex-col items-center justify-center gap-4 bg-body px-6 text-center text-cream">
        <h1 className="font-display text-section">This roll is developing</h1>
        <p className="text-body text-cream/68">No more shots — the reveal is almost here.</p>
        <Link to={`/g/${gid}`} className={cx(buttonClass('onDark', 'lg'), 'mt-2')}>Back to group</Link>
      </main>
    );
  }
  return <NothingLoaded groups={sel.groups} />;
}

/** Switch rolls right from the shutter view. */
function RollSwitcher({ open, onClose, choices, current, onPick }: { open: boolean; onClose: () => void; choices: CameraChoice[]; current: RollDoc; onPick: (gid: string) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Load the camera with…">
      <ul className="space-y-2 pb-3">
        {choices.map(({ roll: r, group: g }) => {
          const on = r.id === current.id;
          return (
            <li key={r.id}>
              <button
                onClick={() => {
                  onClose();
                  if (!on) onPick(r.groupId);
                }}
                aria-current={on}
                className={cx('flex w-full items-center gap-3 rounded-[14px] p-3 text-left ring-1 transition-colors active:bg-paper-2', on ? 'bg-cream ring-ink' : 'bg-cream ring-line')}
              >
                <DisposableCamera preset={r.preset} width={72} counter={false} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-card">
                    <span aria-hidden className="size-2.5 shrink-0 rounded-full ring-1 ring-inset ring-black/10" style={{ background: cardTheme(g).bg }} />
                    <span className="truncate">{g.name}</span>
                  </span>
                  <span className="block truncate text-small text-ink-soft">{r.name}</span>
                  <span className="block text-label text-terra">{shotsRemaining(r)} {shotsRemaining(r) === 1 ? 'shot' : 'shots'} left</span>
                  <span className="block truncate text-small text-ink-soft">{developLine(r, Date.now())}</span>
                </span>
                {on && <span className="grid size-[22px] shrink-0 place-items-center rounded-full bg-terra text-cream"><Check className="size-3.5 stroke-[3]" aria-hidden /></span>}
              </button>
            </li>
          );
        })}
      </ul>
      <Link to="/groups" onClick={onClose} className={cx(buttonClass('secondary', 'lg'), 'mb-3 w-full')}>Load a roll in another group</Link>
    </Sheet>
  );
}

/** A shot that counts against the roll until the roll itself (or the offline queue) shows it. */
interface Claim {
  id: number;
  /** Saved: the roll's count the server reported right after this shot. */
  roll?: number;
  /** Kept on the phone: how many shots were waiting before this one joined them. */
  queue?: number;
}
/** True until the roll (or the offline queue) itself counts the claimed shot. */
const stillCounts = (c: Claim, rollLeft: number, waiting: number) => (c.roll != null ? rollLeft > c.roll : c.queue != null ? waiting <= c.queue : true);

const FLIP = {
  enter: (d: number) => ({ y: d > 0 ? '100%' : '-100%' }),
  center: { y: 0 },
  exit: (d: number) => ({ y: d > 0 ? '-100%' : '100%' }),
};

/** The shot's identity from the press on: its request id, Web Lock, kept raw frame and grain seed. */
interface Journal {
  requestId: string;
  lock: Promise<() => void>;
  raw: Promise<unknown>;
  seed: number;
}
interface Pressing {
  requestId: string;
  lock: Promise<() => void>;
  seed: number;
  at: number;
  canvas: HTMLCanvasElement | null;
  /** The frame's write to the phone, once it has been started. */
  raw: Promise<unknown> | null;
  capture: () => HTMLCanvasElement | null;
}

/** Draws what the viewfinder shows (cropped to its aspect, turned upright, mirrored for selfies). */
function drawFrame(v: HTMLVideoElement, aspect: number, deg: number, mirror: boolean): HTMLCanvasElement | null {
  if (!v.videoWidth) return null;
  const crop = cropToAspect(v.videoWidth, v.videoHeight, aspect);
  const size = rotatedSize(crop.sw, crop.sh, deg);
  const c = document.createElement('canvas');
  c.width = size.width;
  c.height = size.height;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  if (mirror) ctx.scale(-1, 1); // match the mirrored selfie preview
  ctx.drawImage(v, crop.sx, crop.sy, crop.sw, crop.sh, -crop.sw / 2, -crop.sh / 2, crop.sw, crop.sh);
  return c;
}

const exposuresLeft = (n: number) => `${n} ${n === 1 ? 'exposure' : 'exposures'} left`;

/** The exposure counter. It ticks down the moment the shutter fires with a short mechanical flip, and back up on Undo. */
function Counter({ remaining, saving, pending, style, sideways }: { remaining: number; saving: number; pending: boolean; style: CSSProperties; sideways: boolean }) {
  const reduce = useReducedMotion();
  const prev = useRef(remaining);
  const dir = remaining < prev.current ? 1 : -1;
  useEffect(() => {
    prev.current = remaining;
  }, [remaining]);
  const digits = String(remaining).padStart(2, '0');
  return (
    <div className="relative shrink-0" style={style} aria-label={`${exposuresLeft(remaining)}${saving ? `, saving ${saving}` : ''}`} data-counter>
      <div className={cx('relative grid place-items-center overflow-hidden rounded-[10px] bg-[#1F1C1A] font-mono text-[22px] font-medium leading-none tabular-nums text-stamp ring-1 ring-inset ring-white/8', sideways ? 'size-11' : 'h-9 w-14')}>
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-white/[0.05]" />
        {reduce ? (
          <span className="[grid-area:1/1]">{digits}</span>
        ) : (
          <AnimatePresence initial={false} custom={dir}>
            <motion.span key={remaining} className="[grid-area:1/1]" custom={dir} variants={FLIP} initial="enter" animate="center" exit="exit" transition={{ duration: 0.22, ease: [0.3, 0.7, 0.2, 1] }}>
              {digits}
            </motion.span>
          </AnimatePresence>
        )}
      </div>
      {pending && <span className="absolute -right-1 -top-1 size-2.5 animate-pulse rounded-full bg-amber ring-2 ring-body motion-reduce:animate-none" title="Saving in the background" />}
    </div>
  );
}

/** Flash and sound: 40 px discs in the viewfinder's top corners, each in a 44 px hit area. */
const CORNER = 'absolute top-2 grid size-11 place-items-center';
const DISC = 'grid size-10 place-items-center rounded-full backdrop-blur-sm';
const DISC_OFF = 'bg-black/40 text-cream';
/** The camera's one action on a stage (Done, See the photos): cream on the body, ink text (onDark). */
const SLOT = 'flex h-[52px] w-full shrink-0 items-center justify-center gap-2 rounded-full text-base font-semibold transition-[transform,background-color] duration-150 active:scale-[0.97]';
const SLOT_PRIMARY = cx(SLOT, 'bg-cream text-ink active:bg-paper-2');
/** The quiet one beside it (outlineDark): it neither fires nor saves. */
const SLOT_QUIET = cx(SLOT, 'text-cream ring-1 ring-inset ring-white/24 active:bg-white/8');
/** Camera inputs: raised on the body (body-2), cream text, a placeholder at 5:1 and a cream focus ring. */
const FIELD = '!bg-body-2 !text-cream !ring-1 !ring-white/10 placeholder:!text-cream/55 focus:!ring-2 focus:!ring-cream/80 focus-visible:!outline-none';

type CamState = 'starting' | 'live' | 'prompt' | 'denied' | 'none' | 'busy' | 'stopped' | 'unsupported';

/** A stage fading out is out of reach at once: no taps, and screen readers (and tests) don't find it. */
function Leaving({ children }: { children: React.ReactNode }) {
  const present = useIsPresent();
  return (
    <div className="contents" inert={!present} aria-hidden={present ? undefined : true}>
      {children}
    </div>
  );
}

/** Matches a media query (and follows it). */
function useMedia(q: string) {
  const [on, setOn] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setOn(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [q]);
  return on;
}

/**
 * A scroll box that fades its bottom edge while there's more below, so a row cut by the edge reads
 * as "scroll for more", not as broken (the note fields at large text on small phones). A callback ref.
 */
function scrollFade(el: HTMLElement | null) {
  if (!el) return;
  const check = () => el.toggleAttribute('data-more', el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  check();
  el.addEventListener('scroll', check, { passive: true });
  const ro = new ResizeObserver(check);
  ro.observe(el);
  for (const c of el.children) ro.observe(c);
  return () => {
    el.removeEventListener('scroll', check);
    ro.disconnect();
  };
}

/** The time, ticking while the camera is up (for the develop clock). */
function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Shown on the camera after joining a group (F23): "You're in. 18 shots left on this roll." */
export interface JoinedState {
  joined?: { left: number };
}

export function Camera({ roll: rollProp, group, choices, onPick, embedded }: { roll: RollDoc; group: GroupDoc; choices: CameraChoice[]; onPick: (gid: string) => void; embedded?: boolean }) {
  const nav = useNavigate();
  const loc = useLocation();
  const reduce = useReducedMotion();
  const online = useOnline();
  useStatusBarColor('#2E2B29');
  // the whole page is the camera's colour while it's up (no cream bands beside it on a tablet)
  useEffect(() => {
    document.body.classList.add('camera-up');
    return () => document.body.classList.remove('camera-up');
  }, []);
  const { user, profile } = useAuth();
  const queued = useQueue(user?.uid);
  const tutorialOpen = useTutorialOpen();
  // the roll's own live doc, so a roll that develops or closes while you're here says so at once
  const { data: liveRoll } = useRoll(rollProp.groupId, rollProp.id);
  const roll = liveRoll ?? rollProp;
  const rollOpen = roll.status === 'active' && rollProp.status === 'active';
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const nativeInput = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLElement>(null);

  // Every message on the camera goes to its readout, toasts from elsewhere in the app too.
  const { event, say, clear } = useReadout();
  const { announce, node: announcer } = useAnnouncer();
  const sink = useCallback((text: string, tone: 'info' | 'error') => {
    say(text, tone);
    if (tone !== 'error') announce(text);
  }, [say, announce]);
  useToastSink(sink);

  const [stage, setStage] = useState<Stage>('camera');
  const [facing, setFacing] = useState<Facing>('environment');
  const [camState, setCamState] = useState<CamState>('starting');
  const [canFlip, setCanFlip] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [flash, setFlash] = useState(() => readPref('flash', false));
  const [sound, setSound] = useState(() => readPref('sound', false));
  const [blink, setBlink] = useState(false);
  const [screenFlash, setScreenFlash] = useState(false);
  const [leftHand] = useState(() => readFlag(KEYS.leftHand, false));

  // Film advance: the shutter only fires once the film is wound (after every shot).
  const [woundState, setWound] = useState(false);
  const [nudge, setNudge] = useState(0);
  // Winding is optional (Profile → Camera). When it's off the shutter is always ready.
  const windOn = profile?.windToShoot !== false;
  const wound = woundState || !windOn;
  // First use: a coach on the wheel until the first complete wind on this device (never with the Tutorial up).
  const [coachDone, setCoachDone] = useState(() => readFlag(KEYS.coach, false));
  const [deadCoach, setDeadCoach] = useState(false);
  const deadPresses = useRef<number[]>([]);
  const deadCoachUsed = useRef(false);
  // A camera notice (not asked yet, denied, no camera, busy, stopped, unsupported, developed, closed)
  // owns the screen: no coach and no wind line then, and the wheel rests.
  const noticeUp = !rollOpen || ['prompt', 'denied', 'none', 'busy', 'stopped', 'unsupported'].includes(camState);
  const coach = windOn && !wound && stage === 'camera' && rollOpen && !tutorialOpen && !noticeUp && (!coachDone || deadCoach);
  // "Wind the film to shoot" for a device's first 3 shots; after that the wheel and shutter say it.
  const [winds, setWinds] = useState(() => readCount(KEYS.winds));
  const teachWind = winds < 3;

  // The shot in flight (shutter → undo window → saved) and its optional note.
  const shot = useRef<Shot | null>(null);
  // the shot between the shutter press and its frame being kept on the phone
  const pressing = useRef(new Set<Pressing>());
  // shots saving after Done report back here (to correct the readout at once)
  const background = useRef(new Map<Shot, (x: ShotSnapshot) => void>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [snap, setSnap] = useState<ShotSnapshot | null>(null);
  const [held, setHeld] = useState<Claim | null>(null);
  const [frameShape, setFrameShape] = useState<'portrait' | 'landscape'>('portrait');
  const [frameNo, setFrameNo] = useState(0);
  // the undo window has an absolute deadline, so a rotation or a re-render never restarts it
  const [undoUntil, setUndoUntil] = useState(0);
  const [undoLeft, setUndoLeft] = useState(0);
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  // Shots that are saving in the background after Done (the user doesn't wait for them).
  const [saving, setSaving] = useState<Claim[]>([]);

  // Count the shot in flight, shots still saving and shots waiting offline as used, so the
  // counter drops the moment the shutter fires and never counts a shot twice or flickers back.
  const waiting = queued.filter((q) => q.rollId === roll.id).length;
  const waitingRef = useRef(waiting);
  waitingRef.current = waiting;
  const rollLeft = shotsRemaining(roll);
  const pendingSaves = saving.filter((c) => stillCounts(c, rollLeft, waiting)).length;
  const remaining = Math.max(0, rollLeft - pendingSaves - waiting - (held && stillCounts(held, rollLeft, waiting) ? 1 : 0));
  const remainingRef = useRef(remaining);
  remainingRef.current = remaining;
  // Once the roll or the queue counts a shot, its claim is done for good (the queue empties again when it uploads).
  useEffect(() => {
    const keeps = (c: Claim) => stillCounts(c, rollLeft, waiting);
    setSaving((list) => (list.every(keeps) ? list : list.filter(keeps)));
    setHeld((h) => (h && !keeps(h) ? null : h));
  }, [rollLeft, waiting]);
  const [offlineShot, setOfflineShot] = useState(false);

  // Closing/reloading the page mid-save would lose that shot: ask the browser to warn.
  useEffect(() => {
    if (!pendingSaves) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [pendingSaves]);

  // Connection changes, said once to screen readers (the readout shows it on screen).
  const wasOnline = useRef(online);
  useEffect(() => {
    if (wasOnline.current === online) return;
    wasOnline.current = online;
    announce(online ? 'Back online.' : 'You’re offline. Shots wait on this phone.');
  }, [online, announce]);

  // Arrived from an invite: one line that says you're in and how many shots are left. It waits
  // until the camera is in view with nothing over it (a dialog, the tutorial), then stays 4 s.
  const [greeting, setGreeting] = useState<string | null>(null);
  const joinedLeft = (loc.state as JoinedState | null)?.joined?.left;
  useEffect(() => {
    if (joinedLeft == null) return;
    setGreeting(`You’re in. ${joinedLeft} ${joinedLeft === 1 ? 'shot' : 'shots'} left on this roll.`);
    nav(loc.pathname + loc.search, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const camInView = camState !== 'starting';
  useEffect(() => {
    if (!greeting || !camInView || tutorialOpen) return;
    const t = setInterval(() => {
      if (document.hidden || document.querySelector('[role=dialog]')) return;
      clearInterval(t);
      setGreeting(null);
      say(greeting, 'info', undefined, GREETING_MS);
      announce(greeting);
    }, 150);
    return () => clearInterval(t);
  }, [greeting, camInView, tutorialOpen, say, announce]);

  // Layout: landscape when the browser turns the whole UI; compact on short portrait phones.
  const viewportLandscape = useViewportLandscape();
  const short = useMedia('(max-height: 619px)');
  const tall = useMedia('(min-height: 600px)');
  const tiny = useMedia('(max-height: 359px)');
  const coarse = useMedia('(pointer: coarse)');
  const compact = short && !viewportLandscape;
  // tablets and computers held wide: the camera group is centred, controls beside the viewfinder
  const bigLand = viewportLandscape && tall;
  const tinyLand = viewportLandscape && tiny;
  // If the UI stays portrait (installed app, rotation lock) the tilt sensor tells us the phone is
  // sideways: the controls turn to face the user and the shot is rotated upright into a landscape photo.
  const { tilt, enable: enableTilt } = useDeviceTilt(stage === 'camera' && !viewportLandscape);
  const sideways = viewportLandscape ? 'portrait' : tilt;
  const iconTurn = sideways === 'left' ? 90 : sideways === 'right' ? -90 : 0;
  const turn = { transform: `rotate(${iconTurn}deg)`, transition: reduce ? undefined : 'transform 250ms ease' };

  const stopStream = useCallback(() => {
    stream.current?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    stream.current = null;
  }, []);

  const startStream = useCallback(async (face: Facing, restart = false) => {
    stopStream();
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamState('unsupported');
      return;
    }
    setCamState('starting');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: face }, width: { ideal: 2560 }, height: { ideal: 1920 } }, audio: false });
      if (document.hidden) {
        // went to the background while starting: the camera light stays off
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = s;
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => undefined);
      }
      const track = s.getVideoTracks()[0];
      const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean };
      setTorchSupported(!!caps.torch);
      // the camera was taken away (another app, unplugged): start it again by itself, once
      track.onended = () => {
        if (stream.current !== s || document.hidden) return;
        stream.current = null;
        void startStreamRef.current(face, true);
      };
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCanFlip(devices.filter((d) => d.kind === 'videoinput').length > 1);
      setCamState('live');
    } catch (e) {
      const name = (e as Error).name;
      setCamState(
        restart ? 'stopped'
          : name === 'NotAllowedError' || name === 'SecurityError' ? 'denied'
          : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'none'
          : name === 'NotReadableError' || name === 'AbortError' ? 'busy'
          : 'stopped',
      );
    }
  }, [stopStream]);
  const startStreamRef = useRef(startStream);
  startStreamRef.current = startStream;

  // Before the browser's own prompt, say why the camera is needed (one tap, the first time only).
  const [asked, setAsked] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    const q = navigator.permissions?.query?.({ name: 'camera' as PermissionName });
    if (!q) return setAsked(true);
    q.then((p) => alive && setAsked(p.state !== 'prompt'), () => alive && setAsked(true));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (asked === null) return;
    if (!asked) return setCamState('prompt');
    if (stage === 'camera' && rollOpen) void startStream(facing);
    else stopStream();
  }, [stage, facing, startStream, stopStream, asked, rollOpen]);
  useEffect(() => stopStream, [stopStream]);
  // load the film worker now, so a shot taken offline later can still be developed on the phone
  useEffect(warmFilm, []);
  // and open the shutter's journal, so the first press doesn't wait for it
  useEffect(warmRaw, []);

  /**
   * Save whatever is in flight (leaving the screen, backgrounding, closing the tab). Leaving isn't
   * undoing: the shot goes on the roll, or stays on this phone if it can't get there now.
   */
  const flush = useCallback(() => {
    const s = shot.current;
    if (!s || s.snapshot.state === 'cancelled' || s.snapshot.state === 'saved') return;
    s.persistNote();
    s.commitOrKeep().then(() => s.saveNote()).catch(() => undefined);
  }, []);

  // Pause the camera when the app is backgrounded (the camera light goes off); never lose a shot in flight.
  useEffect(() => {
    // A reload or a closed tab also goes hidden first: the shot's journal keeps it then, and the next
    // launch uploads it. Deferring the flush means it only runs when the page lives on (backgrounded),
    // so the two never race to add the same shot.
    let later: ReturnType<typeof setTimeout> | undefined;
    const onVis = () => {
      if (document.hidden) {
        keepPressedRef.current();
        stopStream();
        shot.current?.persistNote();
        later = setTimeout(flush, 0);
      } else if (stage === 'camera' && asked && rollOpen) void startStream(facing);
    };
    const onHide = () => {
      keepPressedRef.current();
      stopStream();
      shot.current?.persistNote();
    };
    // a reload asks beforeunload first, which comes earliest: the frame is kept from there
    const onLeave = () => keepPressedRef.current();
    document.addEventListener('visibilitychange', onVis);
    addEventListener('pagehide', onHide);
    addEventListener('beforeunload', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      removeEventListener('pagehide', onHide);
      removeEventListener('beforeunload', onLeave);
      clearTimeout(later);
    };
  }, [stage, facing, startStream, stopStream, flush, asked, rollOpen]);
  useEffect(() => flush, [flush]);

  // Keep the shot's note in sync while typing.
  useEffect(() => {
    shot.current?.setNote(caption.trim(), location.trim());
  }, [caption, location]);

  // Undo window: when it runs out, the shot is committed to the roll (or kept on the phone).
  useEffect(() => {
    if (stage !== 'note' || !undoUntil) return;
    const tick = () => {
      const left = Math.max(0, (undoUntil - Date.now()) / 1000);
      setUndoLeft(left);
      if (left === 0) {
        setUndoUntil(0);
        void shot.current?.commitOrKeep();
      }
    };
    tick();
    const t = setInterval(tick, 100);
    return () => clearInterval(t);
  }, [stage, undoUntil]);

  // The ✓ arms a moment after the note screen is fully in view, so a double tap can't skip the note.
  const [armed, setArmed] = useState(false);
  const [noteShown, setNoteShown] = useState(false);
  useEffect(() => {
    if (stage !== 'note') {
      setArmed(false);
      setNoteShown(false);
      return;
    }
    // the fade-in normally says when it's in view; this makes sure the ✓ arms even if it's interrupted
    const t = setTimeout(() => setNoteShown(true), 400);
    return () => clearTimeout(t);
  }, [stage]);
  useEffect(() => {
    if (!noteShown || stage !== 'note') return;
    const t = setTimeout(() => setArmed(true), SAVE_ARM_MS);
    return () => clearTimeout(t);
  }, [noteShown, stage]);

  // The portrait note stage's height in text lines: under 17em (large text on a small phone) the caption takes one row.
  const [tightNote, setTightNote] = useState(false);
  useEffect(() => {
    const el = noteRef.current;
    if (stage !== 'note' || !el || viewportLandscape) return;
    const ro = new ResizeObserver(() => setTightNote(el.clientHeight < 17 * parseFloat(getComputedStyle(el).fontSize)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [stage, viewportLandscape]);

  // The end of the roll follows the roll: when it develops while you're there, say so (once) and offer the album.
  const tookLast = useRef(false);
  const developedNow = stage === 'last' && roll.status === 'developed';
  const saidDeveloped = useRef(false);
  useEffect(() => {
    if (!developedNow || saidDeveloped.current) return;
    saidDeveloped.current = true;
    announce(`${roll.name} just developed. Every shot is in the album now.`);
  }, [developedNow, roll.name, announce]);

  // Focus: the note's region after the shutter (no keyboard popping up); the shutter after Done or Undo.
  const focusShutter = useRef(false);
  useEffect(() => {
    if (stage === 'note') noteRef.current?.focus({ preventScroll: true });
    else if (stage === 'camera' && focusShutter.current) {
      focusShutter.current = false;
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-shutter]')?.focus({ preventScroll: true }));
    }
  }, [stage]);

  /** The shutter is final: everything after this runs in the background. `pre` is the claim taken at the press. */
  function begin(b: ImageBitmap, at: number, j: Journal, pre?: number) {
    clear(); // a new shot: the last one's message is old news
    if (windOn && woundState) setWinds(bumpCount(KEYS.winds));
    setWound(false);
    setFrameShape(b.width > b.height ? 'landscape' : 'portrait');
    setFrameNo(roll.exposuresUsed + pendingSaves + waiting + 1);
    setCaption('');
    setLocation('');
    const offline = !navigator.onLine;
    setOfflineShot(offline);
    const id = pre ?? Date.now() + Math.random();
    const s: Shot = new Shot({
      uid: user!.uid, groupId: roll.groupId, rollId: roll.id, preset: roll.preset, dateStamp: roll.dateStamp, seed: j.seed, capturedAt: at, source: b, offline, encrypt: !!group.settings.e2ee,
      requestId: j.requestId, lock: j.lock, raw: j.raw,
      // after Done the shot saves in the background; only the one on screen updates the note screen
      onChange: (x) => {
        if (shot.current !== s) return background.current.get(s)?.(x);
        setSnap(x);
        setHeld(x.state === 'cancelled' || (x.state === 'failed' && (x.lost || x.storageFull)) ? null : x.state === 'saved' ? { id, roll: x.remaining ?? 0 } : x.state === 'queued' ? { id, queue: waitingRef.current } : { id });
        if (x.storageFull) say(STORAGE_FULL, 'error');
      },
    });
    shot.current = s;
    setSnap(s.snapshot);
    setHeld({ id });
    void s.start();
    // the camera closed between the press and now (a tab tapped at once): leaving isn't undoing
    if (!mounted.current) return void s.commitOrKeep().catch(() => undefined);
    setUndoUntil(Date.now() + UNDO_SECONDS * 1000);
    setUndoLeft(UNDO_SECONDS);
    setStage('note');
    // a press from the shutter already took its exposure off the counter (`pre`); the phone-camera fallback didn't
    const left = Math.max(0, remainingRef.current - (pre != null ? 0 : 1));
    announce(`Shot taken. ${exposuresLeft(left)}. Undo for ${UNDO_SECONDS} seconds.`);
  }

  function shutterPressed() {
    if (stage !== 'camera') return;
    clear();
    if (!rollOpen) return;
    if (remaining <= 0) return say('No exposures left on this roll.');
    if (!wound) {
      // the readout already says to wind: shake the wheel and flash the readout instead of new text
      setNudge((n) => n + 1);
      vibrate([8, 40, 8]);
      // two dead presses within 10 s bring the coach back once a session
      const now = Date.now();
      deadPresses.current = [...deadPresses.current.filter((t) => now - t < 10_000), now];
      if (deadPresses.current.length >= 2 && coachDone && !deadCoachUsed.current) {
        deadCoachUsed.current = true;
        setDeadCoach(true);
      }
      return;
    }
    if (camState === 'live') {
      // one press, one shot: a second tap while this one is being captured does nothing
      if (firing.current) return;
      firing.current = true;
      // it stays set until the camera stage is back (after Done or Undo): a tap that lands before the
      // note stage has rendered must not start a second shot
      void shoot().then((took) => !took && (firing.current = false), () => (firing.current = false));
    } else if (camState === 'starting') {
      // the camera is warming up (after a note, or opening): the shot fires once it's live
      queuedPress.current = Date.now();
    } else if (camState === 'denied' || camState === 'none' || camState === 'unsupported') nativeInput.current?.click();
  }
  const queuedPress = useRef(0);
  const pressLater = useRef(shutterPressed);
  pressLater.current = shutterPressed;
  useEffect(() => {
    if (camState === 'starting') return;
    const at = queuedPress.current;
    queuedPress.current = 0;
    // a press only counts for a moment: an old one never fires a surprise shot
    if (camState === 'live' && at && Date.now() - at < PRESS_HOLD_MS) pressLater.current();
  }, [camState]);
  const firing = useRef(false);
  useEffect(() => {
    if (stage === 'camera') firing.current = false;
  }, [stage]);

  /** A drag stopped short of a full wind: say so until the wind is done (the slider's value says the %). */
  function windShort() {
    if (!noticeUp) say('Keep winding…', 'info', undefined, KEEP_WINDING_MS);
  }

  function onWound() {
    if (event?.text === 'Keep winding…') clear();
    setWound(true);
    announce('Film wound. Ready to shoot.');
    if (!coachDone) {
      writeFlag(KEYS.coach, true);
      setCoachDone(true);
    }
    setDeadCoach(false);
  }

  /** Resolves true once the shot has begun (the note stage is on its way). */
  async function shoot(): Promise<boolean> {
    const v = video.current;
    if (!v || !v.videoWidth) return false;
    const track = stream.current?.getVideoTracks()[0];
    if (sound) playShutter();
    vibrate(15);
    // the counter flips at the press: claim the exposure and let that paint before the capture's heavy work
    const pre = Date.now() + Math.random();
    setHeld({ id: pre });
    // From here the shot exists. If the page dies before its frame is on the phone, the unload
    // handlers capture and keep it at once (keepPressed).
    const requestId = randomRequestId();
    const shape = viewportLandscape ? 4 / 3 : 3 / 4;
    const deg = rotationFor(sideways);
    const mirror = facing === 'user';
    const p: Pressing = { requestId, lock: holdShotLock(requestId), seed: seedFrom(randomRequestId()), at: Date.now(), canvas: null, raw: null, capture: () => drawFrame(v, shape, deg, mirror) };
    pressing.current.add(p);
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    if (flash && facing === 'user') {
      setScreenFlash(true);
      await new Promise((r) => setTimeout(r, 180));
    }
    if (flash && torchSupported && track) await track.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] }).catch(() => undefined);
    // Capture exactly what the viewfinder shows (3:4, or 4:3 in a landscape UI), turned upright.
    if (!p.canvas) {
      p.canvas = p.capture();
      p.at = Date.now();
    }
    const c = p.canvas;
    if (!c) {
      pressing.current.delete(p);
      void p.lock.then((u) => u());
      setHeld(null);
      return false;
    }
    if (flash && torchSupported && track) await track.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] }).catch(() => undefined);
    setScreenFlash(false);
    setBlink(true);
    setTimeout(() => setBlink(false), reduce ? 0 : 220);
    // The frame's JPEG is made while the shot carries on; until its write starts, the unload
    // handlers keep the pixels instead.
    const bitmap = await createImageBitmap(c);
    const written = canvasBlob(c).then((b) => {
      if (!p.raw && b) p.raw = keepRaw(rawOf(p, b));
      pressing.current.delete(p);
      return p.raw;
    });
    begin(bitmap, p.at, { requestId, lock: p.lock, raw: written, seed: p.seed }, pre);
    return true;
  }

  /** The page is going away between the press and the frame's write: capture and keep it now, synchronously. */
  const keepPressedRef = useRef(() => {});
  keepPressedRef.current = () => {
    for (const p of pressing.current) {
      if (p.raw) continue;
      const c = (p.canvas ??= p.capture());
      const img = c?.getContext('2d')?.getImageData(0, 0, c.width, c.height);
      if (img) p.raw = keepRaw(rawOf(p, img));
    }
  };
  const rawOf = (p: Pressing, frame: Blob | ImageData) => ({ id: p.requestId, uid: user!.uid, groupId: roll.groupId, rollId: roll.id, preset: roll.preset, dateStamp: roll.dateStamp, seed: p.seed, capturedAt: p.at, encrypt: !!group.settings.e2ee, frame });

  /** Phone-camera fallback (when the in-app camera can't open). Only brand-new shots are accepted. */
  async function fromPhoneCamera(f: File | undefined) {
    if (!f) return;
    if (!f.type.startsWith('image/') && f.type !== '') return say('That isn’t a photo.', 'error');
    const age = Date.now() - f.lastModified;
    if (!f.lastModified || age > FALLBACK_FILE_MAX_AGE_MS || age < -60_000) {
      return say('Only photos taken just now, please.', 'error', 'FilmRoll only takes photos shot just now, no old ones from your library.');
    }
    if (remaining <= 0 || !rollOpen) return say('No exposures left on this roll.');
    const id = randomRequestId();
    const p: Pressing = { requestId: id, lock: holdShotLock(id), seed: seedFrom(randomRequestId()), at: Date.now(), canvas: null, raw: null, capture: () => null };
    p.raw = keepRaw(rawOf(p, f));
    try {
      begin(await decode(f), p.at, { requestId: id, lock: p.lock, raw: p.raw, seed: p.seed });
    } catch (e) {
      void p.lock.then((u) => u());
      void p.raw.then(() => dropRaw(id));
      say('Couldn’t read that photo. Try again.', 'error', errorMessage(e));
    }
  }

  async function undo() {
    const s = shot.current;
    if (!s || !(await s.cancel())) return;
    shot.current = null;
    setSnap(null);
    setHeld(null);
    setUndoUntil(0);
    setWound(true); // the frame wasn't used, so the film is still wound
    focusShutter.current = true;
    setStage('camera');
    say('Shot discarded, the exposure is back.');
    announce(`Shot discarded. ${exposuresLeft(Math.min(rollLeft, remainingRef.current + 1))}.`);
  }

  /** Finish saving a shot in the background (it keeps itself on the phone if it can't get there now). */
  function saveInBackground(s: Shot, claim: Claim | null) {
    // no claim: the roll or the queue already counts this shot
    if (claim) setSaving((list) => [...list, claim]);
    let settled = false;
    const settle = (c: Claim | null) => {
      settled = true;
      if (claim) setSaving((list) => (c ? list.map((x) => (x.id === claim.id ? c : x)) : list.filter((x) => x.id !== claim.id)));
    };
    const wasQueued = s.snapshot.state === 'queued';
    // A server hiccup after Done: say at once that the shot is kept here and will upload (it's in the
    // phone's journal, and joins the queue if the retries don't get through), not 10 s later.
    let told = false;
    const tell = () => {
      if (told) return;
      told = true;
      say('Kept on this phone. Uploading soon.');
      announce('Kept on this phone, uploads later.');
    };
    background.current.set(s, (x) => {
      if (x.state === 'failed' && !x.lost && !x.storageFull && navigator.onLine) tell();
    });
    (async () => {
      // no signal, or a server hiccup that outlasts the retries: it's kept on the phone and uploads by itself
      await s.commitOrKeep();
      const snap = s.snapshot;
      if (snap.state === 'queued') {
        // now counted as "waiting" (it may have joined the queue on the note screen already)
        settle(claim?.queue != null ? claim : claim && { id: claim.id, queue: waitingRef.current });
        await s.saveNote().catch(() => undefined);
        if (!navigator.onLine) say('No signal. Kept on this phone for now.');
        else if (!wasQueued) tell();
        return;
      }
      if (snap.state === 'saved') {
        settle(claim && { id: claim.id, roll: snap.remaining ?? 0 }); // the roll itself counts this shot once it updates
        await s.saveNote().catch((e) => say('Shot saved, but its note didn’t.', 'error', errorMessage(e)));
        return;
      }
      if (snap.state === 'failed') say(snap.storageFull ? STORAGE_FULL : snap.lost ? 'Someone took the last frame first.' : 'A shot didn’t save. Check your signal.', 'error', snap.error ?? undefined);
    })().finally(() => {
      background.current.delete(s);
      if (!settled) settle(null);
    });
  }

  /** Done never waits: the shot keeps saving in the background while you carry on. */
  function done() {
    const s = shot.current;
    if (!s) return;
    s.setNote(caption.trim(), location.trim());
    setUndoUntil(0);
    setUndoLeft(0);
    shot.current = null;
    setSnap(null);
    setHeld(null);
    saveInBackground(s, held);
    const state = s.snapshot.state;
    const kept = offlineShot || !navigator.onLine || state === 'queued' || state === 'failed';
    announce(kept ? 'Kept on this phone, uploads later.' : 'Shot saved.');
    // the counter already took this shot off at the shutter
    if (remaining <= 0) {
      tookLast.current = true;
      return setStage('last');
    }
    focusShutter.current = true;
    setStage('camera');
    if (kept) return; // the background save says where it is
    if (!readFlag(KEYS.firstShot, false)) {
      // a device's first shot teaches the idea; then the develop clock says when
      writeFlag(KEYS.firstShot, true);
      return say('Saved. No one sees it till it develops.');
    }
    say(remaining <= 3 ? (remaining === 1 ? 'Last one. Make it count.' : `${remaining} left. Make them count.`) : SAVED[frameNo % SAVED.length]);
  }

  const leave = () => {
    stopStream();
    flush();
    nav(`/g/${roll.groupId}`);
  };
  // Escape closes the full-screen camera, like ✕.
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    if (embedded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role=dialog]')) leaveRef.current();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [embedded]);

  const status = snap?.state;
  const committed = status === 'committing' || status === 'saved';
  const shutterReady = wound && stage === 'camera' && remaining > 0 && rollOpen;
  // The shot can't be saved: someone took the last frame, or the phone had no room to keep it.
  const gone = status === 'failed' && !!(snap?.lost || snap?.storageFull);
  const saveReady = armed && !gone;
  // The note screen tells the truth about where the shot is (a dropped signal is not an error).
  const keptOffline = status !== 'saved' && !gone && (offlineShot || !online || !!snap?.network);
  const noteStatus = snap?.lost ? <span className="text-[#F2A08F]">Someone took the last frame first.</span>
    : snap?.storageFull ? <span className="text-[#F2A08F]">{STORAGE_FULL}</span>
    : keptOffline ? (snap?.kept ? 'Kept on this phone · uploads later' : 'Keeping it on this phone…')
    : status === 'queued' || status === 'failed' ? 'Kept on this phone. Uploading soon.'
    : status === 'saved' ? <span className="text-cream"><span className="whitespace-nowrap"><Check className="mr-1 inline size-4 align-[-3px] text-amber" />On</span> the roll</span>
    : status === 'committing' ? 'Saving to the roll…'
    : (snap?.progress ?? 0) >= 1 ? <span className="text-cream"><span className="whitespace-nowrap"><Check className="mr-1 inline size-4 align-[-3px] text-amber" />Tucked</span> away</span>
    // never "100%" while it isn't done: that's "Tucked away"
    : `Tucking it away… ${Math.min(99, Math.floor((snap?.progress ?? 0) * 100))}%`;
  const [picking, setPicking] = useState(false);
  const canSwitch = stage === 'camera' && (choices.length > 1 || (choices.length === 1 && choices[0].roll.id !== roll.id));

  // The camera's own shutter is the only one, on both routes and in every orientation (the tab bar's Camera tab is a link).
  // In landscape it turns into the ✓ that saves the shot on the note stage.
  const pressRef = useRef(() => {});
  pressRef.current = () => (stage === 'note' ? saveReady && done() : shutterPressed());
  const shutterLabel = stage === 'last' || remaining <= 0 ? 'No exposures left' : !rollOpen ? (roll.status === 'cancelled' ? 'Roll closed' : 'Roll developed') : wound ? 'Take photo' : 'Take photo, wind the film first';

  // The develop clock: the readout's resting line when nothing more urgent needs saying.
  const now = useNow(CLOCK_TICK_MS);
  const clock = developLine(roll, now, remaining);
  // The readout's resting line, most important first.
  const rest: ReadoutRest | null =
    stage === 'last' || !rollOpen ? null
      : !online ? { kind: 'offline', text: waiting ? `Offline · ${waiting} waiting on this phone` : 'Offline · shots wait on this phone' }
      : waiting ? { kind: 'uploading', text: `Uploading ${waiting} waiting shot${waiting === 1 ? '' : 's'}…` }
      : stage === 'camera' && coach ? { kind: 'coach', text: 'Drag the wheel to wind the film' }
      : stage === 'camera' && !wound && teachWind && !noticeUp ? { kind: 'wind', text: 'Wind the film to shoot' }
      : clock ? { kind: 'clock', text: clock }
      : null;
  const clockId = useId();

  const live = camState === 'live';
  const frame = String(frameNo).padStart(2, '0');
  const fallbackLabel = coarse ? 'Use the phone’s camera instead' : 'Choose a photo taken just now';
  const fallbackShort = coarse ? 'Use phone camera' : 'Choose a photo';
  const openChooser = () => nativeInput.current?.click();
  const tryAgain = () => void startStream(facing);
  const standalone = typeof matchMedia !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

  // Landscape: the rail on one edge, the controls under the other thumb (mirrored for the left hand).
  const railSide = leftHand ? 'right' : 'left';
  const ctlW = tinyLand ? 112 : 120;
  // Home's rail is the app's dark NavRail (72 px + the notch); /camera's holds only ✕ (64 px)
  const railW = embedded ? (railSide === 'left' ? 'calc(var(--rail-w) + env(safe-area-inset-left, 0px))' : 'calc(var(--rail-w) + env(safe-area-inset-right, 0px))') : '4rem';
  const groupDot = cardTheme(group).bg;
  const landVars = { '--ctl-w': `${ctlW}px` } as CSSProperties;

  // ---------- pieces ----------
  const counter = <Counter remaining={remaining} saving={pendingSaves} pending={pendingSaves > 0 || waiting > 0} style={turn} sideways={sideways !== 'portrait'} />;
  const title = (
    <button
      type="button"
      disabled={!canSwitch}
      onClick={() => setPicking(true)}
      className={cx('flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-full px-3 py-1 transition-colors active:bg-white/8 disabled:active:bg-transparent', viewportLandscape ? 'items-start text-left' : 'items-center text-center')}
      aria-label={canSwitch ? `Shooting on ${group.name}, ${roll.name}. Switch roll` : `${group.name}, ${roll.name}`}
      aria-describedby={clock ? clockId : undefined}
      data-roll-title
    >
      <span className="flex max-w-full items-center gap-1.5 text-[15px] font-semibold leading-5 text-cream">
        {/* the group's colour, its "film box" (decorative) */}
        <span aria-hidden className="size-2.5 shrink-0 rounded-full ring-1 ring-inset ring-white/20" style={{ background: groupDot }} />
        <span className="truncate">{group.name}</span>
        {canSwitch && <ChevronDown className="size-4 shrink-0 text-cream/68" strokeWidth={2} aria-hidden />}
      </span>
      <span className="block max-w-full truncate text-[12px] leading-4 text-cream/68">{roll.name} · {PRESETS[roll.preset].code}</span>
    </button>
  );
  const readout = (className: string, style?: CSSProperties) => <Readout event={event} rest={rest} pulse={nudge} className={className} style={style} />;

  // the notice that takes the viewfinder's place when there's no picture (F19)
  const notice = (small: boolean) => {
    if (!rollOpen && stage === 'camera') {
      return roll.status === 'cancelled'
        ? <CameraNotice kind="closed" small={small} heading="This roll was closed." primary={{ label: `Back to ${group.name}`, onClick: leave }} />
        : <CameraNotice kind="developed" small={small} heading={`${roll.name} just developed.`} body="Every shot is in the album now." primary={{ label: 'See the photos', onClick: () => nav(`/g/${roll.groupId}/r/${roll.id}`) }} />;
    }
    switch (camState) {
      case 'prompt':
        return <CameraNotice kind="prompt" small={small} heading="FilmRoll needs your camera to take shots." body="Nobody sees them till the roll develops." primary={{ label: 'Turn on camera', onClick: () => { setAsked(true); } }} />;
      case 'denied':
        return <CameraNotice kind="denied" small={small} heading="Camera is off for FilmRoll." hint={deniedHint(navigator.userAgent, standalone)} primary={{ label: fallbackLabel, short: fallbackShort, onClick: openChooser }} secondary={{ label: 'Try again', onClick: tryAgain }} />;
      case 'none':
        return <CameraNotice kind="none" small={small} heading="No camera found on this device." primary={{ label: fallbackLabel, short: fallbackShort, onClick: openChooser }} />;
      case 'busy':
        return <CameraNotice kind="busy" small={small} heading="Your camera is busy in another app." body="Close the other app, then try again." primary={{ label: 'Try again', onClick: tryAgain }} />;
      case 'stopped':
        return <CameraNotice kind="stopped" small={small} heading="Camera stopped." primary={{ label: 'Tap to restart', onClick: tryAgain }} />;
      case 'unsupported':
        return <CameraNotice kind="unsupported" small={small} heading="This browser can’t open the camera." body="You can still shoot with your phone’s camera." primary={{ label: fallbackLabel, short: fallbackShort, onClick: openChooser }} />;
      default:
        return null;
    }
  };

  const dateStamp = roll.dateStamp && live && (
    <span
      className={cx(
        'pointer-events-none absolute font-mono text-sm text-stamp/80',
        sideways === 'portrait' ? 'bottom-4 right-5' : sideways === 'left' ? 'bottom-4 left-5 origin-bottom-left' : 'right-4 top-[56px] origin-top-right',
      )}
      // turned to read upright for the person, its end in their bottom-right corner
      style={sideways === 'portrait' ? undefined : { transform: `rotate(${iconTurn}deg)${sideways === 'left' ? ' translateX(-100%)' : ' translateY(-100%)'}` }}
    >
      {dateStampText(Date.now())}
    </span>
  );

  const viewfinder = (small: boolean, style: CSSProperties, className?: string) => (
    <div
      // the video is clipped to the rounded frame, so no corner of it shows outside the curve
      className={cx('absolute isolate overflow-hidden rounded-[28px] bg-[#1F1C1A] [clip-path:inset(0_round_28px)]', className)}
      style={style}
      data-viewfinder
    >
      <video
        ref={(el) => {
          // The section re-mounts after the note screen; re-attach the live stream.
          video.current = el;
          if (el && stream.current && el.srcObject !== stream.current) {
            el.srcObject = stream.current;
            void el.play().catch(() => undefined);
          }
        }}
        playsInline
        muted
        autoPlay
        className={cx('size-full rounded-[28px] object-cover transition-[filter] duration-150', facing === 'user' && '-scale-x-100', !live && 'opacity-0')}
        style={{ filter: `${viewfinderFilter(roll)}${wound ? '' : ' brightness(0.55) blur(1px)'}` }}
        aria-label="Viewfinder"
      />
      {/* a soft vignette on the picture only (under any notice, so its buttons stay flat) */}
      <div className="pointer-events-none absolute inset-0 rounded-[28px] shadow-[inset_0_0_48px_rgba(0,0,0,0.45)]" />
      {camState === 'starting' && rollOpen && (
        <p className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-small text-cream/68">
          <span aria-hidden className="size-2.5 animate-pulse rounded-full bg-amber motion-reduce:animate-none" />
          Warming up the camera…
        </p>
      )}
      {/* the notice slot is a live region of its own, so a notice appearing is said once */}
      <div aria-live="polite" className="pointer-events-none absolute inset-0 [&>*]:pointer-events-auto">{notice(small)}</div>
      {/* frame guides */}
      <div className="pointer-events-none absolute inset-0 rounded-[28px] ring-1 ring-inset ring-white/10" />
      {dateStamp}
      {/* flash and sound sit in the top corners, out of the thumb's way to the shutter (hollow = off, solid = on) */}
      {live && rollOpen && (
        <button className={cx(CORNER, 'left-2')} onClick={() => { setFlash(!flash); writePref('flash', !flash); }} aria-pressed={flash} aria-label={`Flash ${flash ? 'on' : 'off'}`}>
          <span className={cx(DISC, flash ? 'bg-amber text-body' : DISC_OFF)}>{flash ? <Zap className="size-5" style={turn} /> : <ZapOff className="size-5" style={turn} />}</span>
        </button>
      )}
      {/* behind a notice neither does anything (no live camera), and the notice needs the room */}
      {!noticeUp && (
        <button className={cx(CORNER, 'right-2')} onClick={() => { setSound(!sound); writePref('sound', !sound); }} aria-pressed={sound} aria-label="Sound">
          <span className={cx(DISC, sound ? 'bg-cream text-body' : DISC_OFF)}>{sound ? <Volume2 className="size-5" style={turn} /> : <VolumeX className="size-5" style={turn} />}</span>
        </button>
      )}
      <AnimatePresence>{blink && <motion.div className="absolute inset-0 bg-black" initial={{ opacity: 1 }} animate={{ opacity: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} />}</AnimatePresence>
    </div>
  );

  // Switch camera: drawn only when there's a second camera (its slot keeps its width so the row stays balanced).
  const switchBtn = (cls: string, size = 'size-[52px]') => (
    <IconButton
      label="Switch camera"
      disabled={!live}
      onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}
      className={cx(size, 'shrink-0 bg-body-2 text-cream ring-1 ring-inset ring-white/6 active:bg-white/15 disabled:opacity-30', (!canFlip && camState !== 'starting') || (!live && camState !== 'starting') || !rollOpen ? 'invisible' : '', cls)}
    >
      <SwitchCamera className="size-[22px]" strokeWidth={1.75} style={turn} />
    </IconButton>
  );
  const wheel = (vertical: boolean, small: boolean, cls?: string) =>
    windOn && rollOpen && stage !== 'last' ? (
      <div className={cx('shrink-0', cls)}>
        <WindWheel wound={wound} onWound={onWound} onEngage={enableTilt} onShort={windShort} sound={sound} nudge={nudge} vertical={vertical} compact={small} turn={sideways !== 'portrait' ? turn : undefined} coach={coach} calm={noticeUp} />
      </div>
    ) : (
      <span className={cx(vertical ? 'h-[96px] w-[56px]' : small ? 'h-[48px] w-[96px]' : 'h-[56px] w-[96px]', 'shrink-0', cls)} aria-hidden />
    );
  // The side shutter (full-screen camera and landscape): the shutter on the camera stage, the ✓ on the note stage.
  const sideShutter = (px: number) => {
    const save = stage === 'note';
    const inert = stage === 'last' || remaining <= 0 || !rollOpen;
    const face = save ? (saveReady ? 'saveArmed' : !armed && !gone ? 'arming' : 'saveInert') : shutterReady ? 'cocked' : 'hollow';
    const solid = face === 'cocked' || face === 'saveArmed';
    return (
      <button
        type="button"
        onClick={() => pressRef.current()}
        aria-label={save ? 'Save this shot' : shutterLabel}
        aria-disabled={(save && !saveReady) || (!save && inert) ? true : undefined}
        data-shutter
        className={cx('grid shrink-0 place-items-center rounded-full ring-[3px] ring-inset transition-transform active:scale-90 aria-disabled:active:scale-100 motion-reduce:active:scale-100', solid ? 'ring-cream/85' : 'ring-cream/40')}
        style={{ width: px, height: px }}
      >
        <ShutterFace face={face} size={px < 80 ? 'md' : 'lg'} />
      </button>
    );
  };

  // ---------- the stages ----------
  const fade = reduce ? { duration: 0 } : { duration: 0.12 };
  const cameraExit = { opacity: 0, transition: reduce ? { duration: 0 } : { delay: 0.12, duration: 0.1 } };
  // one row for the caption when the note stage is very short (large text on a small phone), so every
  // row of fields fits whole above Done instead of one showing half-cut
  const noteSlim = (land: boolean) => land || tightNote;
  const noteFields = (land: boolean) => (
    <>
      {/* the status wraps as words beside its frame number (never a number alone on a line); with no
          room for Undo beside it at very large text, Undo goes under it */}
      <div className="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="flex min-w-0 flex-[1_1_4.5rem] items-baseline text-small text-cream/68">
          {group.settings.e2ee && <Lock className={cx('mr-1 inline size-4 shrink-0 self-center text-cream/60', !land && 'note-lock')} aria-label="End-to-end encrypted" />}
          <span className="note-frame-no shrink-0 whitespace-pre font-mono text-amber">{frame} · </span>
          <span className="min-w-0">{noteStatus}</span>
        </p>
        {!committed && !gone && undoLeft > 0 && (
          <button onClick={undo} aria-label={`Undo, ${Math.ceil(undoLeft)} seconds left`} className="relative flex h-[44px] shrink-0 items-center gap-1.5 overflow-hidden rounded-full bg-white/10 px-4 text-label text-cream active:bg-white/20">
            <span className="absolute inset-y-0 left-0 bg-white/12" style={{ width: `${(undoLeft / UNDO_SECONDS) * 100}%` }} />
            <RotateCcw className="relative size-4" aria-hidden /> <span className="relative">Undo {Math.ceil(undoLeft)}</span>
          </button>
        )}
      </div>
      <TextArea
        value={caption}
        onChange={(e) => setCaption(e.target.value.slice(0, LIMITS.caption))}
        onKeyDown={(e) => {
          // Return moves on to Location (Shift+Return still adds a line)
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            document.querySelector<HTMLInputElement>('input[aria-label="Location"]')?.focus();
          }
        }}
        rows={noteSlim(land) ? 1 : 2}
        enterKeyHint="next"
        placeholder={land ? 'Add a note (optional)' : tightNote ? 'Add a note' : 'Add a note to this shot (optional)'}
        aria-label="Caption"
        className={cx(FIELD, 'shrink-0', noteSlim(land) && '!min-h-12 !py-3')}
      />
      <div className="note-loc flex h-12 shrink-0 items-center gap-2">
        <MapPin className="size-5 shrink-0 text-cream/55" strokeWidth={1.75} aria-hidden />
        <TextInput
          value={location}
          onChange={(e) => setLocation(e.target.value.slice(0, LIMITS.location))}
          onKeyDown={(e) => e.key === 'Enter' && !gone && done()}
          enterKeyHint="done"
          placeholder="Location"
          aria-label="Location"
          className={cx(FIELD, '!h-12 !min-h-12 min-w-0 !py-2')}
        />
        {profile?.city && !location && <button className="note-city h-11 max-w-[40%] shrink-0 truncate rounded-full bg-body-2 px-3.5 text-label text-cream ring-1 ring-inset ring-white/10 active:bg-white/15" onClick={() => setLocation(profile.city)}>{profile.city}</button>}
      </div>
      {!land && (
        <p className="note-peek line-clamp-2 shrink-0 text-center text-caption text-cream/68">
          {group.settings.e2ee ? <><Lock className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />Encrypted. No peeking until the roll develops.</> : 'No peeking until the whole roll develops.'}
        </p>
      )}
    </>
  );
  // Done (or, when the shot can't be saved, the way back). Where a ✓ sits in the shutter's spot, Done is its quiet twin.
  const doneSlot = (quiet: boolean) =>
    gone ? (
      <button className={SLOT_PRIMARY} onClick={() => { shot.current = null; focusShutter.current = true; setStage(remaining > 0 ? 'camera' : 'last'); }}>Back to the camera</button>
    ) : (
      <button className={quiet ? SLOT_QUIET : SLOT_PRIMARY} onClick={done}>
        <Check className="size-5 stroke-[2.5]" aria-hidden />Done
      </button>
    );
  const card = (style: CSSProperties) => (
    <motion.div
      className={cx('note-card relative flex flex-col items-center justify-center gap-2 rounded-md bg-gradient-to-br from-[#4a2a1a] to-[#1a100b] text-center shadow-print', frameShape === 'landscape' ? 'aspect-[4/3]' : 'aspect-[3/4]')}
      style={style}
      initial={reduce ? false : { x: 40 }}
      animate={{ x: 0 }}
      transition={{ type: 'spring', damping: 20 }}
      aria-hidden
    >
      <div className="absolute inset-x-2 top-1.5 h-2.5 sprockets-rect opacity-60" />
      <div className="absolute inset-x-2 bottom-1.5 h-2.5 sprockets-rect opacity-60" />
      <span className="note-card-no font-mono text-amber">{frame}</span>
      <span className="note-card-word px-2 font-mono text-[12px] uppercase tracking-[0.2em] text-amber">undeveloped</span>
    </motion.div>
  );
  // the end of the roll; the film strip gives way when there isn't room (large text, landscape)
  const lastBlock = (
    <div className="end-stage size-full overflow-y-auto">
      <div className="flex min-h-full flex-col items-center justify-center gap-5 px-6 py-4 text-center">
        <div className="end-strip w-full max-w-sm overflow-hidden">
          <motion.div initial={reduce ? false : { x: '40%' }} animate={{ x: '-20%' }} transition={{ duration: reduce ? 0 : 1.2, ease: [0.3, 0.7, 0.2, 1] }}>
            <FilmStrip className="w-[160%]">
              <div className="grid grid-cols-6 gap-1.5 py-1">
                {Array.from({ length: 6 }, (_, i) => {
                  const n = roll.capacity - 4 + i;
                  return <div key={i} aria-hidden className="grid aspect-[4/5] place-items-center rounded-[3px] bg-gradient-to-br from-[#4a2a1a] to-[#1d120c] font-mono text-[10px] text-amber/70">{n > 0 && n <= roll.capacity ? n : ''}</div>;
                })}
              </div>
            </FilmStrip>
          </motion.div>
        </div>
        {/* the panel follows the roll: off to be developed → developing → developed, with the way in */}
        <div className="space-y-2" data-end-state={roll.status}>
          <h2 className="font-display text-title">{developedNow ? `${roll.name} just developed.` : 'That’s the whole roll!'}</h2>
          <p className="end-copy text-body text-cream/68">
            {developedNow ? 'Every shot is in the album now.' : roll.status === 'developing' ? 'Developing now…' : 'That was the last shot — your film is off to be developed.'}
          </p>
          {developedNow && tookLast.current && <p className="end-copy text-small text-amber">You took the last shot. You’re the first to see it.</p>}
        </div>
        <div className="flex w-full max-w-sm flex-col gap-3">
          {developedNow && (
            <button className={cx(SLOT_PRIMARY, 'h-auto min-h-[52px] px-6 py-3 leading-tight')} onClick={() => nav(`/g/${roll.groupId}/r/${roll.id}`)}>See the photos</button>
          )}
          {/* quiet (outlined): it neither fires nor saves. A long group name wraps rather than cuts off. */}
          <button className={cx(SLOT_QUIET, 'h-auto min-h-[52px] px-6 py-3 leading-tight')} onClick={leave}>Back to {group.name}</button>
        </div>
      </div>
    </div>
  );
  const noteLabel = `Shot ${frame}, add a note`;

  return (
    <main
      className={cx(
        // above the tab bar (z-40), so the roll switcher sheet covers it
        'fixed inset-x-0 top-0 z-[41] flex flex-col bg-body text-cream',
        viewportLandscape || !embedded ? 'bottom-0' : '',
        !viewportLandscape && 'mx-auto max-w-[480px]',
      )}
      // ends at the top of the tab bar (its row is 3.5rem + a 1 px border, so it grows with larger text)
      style={embedded && !viewportLandscape ? { bottom: 'calc(max(var(--nav-h), 3.5rem + 1px) + var(--safe-bottom))' } : undefined}
      aria-label="Camera"
      data-layout={viewportLandscape ? (bigLand ? 'land-large' : 'land') : compact ? 'compact' : 'portrait'}
    >
      {clock && <span id={clockId} className="sr-only">{clock}</span>}
      {announcer}
      {viewportLandscape ? (
        <>
          {embedded ? <NavRail side={railSide} dark withProfile /> : <CameraRail side={railSide} onClose={leave} />}
          {/* everything between the rail and the control column; placed from one set of numbers so nothing moves between stages */}
          <div
            className={cx('cam-land absolute inset-y-0', bigLand ? (railSide === 'left' ? 'right-0' : 'left-0') : railSide === 'left' ? 'right-[calc(var(--ctl-w)+env(safe-area-inset-right,0px))]' : 'left-[calc(var(--ctl-w)+env(safe-area-inset-left,0px))]')}
            style={{ ...landVars, [railSide]: railW }}
          >
            <div className={cx('cam-land-geo absolute inset-0', bigLand && 'cam-land-big')}>
              <div className="absolute flex h-11 items-center gap-2" style={{ top: 'var(--g-top)', left: 'var(--vf-x)', width: 'var(--vf-w)' }}>
                {counter}
                {title}
              </div>
              {readout('absolute', { top: 'calc(var(--g-top) + 2.75rem + 4px)', left: 'var(--vf-x)', width: 'var(--vf-w)' })}
              <AnimatePresence initial={false}>
                {stage === 'camera' && (
                  <motion.section key="cam" className="pointer-events-none absolute inset-0 [&>*]:pointer-events-auto" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={cameraExit}>
                    <Leaving>{viewfinder(true, { top: 'var(--vf-top)', left: 'var(--vf-x)', width: 'var(--vf-w)', height: 'var(--vf-h)' })}</Leaving>
                  </motion.section>
                )}
                {stage === 'note' && (
                  <motion.section
                    key="note"
                    ref={noteRef}
                    tabIndex={-1}
                    aria-label={noteLabel}
                    className={cx('note-land absolute z-10 flex items-center justify-center gap-4 bg-body px-4 !outline-none', leftHand && 'flex-row-reverse')}
                    style={{ top: 'var(--vf-top)', height: 'var(--vf-h)', left: bigLand ? 'var(--vf-x)' : 0, right: bigLand ? 'auto' : 0, width: bigLand ? 'var(--vf-w)' : undefined }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: fade }}
                    exit={{ opacity: 0, transition: { duration: 0 } }}
                    onAnimationComplete={(def: { opacity?: number }) => def.opacity === 1 && setNoteShown(true)}
                  >
                    {/* the card sits next to the fields; when there's no room for it the fields are centred */}
                    <div className={cx('note-land-cell grid h-full min-w-0 flex-1 items-center [container-type:size]', leftHand ? 'justify-items-start' : 'justify-items-end')}>
                      <div className="note-card-land contents">{card(frameShape === 'landscape' ? { width: 'min(100cqw, 133cqh, 360px)' } : { height: 'min(100cqh, 75cqw * 4 / 3)' })}</div>
                    </div>
                    <div ref={scrollFade} className="scroll-fade flex max-h-full w-[min(304px,calc((100%-16px)*0.68))] shrink-0 flex-col gap-2 overflow-y-auto">
                      {noteFields(true)}
                      {doneSlot(!gone)}
                    </div>
                  </motion.section>
                )}
                {stage === 'last' && (
                  // under the title row and readout, which stay in view (counter 00)
                  <motion.section key="last" className="absolute z-10 bg-body" style={{ top: 'var(--vf-top)', height: 'var(--vf-h)', left: bigLand ? 'var(--vf-x)' : 0, right: bigLand ? 'auto' : 0, width: bigLand ? 'var(--vf-w)' : undefined }} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }}>
                    {lastBlock}
                  </motion.section>
                )}
              </AnimatePresence>
              {bigLand && (
                <div className="absolute inset-y-0" style={{ left: 'calc(var(--vf-x) + var(--vf-w) + 24px)', width: 'var(--ctl-w)' }}>
                  <LandControls ctl={{ sw: switchBtn, wheel, shutter: sideShutter, stage, tiny: false }} />
                </div>
              )}
            </div>
          </div>
          {!bigLand && (
            <div className={cx('absolute inset-y-0', railSide === 'left' ? 'right-0 pr-[env(safe-area-inset-right)]' : 'left-0 pl-[env(safe-area-inset-left)]')} style={{ width: `calc(${ctlW}px + env(safe-area-inset-${railSide === 'left' ? 'right' : 'left'}, 0px))` }}>
              <LandControls ctl={{ sw: switchBtn, wheel, shutter: sideShutter, stage, tiny: tinyLand }} />
            </div>
          )}
        </>
      ) : (
        <>
          {/* top bar */}
          <div className={cx('shrink-0 px-3', compact ? 'pt-1' : 'pt-safe')}>
            <div className={cx('flex items-center gap-2', compact ? 'h-12' : 'h-[52px]')}>
              {!embedded && <IconButton label="Close camera" onClick={leave} className="text-cream active:bg-white/10"><X className="size-6" strokeWidth={1.75} /></IconButton>}
              {embedded && counter}
              {title}
              {embedded ? <ProfileButton /> : counter}
            </div>
          </div>
          {/* the stage: the readout and the viewfinder are placed from the same numbers, so neither moves */}
          <div className="cam-body relative min-h-0 flex-1">
            {/* Home: the same control row as /camera, 112 px (96 on short phones), with no safe-area term (the tab bar takes it) */}
            <div className={cx('cam-geo absolute inset-0', compact && 'cam-compact', !embedded && 'cam-full')} style={embedded ? ({ '--ctl': compact ? '96px' : '112px', '--chip': compact ? '-6px' : '-4px' } as CSSProperties) : undefined}>
              {readout(compact ? 'absolute left-4 right-4' : 'absolute left-1/2 -translate-x-1/2', compact ? { top: 'var(--ro-top)' } : { top: 'var(--ro-top)', width: 'var(--vf-w)' })}
              <AnimatePresence initial={false}>
                {stage === 'camera' && (
                  <motion.section key="cam" className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={cameraExit}>
                    <Leaving>
                    {viewfinder(compact, { top: 'var(--vf-top)', width: 'var(--vf-w)', height: 'var(--vf-h)' }, 'left-1/2 -translate-x-1/2')}
                    {/* controls: switch camera · the shutter (the only one on screen) · wind wheel */}
                    <div
                      className={cx(
                        'absolute inset-x-0 bottom-0 grid grid-cols-[1fr_auto_1fr] items-center',
                        embedded ? (compact ? 'pb-2 pt-3' : 'pb-3 pt-4') : 'pb-safe pt-[16px]',
                        compact ? 'px-[12px]' : 'px-[20px]',
                      )}
                      style={{ height: 'var(--ctl)' }}
                    >
                      {/* the wheel comes just before the shutter in tab order (wind, then shoot); the grid keeps the look */}
                      {leftHand ? (
                        <>
                          {wheel(false, compact, 'col-start-1 row-start-1 justify-self-start')}
                          <div className="col-start-2 row-start-1">{sideShutter(compact ? 72 : 80)}</div>
                          {switchBtn('col-start-3 row-start-1 justify-self-end', compact ? 'size-[48px]' : undefined)}
                        </>
                      ) : (
                        <>
                          {switchBtn('col-start-1 row-start-1 justify-self-start', compact ? 'size-[48px]' : undefined)}
                          {wheel(false, compact, 'col-start-3 row-start-1 justify-self-end')}
                          <div className="col-start-2 row-start-1">{sideShutter(compact ? 72 : 80)}</div>
                        </>
                      )}
                    </div>
                    </Leaving>
                  </motion.section>
                )}
                {stage === 'note' && (
                  <motion.section
                    key="note"
                    ref={noteRef}
                    tabIndex={-1}
                    aria-label={noteLabel}
                    className="note-stage absolute inset-x-0 bottom-0 z-10 flex flex-col bg-body !outline-none"
                    data-tight={tightNote || undefined}
                    style={{ top: 'var(--vf-top)' }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: fade }}
                    exit={{ opacity: 0, transition: { duration: 0 } }}
                    onAnimationComplete={(def: { opacity?: number }) => def.opacity === 1 && setNoteShown(true)}
                  >
                    {/* the undeveloped frame: no preview, just like film. It shrinks to fit, and goes when there's no room. */}
                    {/* the card sits 8 px under the readout on both routes; any spare room goes below it */}
                    <div className="note-card-cell flex min-h-0 flex-1 items-start justify-center pb-4 [container-type:size]">
                      {card(frameShape === 'landscape' ? { width: 'min(100cqw - 40px, 133cqh, 360px)' } : { height: 'min(100cqh, 280px)' })}
                    </div>
                    {/* Done stays pinned last, so it can never end up under the tab bar; the fields scroll if space runs out */}
                    {/* on Home the tab bar is under the camera's box, not over it: 16 px is enough */}
                    <div className={cx('mx-auto flex min-h-0 w-full max-w-md flex-col px-5', embedded ? 'pb-4' : 'pb-safe')}>
                      <div ref={scrollFade} className="scroll-fade flex min-h-0 flex-col gap-3 overflow-y-auto">{noteFields(false)}</div>
                      <div className="mt-3 shrink-0">{doneSlot(false)}</div>
                    </div>
                  </motion.section>
                )}
                {stage === 'last' && (
                  <motion.section key="last" className={cx('absolute inset-x-0 bottom-0 z-10 bg-body', !embedded && 'pb-safe')} style={{ top: 'var(--vf-top)' }} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }}>
                    {lastBlock}
                  </motion.section>
                )}
              </AnimatePresence>
            </div>
          </div>
        </>
      )}

      <AnimatePresence>{screenFlash && <motion.div className="fixed inset-0 z-50 bg-white" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.08 }} />}</AnimatePresence>
      <RollSwitcher open={picking} onClose={() => setPicking(false)} choices={choices} current={roll} onPick={onPick} />
      <input ref={nativeInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void fromPhoneCamera(e.target.files?.[0]); e.target.value = ''; }} />
    </main>
  );
}

interface LandCtl {
  sw: (cls: string, size?: string) => React.ReactNode;
  wheel: (vertical: boolean, small: boolean, cls?: string) => React.ReactNode;
  shutter: (px: number) => React.ReactNode;
  stage: Stage;
  tiny: boolean;
}

/** Landscape control column: Switch camera above, the shutter at the vertical centre, the wheel below (the thumb drags straight down). */
function LandControls({ ctl }: { ctl: LandCtl }) {
  const half = ctl.tiny ? 36 : 40;
  const gap = ctl.tiny ? 10 : 16;
  return (
    <div className="relative size-full">
      {ctl.stage === 'camera' && (
        <div className="absolute left-1/2 -translate-x-1/2" style={{ bottom: `calc(50% + ${half + gap}px)` }}>
          {ctl.sw('', ctl.tiny ? 'size-[48px]' : 'size-[52px]')}
        </div>
      )}
      {/* in tab order the wheel comes just before the shutter (wind, then shoot); placement keeps the look */}
      {ctl.stage === 'camera' && (
        <div className="absolute left-1/2 -translate-x-1/2" style={{ top: `calc(50% + ${half + gap}px)` }}>
          {ctl.wheel(true, ctl.tiny)}
        </div>
      )}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">{ctl.shutter(ctl.tiny ? 72 : 80)}</div>
    </div>
  );
}
