import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Button, FullScreenLoader, ListGroup, buttonClass, cx } from '@/components/ui';
import { DisposableCamera } from '@/components/film';
import { ProfileButton } from '@/components/AppShell';
import { PENDING_INVITE_KEY } from '@/components/InstallGate';
import { Camera, useCameraSelection } from './CameraPage';
import { JoinSheet, NoGroups, cardTheme, greeting } from './GroupsPage';
import { developLine } from '@/lib/develop';
import type { PresetId } from '@shared/types';

/** The light Home's one centred block: a blank camera drawing, a heading, a line and one action. */
function HomeBlock({ preset = 'classic35', title, children, action }: { preset?: PresetId; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <section className="flex flex-col items-center pt-6 text-center">
      <DisposableCamera preset={preset} width={180} counter={false} />
      <h2 className="mt-5 line-clamp-2 max-w-full break-words font-display text-section">{title}</h2>
      {children && <p className="mt-2 max-w-[300px] text-copy text-ink-soft">{children}</p>}
      {action && <div className="mt-6 flex w-full max-w-[320px] flex-col gap-2">{action}</div>}
    </section>
  );
}

/**
 * Home is the camera: open the app and you're looking through the viewfinder, with the camera's
 * own shutter under it (the tab bar's Camera tab is just a link). With no roll loaded it's a light
 * page that says what to do next: start a group, start a roll, or wait for the one developing.
 */
export default function HomePage() {
  const { profile } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const sel = useCameraSelection(params.get('g'));
  const [joining, setJoining] = useState(false);

  // An invite opened before installing (Android shares storage with the installed app).
  useEffect(() => {
    try {
      const code = localStorage.getItem(PENDING_INVITE_KEY);
      if (code) {
        localStorage.removeItem(PENDING_INVITE_KEY);
        nav(`/join/${code}`);
      }
    } catch {
      /* ignore */
    }
  }, [nav]);

  if (sel.loading) return <FullScreenLoader />;
  if (sel.current) {
    return <Camera key={sel.current.roll.id} embedded roll={sel.current.roll} group={sel.current.group} choices={sel.choices} onPick={sel.pick} />;
  }

  const firstName = profile?.displayName.split(' ')[0] ?? '';
  const developing = sel.rolls.find((r) => r.status === 'developing');
  const only = sel.groups.length === 1 ? sel.groups[0] : null;
  return (
    <div className="px-5">
      <header className="pt-safe">
        <div className="flex min-h-[52px] items-center gap-3">
          <h1 className="min-w-0 flex-1 font-display text-title">{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
          <ProfileButton />
        </div>
      </header>
      <div>
        {sel.groups.length === 0 ? (
          <NoGroups onJoin={() => setJoining(true)} />
        ) : developing && only ? (
          // the only roll is developing: say so, with when
          <HomeBlock preset={developing.preset} title={`${developing.name} is developing`} action={<Link to={`/g/${developing.groupId}`} className={cx(buttonClass('secondary', 'lg'), 'w-full')}>Go to {only.name}</Link>}>
            {developLine(developing, Date.now())}
          </HomeBlock>
        ) : only && !only.activeRollId ? (
          // the group's name goes in the heading (it wraps), so the button never cuts off
          <HomeBlock title={`No roll in ${only.name}`} action={<Button size="lg" className="w-full" icon={<Plus className="size-5" strokeWidth={2} />} onClick={() => nav(`/g/${only.id}/new-roll`)}>Start a roll</Button>} />
        ) : (
          <>
            <HomeBlock title="No roll in the camera">Load a new roll in one of your groups and the camera’s ready to shoot.</HomeBlock>
            {sel.groups.length > 1 && (
              <ListGroup className="mb-6 mt-8">
                {sel.groups.map((g) => {
                  const t = cardTheme(g);
                  const roll = sel.rolls.find((r) => r.groupId === g.id && r.id === g.activeRollId);
                  return (
                    <div key={g.id} className="flex min-h-14 items-center gap-3 pr-4">
                      {/* the row is the way into the group; Start a roll sits beside it, not inside the link */}
                      <Link to={`/g/${g.id}`} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 transition-colors active:bg-paper-2">
                        <span aria-hidden className="size-11 shrink-0 rounded-[10px] ring-1 ring-inset ring-black/6" style={{ background: t.bg }} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-card">{g.name}</span>
                          <span className="mt-0.5 block truncate text-small text-ink-soft">{roll ? `${roll.name} · ${developLine(roll, Date.now())}` : 'No roll loaded'}</span>
                        </span>
                      </Link>
                      {!g.activeRollId && <Button size="sm" variant="secondary" className="shrink-0" onClick={() => nav(`/g/${g.id}/new-roll`)}>Start a roll</Button>}
                    </div>
                  );
                })}
              </ListGroup>
            )}
          </>
        )}
      </div>
      <JoinSheet open={joining} onClose={() => setJoining(false)} />
    </div>
  );
}
