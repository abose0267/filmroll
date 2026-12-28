import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronRight, Copy, RefreshCw, Settings, Share2, UserPlus } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useGroup, useMembers, useMyMembership, useRoll, useRolls } from '@/hooks/useData';
import { Avatar, AvatarStack, Button, buttonClass, cx, EmptyState, FullScreenLoader, IconButton, PageHeader, SectionTitle, Sheet, Spinner, useToast } from '@/components/ui';
import { DisposableCamera, FilmCanister, RollProgress } from '@/components/film';
import { api, errorMessage } from '@/lib/api';
import { dateRange } from '@/lib/format';
import { shareInvite } from '@/lib/share';
import { shotsRemaining } from '@shared/rolls';
import { developLine } from '@/lib/develop';
import { PRESETS } from '@shared/presets';
import { formatInviteCode } from '@shared/validation';
import type { GroupDoc, MemberDoc, RollDoc } from '@shared/types';
import { cardTheme, tint } from './GroupsPage';
import { buttonOnTheme } from '@/lib/theme';
import PushPrompt from '@/components/PushPrompt';

const InviteQr = lazy(() => import('@/components/InviteQr'));
const QR_LOADING = <div className="mx-auto size-[232px] animate-pulse rounded-[18px] bg-paper-2 motion-reduce:animate-none" />;

export function InviteSheet({ group, isAdmin, open, onClose }: { group: GroupDoc; isAdmin: boolean; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || code) return;
    api.getInvite({ groupId: group.id }).then((r) => setCode(r.code), (e) => toast(errorMessage(e), 'error'));
  }, [open, code, group.id, toast]);
  const link = code ? `${location.origin}${import.meta.env.BASE_URL}join/${code}` : '';
  return (
    <Sheet open={open} onClose={onClose} title={`Invite to ${group.name}`}>
      <div className="space-y-5 pb-4">
        <p className="text-small text-ink-soft">Anyone with this link can join. Share it only with friends you want in the group.</p>
        <div className="text-center">
          {code ? (
            <>
              <Suspense fallback={QR_LOADING}>
                <InviteQr link={link} />
              </Suspense>
              <p className="mt-2 text-caption text-ink-soft">Friends scan this with their phone camera.</p>
              <p className="mt-4 font-mono text-3xl font-medium tracking-[0.15em]">{formatInviteCode(code)}</p>
              <p className="mt-1 truncate text-xs text-ink-soft">{link}</p>
            </>
          ) : (
            <div className="grid h-[300px] place-items-center"><Spinner /></div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button disabled={!code} className="whitespace-nowrap !px-3" icon={<Share2 className="size-5" />} onClick={async () => (await shareInvite(link, group.name)) === 'copied' && toast('Invite link copied')}>Share link</Button>
          <Button
            variant="secondary"
            disabled={!code}
            icon={<Copy className="size-5" />}
            onClick={async () => {
              // some browsers and in-app webviews refuse the clipboard: say so, with the way that always works
              const ok = await navigator.clipboard?.writeText(link).then(() => true, () => false);
              if (ok) toast('Copied!');
              else toast('Couldn’t copy. Long-press the link to copy it, or use Share link.', 'error');
            }}
          >
            Copy
          </Button>
        </div>
        {isAdmin && (
          <button
            className="mx-auto flex h-11 items-center gap-2 rounded-full px-3 text-label text-ink-soft active:bg-ink/6 disabled:opacity-50"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                setCode((await api.rotateInvite({ groupId: group.id })).code);
                toast('New link created. The old one no longer works.');
              } catch (e) {
                toast(errorMessage(e), 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw className="size-4" /> Reset link (old link stops working)
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** The roll in the camera, on the group's own colour: the group's "film box". */
function ActiveRoll({ group, roll, members, myUid }: { group: GroupDoc; roll: RollDoc; members: MemberDoc[]; myUid: string }) {
  const nav = useNavigate();
  const t = cardTheme(group);
  const remaining = shotsRemaining(roll);
  const mine = roll.contributors[myUid] ?? 0;
  // long names step down a size so they wrap to two lines, never cut
  const long = roll.name.length > 22;
  return (
    <section className={cx('rounded-[24px] p-5', group.theme === 'cream' && 'ring-1 ring-black/6')} style={{ background: t.bg, color: t.fg }} aria-labelledby="active-roll">
      <div className="flex min-h-[26px] items-center justify-between gap-3">
        <p className={cx('text-eyebrow uppercase', t.soft)}>In the camera</p>
        <span className="inline-flex h-[26px] shrink-0 items-center rounded-full px-2.5 text-caption" style={{ background: tint(t.fg, 0.12) }}>{PRESETS[roll.preset].name}</span>
      </div>
      <h2 id="active-roll" className={cx('mt-1.5 line-clamp-2 break-words font-display', long ? 'text-[1.375rem] leading-[1.2]' : 'text-title')}>{roll.name}</h2>
      <p className={cx('mt-1 text-small', t.soft)}>{developLine(roll, Date.now(), undefined, undefined, { count: false })}</p>
      <div className="mt-5 flex justify-center">
        <DisposableCamera preset={roll.preset} width={200} counter={false} />
      </div>
      <RollProgress className="mt-5" used={roll.exposuresUsed} capacity={roll.capacity} fg={t.fg} track={tint(t.fg, 0.18)} />
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="min-w-0 text-label">{roll.exposuresUsed} / {roll.capacity} memories captured</p>
        <div role="group" aria-label="Who has shot" className="flex shrink-0 items-center">
          {members.slice(0, 5).map((m, i) => (
            <span key={m.uid} title={m.displayName} style={{ marginLeft: i ? -8 : 0, zIndex: 10 - i }} className="relative">
              <Avatar name={m.displayName} url={m.photoURL} size={26} ring={t.bg} className={(roll.contributors[m.uid] ?? 0) > 0 ? '' : 'opacity-40 grayscale'} />
            </span>
          ))}
          {members.length > 5 && <span className={cx('ml-1 text-caption', t.soft)}>+{members.length - 5}</span>}
        </div>
      </div>
      <p className={cx('mt-1 text-small', t.soft)}>
        {mine ? `You’ve tucked away ${mine} ${mine === 1 ? 'memory' : 'memories'}.` : 'You haven’t added a shot yet.'}
      </p>
      {roll.status === 'active' && remaining > 0 && (
        <Button size="lg" variant="onTheme" theme={buttonOnTheme(t)} className="mt-5 w-full" onClick={() => nav(`/?g=${roll.groupId}`)}>
          Capture a memory
        </Button>
      )}
    </section>
  );
}

export default function GroupPage() {
  const { gid } = useParams();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { data: group, loading, error } = useGroup(gid);
  const { data: me } = useMyMembership(gid);
  const { data: members } = useMembers(gid);
  const { data: active } = useRoll(gid, group?.activeRollId);
  const { data: rolls, loading: rollsLoading } = useRolls(gid);
  const [inviting, setInviting] = useState(params.get('invite') === '1');
  const nav = useNavigate();

  if (loading) return <FullScreenLoader />;
  if (!group || error) {
    return <EmptyState title="Group not found" action={<Link to="/groups" className={buttonClass('secondary')}>Go to Groups</Link>}>You may have left this group, or the link is wrong.</EmptyState>;
  }
  const isAdmin = me?.role === 'owner' || me?.role === 'admin';
  const canStart = group.settings.rollCreators === 'everyone' || isAdmin;
  const developed = rolls.filter((r) => r.status === 'developed').sort((a, b) => (b.developedAt ?? 0) - (a.developedAt ?? 0));
  const live = active && (active.status === 'active' || active.status === 'developing') ? active : null;

  return (
    <div>
      <PageHeader
        back="/groups"
        title={group.name}
        right={
          <>
            <IconButton label="Invite friends" onClick={() => setInviting(true)}><UserPlus className="size-[22px]" strokeWidth={1.75} /></IconButton>
            <IconButton label="Group settings" onClick={() => nav(`/g/${group.id}/settings`)}><Settings className="size-[22px]" strokeWidth={1.75} /></IconButton>
          </>
        }
      />
      <div className="flex min-h-11 items-center justify-between gap-3 px-5">
        <button onClick={() => nav(`/g/${group.id}/settings`)} className="-ml-1 flex min-h-11 items-center gap-2 rounded-full pl-1 pr-2 text-left active:bg-ink/5" aria-label="See members">
          <AvatarStack people={members.map((m) => ({ uid: m.uid, name: m.displayName, photoURL: m.photoURL }))} size={28} max={5} ring="#F4EBDD" />
          <span className="text-small text-ink-soft">{group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}</span>
          <ChevronRight className="size-4 text-ink-faint" aria-hidden />
        </button>
        {group.memberCount === 1 && (
          <Button size="sm" variant="secondary" icon={<UserPlus className="size-4" />} onClick={() => setInviting(true)}>Invite</Button>
        )}
      </div>

      {/* pb-4: room beyond the shell's 24 px, which a taller tab bar at large text sizes eats into */}
      <div className="px-5 pb-4 pt-4">
        {live ? (
          <ActiveRoll group={group} roll={live} members={members} myUid={user!.uid} />
        ) : (
          <section className="rounded-[24px] bg-cream p-6 text-center ring-1 ring-line">
            <div className="flex justify-center"><DisposableCamera preset="classic35" width={168} counter={false} /></div>
            <h2 className="mt-4 font-display text-section">No roll in the camera</h2>
            <p className="mx-auto mt-1 max-w-[300px] text-small text-ink-soft">{canStart ? 'Load a fresh roll and start collecting memories together.' : 'An admin can start the next roll.'}</p>
            {canStart && <Button size="lg" className="mt-5 w-full" onClick={() => nav(`/g/${group.id}/new-roll`)}>Start a new roll</Button>}
            {group.memberCount === 1 && <Button variant="secondary" size="lg" className="mt-2 w-full" icon={<UserPlus className="size-5" />} onClick={() => setInviting(true)}>Invite friends first</Button>}
          </section>
        )}
        {live && (live.contributors[user!.uid] ?? 0) > 0 && <div className="mt-4"><PushPrompt /></div>}

        <section aria-labelledby="archive" className="mt-8">
          <SectionTitle id="archive" action={developed.length > 0 && <Link to="/groups?view=rolls" className="inline-flex min-h-11 items-center text-label text-terra">All albums</Link>}>Developed rolls</SectionTitle>
          {rollsLoading ? (
            <Spinner />
          ) : developed.length === 0 ? (
            <p className="rounded-[18px] border-[1.5px] border-dashed border-line-strong p-5 text-center text-small text-ink-soft">Developed rolls land here once this roll develops.</p>
          ) : (
            <>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-x-3 gap-y-5">
                {developed.slice(0, 6).map((r) => (
                  <Link key={r.id} to={`/g/${group.id}/r/${r.id}`} className="block rounded-[14px] text-center active:bg-ink/5">
                    <span aria-hidden className="block"><FilmCanister preset={r.preset} title="" sub={`${r.exposuresUsed} EXP`} className="mx-auto h-[120px]" /></span>
                    <p className="mt-1.5 break-words text-label [overflow-wrap:anywhere]">{r.name}</p>
                    <p className="text-caption text-ink-soft">{dateRange(r.firstShotAt, r.lastShotAt) || (r.developedAt ? new Date(r.developedAt).toLocaleDateString() : '')}</p>
                  </Link>
                ))}
              </div>
              {developed.length > 6 && (
                <Link to="/groups?view=rolls" className={cx(buttonClass('secondary'), 'mt-5 h-12 w-full')}>See all {developed.length} albums</Link>
              )}
            </>
          )}
        </section>
      </div>
      <InviteSheet
        group={group}
        isAdmin={isAdmin}
        open={inviting}
        onClose={() => {
          setInviting(false);
          if (params.has('invite')) setParams({}, { replace: true });
        }}
      />
    </div>
  );
}
