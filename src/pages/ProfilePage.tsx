import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { doc, updateDoc } from 'firebase/firestore';
import { BarChart3, Camera, ChevronRight, Info, LogOut, PlayCircle } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useMyGroups } from '@/hooks/useData';
import { RecoveryCodeSection } from '@/components/Encryption';
import { KEYS, readFlag, writeFlag } from '@/lib/cameraCopy';
import { Avatar, Button, Field, PageHeader, Sheet, TextArea, TextInput, Toggle, cx, useToast } from '@/components/ui';
import { db } from '@/lib/firebase';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { DEFAULT_NOTIFICATION_PREFS, LIMITS, TAGLINE } from '@shared/constants';
import { cleanText, displayNameError } from '@shared/validation';
import type { NotificationPrefs } from '@shared/types';
import { uploadAvatar } from './OnboardingPage';
import { disablePush, enablePush, pushStatus, type PushStatus } from '@/lib/push';
import { themeOf } from './GroupsPage';

const Tutorial = lazy(() => import('@/components/Tutorial'));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="eyebrow mb-2 px-1 text-ink-soft">{title}</h2>
      <div className="divide-y divide-line overflow-hidden rounded-[14px] bg-cream ring-1 ring-line">{children}</div>
    </section>
  );
}

/** A tappable row in a section: icon · label · chevron (or nothing for actions). */
const ROW = 'flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left text-copy font-medium transition-colors active:bg-paper-2';
const ICON = { className: 'size-5 shrink-0 text-ink-soft', strokeWidth: 1.75, 'aria-hidden': true } as const;
const CHEVRON = <ChevronRight className="size-[18px] shrink-0 text-ink-faint" aria-hidden />;

const PREF_LABELS: [keyof NotificationPrefs, string, string][] = [
  ['rollStarted', 'Group activity', 'New rolls and new members'],
  ['milestones', 'Roll progress', 'Halfway full, last few exposures'],
  ['developed', 'Developed film', 'When a roll is ready to see'],
  ['comments', 'Comments', 'When someone comments on your photo'],
];

export default function ProfilePage() {
  const { user, profile, signOut } = useAuth();
  const { groups } = useMyGroups();
  const toast = useToast();
  const [leftHand, setLeftHand] = useState(() => readFlag(KEYS.leftHand, false));
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [bio, setBio] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const [tutorial, setTutorial] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [push, setPush] = useState<PushStatus | null>(null);
  useEffect(() => {
    pushStatus().then(setPush, () => setPush('unsupported'));
  }, []);
  // The server decides who's an admin; the link only appears if it says yes.
  useEffect(() => {
    api.amIAdmin({}).then((r) => setAdmin(r.admin), () => setAdmin(false));
  }, []);
  if (!user || !profile) return null;
  const prefs = { ...DEFAULT_NOTIFICATION_PREFS, ...profile.notificationPrefs };

  const save = (data: Record<string, unknown>) => updateDoc(doc(db, 'users', user.uid), data).catch((e) => toast(errorMessage(e), 'error'));

  const joined = `Joined ${formatDate(profile.createdAt, { month: 'long', year: 'numeric' })}`;

  return (
    <div className="mx-auto max-w-lg">
      <PageHeader back title="Profile" />
      <div className="space-y-8 px-5 pt-2">
        <div className="space-y-4">
          <div className="flex items-center gap-4">
            <button onClick={() => file.current?.click()} className="relative shrink-0 rounded-full" aria-label="Change profile photo">
              <Avatar name={profile.displayName} url={profile.photoURL} size={72} ring="#F4EBDD" />
              <span className="absolute -bottom-0.5 -right-0.5 grid size-7 place-items-center rounded-full bg-ink text-cream ring-[3px] ring-paper"><Camera className="size-3.5" strokeWidth={2} aria-hidden /></span>
            </button>
            <input ref={file} type="file" accept="image/*" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                toast('Updating your photo…');
                await save({ photoURL: await uploadAvatar(user.uid, f) });
              } catch (err) {
                toast(errorMessage(err), 'error');
              }
            }} />
            <div className="min-w-0 flex-1">
              <h2 className="break-words font-display text-title">{profile.displayName}</h2>
              <p className="mt-0.5 text-small text-ink-soft">{profile.city ? `${profile.city} · ${joined}` : joined}</p>
            </div>
            <Button size="sm" variant="secondary" className="shrink-0" onClick={() => { setName(profile.displayName); setCity(profile.city); setBio(profile.bio); setEditing(true); }}>Edit</Button>
          </div>
          {profile.bio && <p className="text-copy text-ink">{profile.bio}</p>}
        </div>

        <Section title="Your groups">
          {groups.length === 0 ? (
            <p className="px-4 py-4 text-small text-ink-soft">You’re not in any groups yet.</p>
          ) : (
            groups.map((g) => (
              <Link key={g.id} to={`/g/${g.id}/settings`} className={ROW}>
                <span className="size-7 shrink-0 rounded-[8px] ring-1 ring-inset ring-black/6" style={{ background: themeOf(g).bg }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{g.name}</span>
                <span className="shrink-0 text-small text-ink-soft">{g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}</span>
                {CHEVRON}
              </Link>
            ))
          )}
        </Section>

        <Section title="Notifications">
          {push && push !== 'unsupported' && (
            push === 'on' || push === 'off' ? (
              <Toggle
                className="px-4"
                label="Push on this device"
                description="Pings for what you’ve switched on below."
                checked={push === 'on'}
                onChange={async (v) => {
                  try {
                    if (v) setPush(await enablePush(user.uid));
                    else {
                      await disablePush(user.uid);
                      setPush('off');
                    }
                  } catch (e) {
                    toast(errorMessage(e), 'error');
                  }
                }}
              />
            ) : (
              <div className="px-4 py-3">
                <p className="text-copy font-medium">Push on this device</p>
                <p className="text-small text-ink-soft">
                  {push === 'blocked' ? 'Blocked — allow notifications for this site in your browser or phone settings.' : 'On iPhone, add FilmRoll to your Home Screen (Share → Add to Home Screen) and open it from there to turn on push.'}
                </p>
              </div>
            )
          )}
          {PREF_LABELS.map(([k, l, d]) => (
            <Toggle key={k} className="px-4" label={l} description={d} checked={prefs[k]} onChange={(v) => save({ notificationPrefs: { ...prefs, [k]: v } })} />
          ))}
        </Section>

        <Section title="Camera">
          <Toggle
            className="px-4"
            label="Wind the film before each shot"
            description="Like a real disposable: turn the wheel to unlock the shutter. Off = the shutter is always ready. Turn off if winding is hard for you."
            checked={profile.windToShoot !== false}
            onChange={(v) => save({ windToShoot: v })}
          />
          <Toggle className="px-4" label="Wind wheel on the left" description="For your left thumb. The shutter stays in the middle. On this phone only." checked={leftHand} onChange={(v) => { setLeftHand(v); writeFlag(KEYS.leftHand, v); }} />
          <Toggle className="px-4" label="Resurface old rolls" description="Show “one year ago” moments in Past rolls." checked={profile.showMemories} onChange={(v) => save({ showMemories: v, notificationPrefs: { ...prefs, memories: v } })} />
        </Section>

        {groups.some((g) => g.settings.e2ee) && (
          <Section title="Privacy & security">
            <div className="px-4 py-4">
              <RecoveryCodeSection />
            </div>
          </Section>
        )}

        <Section title="More">
          <Link to="/about" className={ROW}><Info {...ICON} /> <span className="flex-1">About FilmRoll</span>{CHEVRON}</Link>
          <button className={ROW} onClick={() => setTutorial(true)}><PlayCircle {...ICON} /> <span className="flex-1">Replay the tutorial</span>{CHEVRON}</button>
          {/* owner-only: shown when the server confirms this account is an admin */}
          {admin && <Link to="/admin" className={ROW}><BarChart3 {...ICON} /> <span className="flex-1">Analytics</span>{CHEVRON}</Link>}
        </Section>

        <Section title="Account">
          <p className="px-4 py-3 text-small text-ink-soft">Signed in as {user.email ?? 'Google account'}</p>
          <button className={ROW} onClick={() => signOut()}><LogOut {...ICON} /> <span className="flex-1">Sign out</span></button>
          <button className={cx(ROW, 'text-danger')} onClick={() => setDeleting(true)}>Delete account…</button>
        </Section>
        <div className="space-y-0.5 pb-2 text-center text-caption text-ink-faint">
          <p>FilmRoll · {TAGLINE}</p>
          <p aria-label={`Version ${__APP_VERSION__}`}>Version {__APP_VERSION__}</p>
        </div>
      </div>

      {tutorial && (
        <Suspense fallback={null}>
          <Tutorial onDone={() => setTutorial(false)} />
        </Suspense>
      )}

      <Sheet open={editing} onClose={() => setEditing(false)} title="Edit profile">
        <div className="space-y-4 pb-4">
          <Field label="Name"><TextInput value={name} onChange={(e) => setName(e.target.value)} maxLength={LIMITS.displayName} /></Field>
          <Field label="City" hint="Optional"><TextInput value={city} onChange={(e) => setCity(e.target.value)} maxLength={LIMITS.city} /></Field>
          <Field label="Short bio" hint={`${bio.length}/${LIMITS.bio}`}><TextArea value={bio} onChange={(e) => setBio(e.target.value.slice(0, LIMITS.bio))} rows={3} /></Field>
          <Button className="w-full" loading={busy} onClick={async () => {
            const err = displayNameError(name);
            if (err) return toast(err, 'error');
            setBusy(true);
            await save({ displayName: cleanText(name, LIMITS.displayName), city: cleanText(city, LIMITS.city), bio: cleanText(bio, LIMITS.bio, { multiline: true }) });
            setBusy(false);
            setEditing(false);
          }}>Save</Button>
        </div>
      </Sheet>

      <Sheet open={deleting} onClose={() => setDeleting(false)} title="Delete your account?">
        <div className="space-y-4 pb-4">
          <p className="text-ink-soft">This permanently deletes your profile, every photo you’ve added (including in developed albums), your comments, reactions and favorites, and removes you from all groups. This can’t be undone.</p>
          <Field label="Type DELETE to confirm"><TextInput value={confirm} onChange={(e) => setConfirm(e.target.value)} autoCapitalize="characters" /></Field>
          <Button variant="danger" className="w-full" disabled={confirm !== 'DELETE'} loading={busy} onClick={async () => {
            setBusy(true);
            try {
              await api.deleteAccount({ confirm: 'DELETE' });
              await signOut();
            } catch (e) {
              toast(errorMessage(e), 'error');
              setBusy(false);
            }
          }}>Delete everything</Button>
        </div>
      </Sheet>
    </div>
  );
}
