import { useCallback, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Bookmark, Clapperboard, Play } from 'lucide-react';
import { useComments, useFavorites, useGroup, useMembers, useMyMembership, usePhotos, useReactions, useRoll } from '@/hooks/useData';
import { Button, buttonClass, cx, EmptyState, FullScreenLoader, PageHeader, Segmented, Sheet, useToast } from '@/components/ui';
import { canMakeRevealClip, makeRevealClip, shareOrDownload } from '@/lib/revealClip';
import { errorMessage } from '@/lib/api';
import { AlbumCover, ContactSheet, DisposableCamera } from '@/components/film';
import DevelopReveal from '@/components/DevelopReveal';
import PhotoViewer from '@/components/PhotoViewer';
import SaveRoll from '@/components/SaveRoll';
import { dateRange, markSeen, seen } from '@/lib/format';
import { developLine } from '@/lib/develop';
import { PRESETS } from '@shared/presets';

/**
 * On a short upright phone the cover is held to about 46svh so Save all stays above the tab bar: the collage
 * (the cover's first child, 20rem × 18rem) scales down at its own 10:9 shape, never below 10rem wide.
 */
const COVER_CAP = 'portrait:[@media(max-height:700px)]:[&>div:first-child]:aspect-[10/9] portrait:[@media(max-height:700px)]:[&>div:first-child]:h-auto portrait:[@media(max-height:700px)]:[&>div:first-child]:w-[min(100%,20rem,max(10rem,calc((46svh-9.5rem)*10/9)))]';

export default function AlbumPage() {
  const { gid, rid } = useParams();
  const [params, setParams] = useSearchParams();
  const { data: group, loading: gLoading } = useGroup(gid);
  const { data: roll, loading: rLoading } = useRoll(gid, rid);
  const { data: me } = useMyMembership(gid);
  const { data: members } = useMembers(gid);
  const developed = roll?.status === 'developed';
  const { data: photos, loading: pLoading, error: pError } = usePhotos(gid, rid, developed);
  const { data: comments } = useComments(gid, rid, developed && !pError);
  const { data: reactions } = useReactions(gid, rid, developed && !pError);
  const { data: favs } = useFavorites();
  const [revealing, setRevealing] = useState(() => !!rid && !seen(`opened:${rid}`));
  const [filter, setFilter] = useState<'all' | 'favorites'>('all');
  // Frames fade up like a print in the tray the first time the sheet is shown.
  const [sheetReveal] = useState(() => !!rid && !seen(`sheet:${rid}`));

  const people = useMemo(() => Object.fromEntries(members.map((m) => [m.uid, { name: m.displayName, photoURL: m.photoURL }])), [members]);
  const names = useMemo(() => Object.fromEntries(members.map((m) => [m.uid, m.displayName])), [members]);
  const favorites = useMemo(() => new Set(favs.filter((f) => f.rollId === rid).map((f) => f.photoId)), [favs, rid]);
  const shown = filter === 'favorites' ? photos.filter((p) => favorites.has(p.id)) : photos;
  const openId = params.get('photo');
  const index = openId ? shown.findIndex((p) => p.id === openId) : -1;

  const open = useCallback((i: number) => {
    const p = shown[i];
    if (p) setParams((s) => { s.set('photo', p.id); return s; }, { replace: index >= 0 });
  }, [shown, setParams, index]);
  const close = useCallback(() => setParams((s) => { s.delete('photo'); return s; }, { replace: true }), [setParams]);
  const finishReveal = useCallback(() => {
    if (rid) {
      markSeen(`opened:${rid}`);
      markSeen(`sheet:${rid}`);
    }
    setRevealing(false);
  }, [rid]);

  const photographers = roll ? Object.values(roll.contributors).filter((n) => n > 0).length : 0;
  if (gLoading || rLoading) return <FullScreenLoader />;
  if (!group || !roll) return <EmptyState title="Album not found" action={<Link to="/groups?view=rolls" className={buttonClass('secondary')}>All albums</Link>}>You may not be in this group anymore.</EmptyState>;

  if (!developed) {
    return (
      <div className="mx-auto min-h-full max-w-lg">
        <PageHeader back={`/g/${group.id}`} title={roll.name} sub={group.name} />
        <EmptyState art={<DisposableCamera preset={roll.preset} width={160} counter={false} />} title={roll.status === 'cancelled' ? 'This roll was cancelled' : roll.status === 'developing' ? 'Developing now…' : 'Still in the camera'} action={<Link to={`/g/${group.id}`} className={cx(buttonClass('secondary'), 'h-auto min-h-11 max-w-[300px] py-2.5 text-center')}>Back to {group.name}</Link>}>
          {roll.status === 'cancelled' ? 'No photos were taken on it.' : `${roll.exposuresUsed} of ${roll.capacity} memories captured. ${roll.status === 'active' ? developLine(roll, Date.now()) + '. ' : ''}The photos stay hidden until then.`}
        </EmptyState>
      </div>
    );
  }

  if (pError) {
    return (
      <div className="mx-auto min-h-full max-w-lg">
        <PageHeader back={`/g/${group.id}`} title={roll.name} sub={group.name} />
        <EmptyState title="This album is private to earlier members">{group.name} only shares rolls with people who were in the group when the roll started.</EmptyState>
      </div>
    );
  }

  if (revealing && !pLoading) return <DevelopReveal roll={roll} groupName={group.name} photos={photos} onDone={finishReveal} />;

  return (
    <div className="mx-auto min-h-full max-w-lg pb-safe [@media(orientation:landscape)_and_(max-height:500px)]:max-w-3xl [@media(orientation:landscape)_and_(max-height:500px)]:px-[env(safe-area-inset-left)]">
      <PageHeader back={`/g/${group.id}`} title={roll.name} sub={group.name} right={<Button size="sm" variant="ghost" icon={<Play className="size-4" strokeWidth={1.75} />} onClick={() => setRevealing(true)} aria-label="Replay the reveal">Replay</Button>} />
      <div className="space-y-8 px-5 pb-8 pt-2">
        <div className="grid gap-4 [@media(orientation:landscape)_and_(max-height:500px)]:grid-cols-2 [@media(orientation:landscape)_and_(max-height:500px)]:items-start">
          <AlbumCover roll={roll} groupName={group.name} photos={photos} className={COVER_CAP} />
          {/* right under the hero, so Save all is in reach without scrolling on a small phone */}
          <div className="space-y-2">
            {photos.length > 0 && !pLoading && <SaveRoll gid={group.id} rid={roll.id} groupName={group.name} rollName={roll.name} photos={photos} />}
            {photos.length > 0 && canMakeRevealClip() && <ShareReveal roll={roll} groupName={group.name} photos={photos} />}
            <p className="pt-1 text-center text-small text-ink-soft">
              {[roll.firstShotAt && `Shot ${dateRange(roll.firstShotAt, roll.lastShotAt)}`, `${photographers} ${photographers === 1 ? 'photographer' : 'photographers'}`, PRESETS[roll.preset].name].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>

        {photos.length === 0 && !pLoading ? (
          <EmptyState title="An empty roll" action={<Link to={`/g/${group.id}/new-roll`} className={buttonClass('primary')}>Start a new roll</Link>}>Nobody took a shot this time. That’s okay — load another roll and try again.</EmptyState>
        ) : (
          <section className="space-y-3">
            <div className="flex min-h-11 items-center justify-between gap-3">
              <h2 className="font-display text-section">Contact sheet</h2>
              <div className="w-44 shrink-0">
                <Segmented label="Show" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'favorites', label: <span className="inline-flex items-center gap-1"><Bookmark className="size-3.5" /> Mine</span> }]} />
              </div>
            </div>
            {filter === 'favorites' && shown.length === 0 ? (
              <p className="rounded-[18px] border-[1.5px] border-dashed border-line-strong p-5 text-center text-small text-ink-soft">Tap the bookmark on a photo to keep it in your private favorites.</p>
            ) : (
              <ContactSheet photos={shown} roll={roll} names={names} onOpen={open} reveal={sheetReveal} />
            )}
          </section>
        )}
      </div>
      {index >= 0 && (
        <PhotoViewer photos={shown} index={index} onIndex={open} onClose={close} people={people} comments={comments} reactions={reactions} favorites={favorites} me={me} />
      )}
    </div>
  );
}

/** Explicit, user-initiated export of the reveal as a short Stories video. */
function ShareReveal({ roll, groupName, photos }: { roll: Parameters<typeof makeRevealClip>[0]; groupName: string; photos: Parameters<typeof makeRevealClip>[2] }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  async function make() {
    setProgress(0);
    try {
      const file = await makeRevealClip(roll, groupName, photos, setProgress);
      const how = await shareOrDownload(file);
      if (how === 'downloaded') toast('Reveal video saved.');
      setOpen(false);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setProgress(null);
    }
  }
  return (
    <>
      <Button variant="secondary" className="h-12 w-full" icon={<Clapperboard className="size-5" strokeWidth={1.75} />} onClick={() => setOpen(true)}>Share the reveal</Button>
      <Sheet open={open} onClose={() => progress == null && setOpen(false)} title="Share the reveal">
        <div className="space-y-4 pb-4">
          <p className="text-small text-ink-soft">This makes an 8-second video of the developing animation and this roll’s contact sheet ({Math.min(12, photos.length)} frames) — sized for Stories. It’s a copy to share outside {groupName}; the album itself stays private.</p>
          {progress != null && (
            <div className="space-y-1" role="status">
              <div className="h-1.5 overflow-hidden rounded-full bg-paper-2"><div className="h-full bg-coral transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
              <p className="text-center text-small text-ink-soft">Developing your video… {Math.round(progress * 100)}%</p>
            </div>
          )}
          <Button className="w-full" loading={progress != null} onClick={make}>Make video</Button>
        </div>
      </Sheet>
    </>
  );
}
