import { useEffect, useState, type ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { doc, writeBatch } from 'firebase/firestore';
import { Aperture, Bell, CircleDashed, Hourglass, Images, MessageCircle, UserPlus, type LucideProps } from 'lucide-react';
import { useNotifications } from '@/hooks/useData';
import { useAuth } from '@/hooks/useAuth';
import { EmptyState, PageHeader, Spinner, cx } from '@/components/ui';
import { ProfileButton } from '@/components/AppShell';
import { db } from '@/lib/firebase';
import { relativeTime } from '@/lib/format';

const ICON: Record<string, ComponentType<LucideProps>> = { joined: UserPlus, rollStarted: Images, halfway: CircleDashed, fewLeft: Hourglass, developed: Aperture, comment: MessageCircle };

type Item = ReturnType<typeof useNotifications>['data'][number];

/** The server words a developed roll as "Your Roll A roll is developed!"; say it once: "Roll A is developed!". */
function titleOf(n: Item) {
  const m = n.kind === 'developed' ? /^Your (.+) roll is developed!$/.exec(n.title) : null;
  return m ? `${m[1]} is developed!` : n.title;
}

function Row({ n }: { n: Item }) {
  const Icon = ICON[n.kind] ?? Images;
  return (
    <li>
      <Link to={n.link} className={cx('flex min-h-16 items-start gap-3 px-4 py-3 transition-colors active:bg-paper-2', !n.read && 'bg-cream')}>
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-paper-2 text-ink" aria-hidden>
          <Icon className="size-5" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-label text-ink">{titleOf(n)}</span>
          {n.body && <span className="mt-0.5 line-clamp-2 text-small text-ink-soft">{n.body}</span>}
          <span className="mt-1 block text-caption text-ink-faint">{relativeTime(n.createdAt)}</span>
        </span>
        {!n.read && (
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-coral">
            <span className="sr-only">Unread</span>
          </span>
        )}
      </Link>
    </li>
  );
}

function Group({ title, items }: { title: string; items: Item[] }) {
  if (!items.length) return null;
  return (
    <section aria-label={title}>
      <h2 className="eyebrow mb-2 px-1 text-ink-soft">{title}</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-[14px] ring-1 ring-line">
        {items.map((n) => <Row key={n.id} n={n} />)}
      </ul>
    </section>
  );
}

export default function NotificationsPage() {
  const { user } = useAuth();
  const { data, loading } = useNotifications();
  // What was unread when it arrived stays under "New" for this visit, even once it's marked read.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    const unread = data.filter((n) => !n.read && !fresh.has(n.id));
    if (unread.length) setFresh((s) => new Set([...s, ...unread.map((n) => n.id)]));
  }, [data, fresh]);

  // Mark everything read shortly after viewing.
  useEffect(() => {
    const unread = data.filter((n) => !n.read);
    if (!user || !unread.length) return;
    const t = setTimeout(() => {
      const b = writeBatch(db);
      unread.forEach((n) => b.update(doc(db, 'users', user.uid, 'notifications', n.id), { read: true }));
      b.commit().catch(() => undefined);
    }, 1500);
    return () => clearTimeout(t);
  }, [data, user]);

  const isNew = (n: Item) => !n.read || fresh.has(n.id);

  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title="Activity" right={<ProfileButton />} />
      <div className="px-5 pt-2">
        {loading ? (
          <div className="grid place-items-center py-16"><Spinner /></div>
        ) : data.length === 0 ? (
          <EmptyState art={<Bell className="size-10 text-ink-faint" strokeWidth={1.5} />} title="All quiet">We’ll let you know when a roll starts, fills up, or develops. No streaks, no nagging.</EmptyState>
        ) : (
          <div className="space-y-8">
            <Group title="New" items={data.filter(isNew)} />
            <Group title="Earlier" items={data.filter((n) => !isNew(n))} />
          </div>
        )}
      </div>
    </div>
  );
}
