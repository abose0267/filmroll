import { lazy, Suspense, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardPaste, Plus, Ticket } from 'lucide-react';
import { useActiveRolls, useDevelopedRolls, useMyGroups } from '@/hooks/useData';
import { ProfileButton } from '@/components/AppShell';
import { AvatarStack, Button, buttonClass, cx, EmptyState, Field, Segmented, Sheet, Spinner, TextInput } from '@/components/ui';
import { DisposableCamera, FilmCanister, RollProgress } from '@/components/film';
import { seen } from '@/lib/format';
import { buttonOnTheme, textOnTheme } from '@/lib/theme';
import { developLine } from '@/lib/develop';
import { normalizeInviteCode } from '@shared/validation';
import type { GroupDoc, RollDoc } from '@shared/types';

const AlbumsContent = lazy(() => import('./AlbumsPage'));

export function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export { themeOf } from '@/lib/theme';
/** `#rrggbb` at `a` opacity, for tracks and chips on a group-coloured card. */
export function tint(hex: string, a: number) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${a})`;
}
/** The theme for cards with text on them (textOnTheme: ink where the theme's own text is too faint). */
export const cardTheme = (g: Pick<GroupDoc, 'theme'>) => textOnTheme(g);

function GroupCard({ group, roll }: { group: GroupDoc; roll?: RollDoc }) {
  const t = cardTheme(group);
  const nav = useNavigate();
  const active = roll && (roll.status === 'active' || roll.status === 'developing') ? roll : null;
  return (
    <article className={cx('rounded-[22px] p-5', group.theme === 'cream' && 'ring-1 ring-black/6')} style={{ background: t.bg, color: t.fg }}>
      <Link to={`/g/${group.id}`} className="-m-2 block rounded-[16px] p-2 active:bg-black/5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate font-display text-section">{group.name}</h2>
          <AvatarStack people={group.memberPreview.map((m) => ({ uid: m.uid, name: m.name, photoURL: m.photoURL }))} size={28} max={4} ring={t.bg} />
        </div>
        <p className={cx('mt-0.5 text-small', t.soft)}>
          {group.memberCount === 1 ? 'Just you' : `${group.memberCount} friends`}
          {group.developedCount > 0 && ` · ${group.developedCount} developed`}
        </p>
        {active ? (
          <div className="mt-4 flex items-center gap-4">
            <DisposableCamera preset={active.preset} width={88} counter={false} className="shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="break-words text-card">{active.name}</p>
              <p className="mt-0.5 text-small">{active.exposuresUsed} / {active.capacity} memories captured</p>
              <RollProgress className="mt-2" height={4} used={active.exposuresUsed} capacity={active.capacity} fg={t.fg} track={tint(t.fg, 0.18)} />
              {active.status === 'developing' && <p className={cx('mt-1.5 text-small', t.soft)}>{developLine(active, Date.now(), undefined, undefined, { count: false })}</p>}
            </div>
          </div>
        ) : (
          <p className={cx('mt-3 text-small', t.soft)}>No roll in the camera.</p>
        )}
      </Link>
      {active?.status === 'active' ? (
        <Button size="sm" variant="onTheme" theme={buttonOnTheme(t)} className="mt-4" onClick={() => nav(`/?g=${group.id}`)}>Take a shot</Button>
      ) : !active ? (
        <Button size="sm" variant="onTheme" theme={buttonOnTheme(t)} className="mt-4" onClick={() => nav(`/g/${group.id}/new-roll`)}>Start a roll</Button>
      ) : null}
    </article>
  );
}

export function JoinSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [code, setCode] = useState('');
  const nav = useNavigate();
  const normalized = normalizeInviteCode(code);
  return (
    <Sheet open={open} onClose={onClose} title="Join a group">
      <form
        className="space-y-4 pb-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (normalized) {
            onClose();
            nav(`/join/${normalized}`);
          }
        }}
      >
        <Field label="Invite code or link" hint="Ask a friend in the group to share their invite.">
          <div className="flex gap-2">
            <TextInput value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-EFGH" autoCapitalize="characters" autoComplete="off" className="font-mono uppercase tracking-widest" />
            {'readText' in (navigator.clipboard ?? {}) && (
              <Button
                type="button"
                variant="secondary"
                aria-label="Paste"
                className="shrink-0"
                icon={<ClipboardPaste className="size-5" />}
                onClick={() => navigator.clipboard.readText().then((t) => setCode(t.trim()), () => undefined)}
              />
            )}
          </div>
        </Field>
        <Button type="submit" className="w-full" disabled={!normalized}>Continue</Button>
      </form>
    </Sheet>
  );
}

export default function GroupsPage() {
  const { groups, loading } = useMyGroups();
  const { rolls } = useActiveRolls(groups);
  const { rolls: developed } = useDevelopedRolls(groups.map((g) => g.id));
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'rolls' ? 'rolls' : 'groups';
  const [joining, setJoining] = useState(false);
  const fresh = developed.filter((r) => r.developedAt && Date.now() - r.developedAt < 21 * 864e5 && !seen(`opened:${r.id}`));

  return (
    <div className="px-5 pb-4">
      <header className="flex min-h-[52px] items-center justify-between gap-3 pb-2 pt-safe">
        <h1 className="font-display text-title">Groups</h1>
        <ProfileButton />
      </header>

      {fresh.slice(0, 1).map((r) => {
        const g = groups.find((x) => x.id === r.groupId);
        return (
          <Link key={r.id} to={`/g/${r.groupId}/r/${r.id}`} className="mb-4 flex items-center gap-4 rounded-[22px] bg-ink p-4 text-cream active:bg-black">
            <span aria-hidden className="shrink-0"><FilmCanister preset={r.preset} title="" className="h-[52px] w-10" /></span>
            <div className="min-w-0">
              <p className="text-eyebrow uppercase text-amber">Your film is developed!</p>
              <p className="mt-0.5 break-words text-card">{r.name}</p>
              <p className="text-small text-cream/68">{r.exposuresUsed} memories from {g?.name ?? 'your group'}</p>
              {fresh.length > 1 && <p className="mt-1 text-small text-cream/68">+{fresh.length - 1} more in Past rolls</p>}
            </div>
          </Link>
        );
      })}

      {groups.length > 0 && (
        <div className="mb-5">
          <Segmented
            label="View"
            value={view}
            onChange={(v) => setParams(v === 'rolls' ? { view: 'rolls' } : {}, { replace: true })}
            options={[{ value: 'groups', label: 'My groups' }, { value: 'rolls', label: 'Past rolls' }]}
          />
        </div>
      )}

      {loading ? (
        <div className="space-y-3" aria-hidden>
          {[0, 1].map((i) => <div key={i} className="h-[168px] animate-pulse rounded-[22px] bg-paper-2 motion-reduce:animate-none" />)}
        </div>
      ) : groups.length === 0 ? (
        <NoGroups onJoin={() => setJoining(true)} />
      ) : view === 'rolls' ? (
        <Suspense fallback={<div className="grid place-items-center py-16"><Spinner /></div>}>
          <AlbumsContent />
        </Suspense>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => <GroupCard key={g.id} group={g} roll={rolls.find((r) => r.groupId === g.id)} />)}
          <div className="grid grid-cols-2 gap-3 pt-3">
            <Link to="/g/new" className={cx(buttonClass('secondary'), 'h-12 whitespace-nowrap')}><Plus className="size-5" strokeWidth={1.75} />New group</Link>
            <Button variant="secondary" className="h-12 whitespace-nowrap" icon={<Ticket className="size-5" strokeWidth={1.75} />} onClick={() => setJoining(true)}>Join</Button>
          </div>
        </div>
      )}
      <JoinSheet open={joining} onClose={() => setJoining(false)} />
    </div>
  );
}

/** First thing a new account sees: start a group or join one. */
export function NoGroups({ onJoin }: { onJoin: () => void }) {
  // on a short phone a smaller camera keeps both buttons above the tab bar
  const short = typeof matchMedia !== 'undefined' && matchMedia('(max-height: 619px)').matches;
  const nav = useNavigate();
  return (
    <EmptyState
      art={<DisposableCamera preset="softPastel" width={short ? 140 : 160} counter={false} />}
      title="Your first roll is waiting"
      action={
        <div className="flex w-[min(300px,80vw)] flex-col gap-2">
          <Button size="lg" className="w-full" icon={<Plus className="size-5" strokeWidth={1.75} />} onClick={() => nav('/g/new')}>Start a group</Button>
          <Button size="lg" variant="secondary" className="w-full" icon={<Ticket className="size-5" strokeWidth={1.75} />} onClick={onJoin}>Join with a code</Button>
        </div>
      }
    >
      Make a private group for your friends, or join one with an invite. Then everyone shoots onto the same roll.
    </EmptyState>
  );
}
