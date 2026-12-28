import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useDevelopedRolls, useMyGroups } from '@/hooks/useData';
import { EmptyState, Segmented, Spinner } from '@/components/ui';
import { FilmCanister } from '@/components/film';
import { dateRange, formatDate } from '@/lib/format';
import { resurface } from '@shared/memories';
import type { RollDoc } from '@shared/types';

type Sort = 'newest' | 'oldest' | 'group';

/** A date (or range) that breaks only at its dash, never inside "Dec 28, 2026". */
const unbroken = (when: string) => when.split(' – ').map((d) => d.replace(/ /g, '\u00a0')).join(' – ');

function RollTile({ roll, groupName }: { roll: RollDoc; groupName: string }) {
  const when = dateRange(roll.firstShotAt, roll.lastShotAt) || (roll.developedAt ? formatDate(roll.developedAt) : '');
  return (
    <Link to={`/g/${roll.groupId}/r/${roll.id}`} className="group block rounded-[18px] bg-cream p-3 text-center ring-1 ring-line transition active:scale-[0.98] active:bg-paper-2">
      <span aria-hidden className="block"><FilmCanister preset={roll.preset} title="" sub={`${roll.exposuresUsed} EXP`} className="mx-auto h-24 transition group-hover:-rotate-3 motion-reduce:transition-none" /></span>
      <p className="mt-2 break-words text-label [overflow-wrap:anywhere]">{roll.name}</p>
      <p className="mt-0.5 truncate text-caption text-ink-soft">{groupName}</p>
      {when && <p className="text-caption text-ink-soft">{unbroken(when)}</p>}
      <p className="text-caption text-ink-soft">{roll.exposuresUsed} {roll.exposuresUsed === 1 ? 'photo' : 'photos'}</p>
    </Link>
  );
}

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3';

/** Every developed roll across your groups (Groups → Past rolls). */
export default function AlbumsContent() {
  const { profile } = useAuth();
  const { groups } = useMyGroups();
  const { rolls, loading } = useDevelopedRolls(groups.map((g) => g.id));
  const [sort, setSort] = useState<Sort>('newest');
  const names = Object.fromEntries(groups.map((g) => [g.id, g.name]));
  const memories = useMemo(() => (profile?.showMemories === false ? [] : resurface(rolls, Date.now())), [rolls, profile?.showMemories]);

  const sorted = useMemo(() => {
    const r = [...rolls];
    if (sort === 'oldest') r.sort((a, b) => (a.developedAt ?? 0) - (b.developedAt ?? 0));
    else r.sort((a, b) => (b.developedAt ?? 0) - (a.developedAt ?? 0));
    return r;
  }, [rolls, sort]);

  return (
    <div>
      <div className="space-y-5">
        {memories.map((m) => {
          const r = rolls.find((x) => x.id === m.rollId)!;
          return (
            <Link key={m.rollId + m.kind} to={`/g/${m.groupId}/r/${m.rollId}`} className="flex items-center gap-4 rounded-[22px] bg-cream p-4 ring-1 ring-line active:bg-paper-2">
              <span aria-hidden className="shrink-0"><FilmCanister preset={r.preset} title="" className="h-[52px] w-10" /></span>
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-eyebrow uppercase text-terra"><Sparkles className="size-3.5" aria-hidden /> Memory</p>
                <p className="mt-0.5 text-card">{m.title}</p>
                <p className="break-words text-small text-ink-soft">{r.name} · {names[r.groupId]}</p>
              </div>
            </Link>
          );
        })}

        {loading ? (
          <div className="grid place-items-center py-16"><Spinner /></div>
        ) : rolls.length === 0 ? (
          <EmptyState art={<FilmCanister preset="softPastel" title="Your first roll" className="h-32" />} title="No developed rolls yet">
            When a roll develops, it lands here as a keepsake you can revisit anytime.
          </EmptyState>
        ) : (
          <>
            <Segmented label="Sort albums" value={sort} onChange={setSort} options={[{ value: 'newest', label: 'Newest' }, { value: 'oldest', label: 'Oldest' }, { value: 'group', label: 'By group' }]} />
            {sort === 'group' ? (
              groups.map((g) => {
                const list = sorted.filter((r) => r.groupId === g.id);
                if (!list.length) return null;
                return (
                  <section key={g.id} className="space-y-3">
                    <h2 className="break-words font-display text-section">{g.name}</h2>
                    <div className={GRID}>{list.map((r) => <RollTile key={r.id} roll={r} groupName={g.name} />)}</div>
                  </section>
                );
              })
            ) : (
              <div className={GRID}>{sorted.map((r) => <RollTile key={r.id} roll={r} groupName={names[r.groupId] ?? ''} />)}</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
