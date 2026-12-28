import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, FullScreenLoader, useToast } from '@/components/ui';
import { DisposableCamera } from '@/components/film';
import { api, errorMessage } from '@/lib/api';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { shotsRemaining } from '@shared/rolls';
import type { GroupDoc, RollDoc } from '@shared/types';
import { textOnTheme } from '@/lib/theme';
import { useAuth } from '@/hooks/useAuth';
import { formatInviteCode, normalizeInviteCode } from '@shared/validation';

type Preview = Awaited<ReturnType<typeof api.previewInvite>>;

/**
 * After joining: straight to the camera with the group's roll loaded when there's one to shoot on
 * (the first shot is when a friend becomes part of the roll), else to the group page.
 */
async function landing(groupId: string): Promise<{ to: string; left?: number }> {
  try {
    const g = (await getDoc(doc(db, 'groups', groupId))).data() as GroupDoc | undefined;
    if (g?.activeRollId) {
      const r = (await getDoc(doc(db, 'groups', groupId, 'rolls', g.activeRollId))).data() as RollDoc | undefined;
      if (r?.status === 'active') return { to: `/?g=${groupId}`, left: shotsRemaining(r) };
    }
  } catch {
    /* fall back to the group page */
  }
  return { to: `/g/${groupId}` };
}

/** The people to name on the card: a member viewing their own group's invite isn't listed to themselves. */
function othersOf(p: { memberNames: string[]; memberCount: number; alreadyMember?: boolean }, me: string | undefined): [string[], number] {
  if (!p.alreadyMember || !me) return [p.memberNames, p.memberCount];
  const i = p.memberNames.indexOf(me);
  return [i < 0 ? p.memberNames : p.memberNames.filter((_, j) => j !== i), Math.max(0, p.memberCount - 1)];
}

/** "from Alma" for a group of one, "with Alma, Ben and 3 more" otherwise. */
function peopleLine(names: string[], count: number): string {
  if (!names.length) return '';
  if (count <= 1) return `from ${names[0]}`;
  const more = count - names.length;
  return more > 0 ? `with ${names.join(', ')} and ${more} more` : `with ${names.slice(0, -1).join(', ')}${names.length > 1 ? ' and ' : ''}${names[names.length - 1]}`;
}

export default function JoinPage() {
  const { code: raw = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const code = normalizeInviteCode(raw);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(code ? null : 'That invite code doesn’t look right.');
  const [busy, setBusy] = useState(false);
  const { profile } = useAuth();

  useEffect(() => {
    if (!code) return;
    api.previewInvite({ code }).then(setPreview, (e) => setError(errorMessage(e)));
  }, [code]);

  if (!preview && !error) return <FullScreenLoader label="Checking your invite…" />;
  // ink on the coral theme, like every other surface with a theme colour behind its text
  const t = textOnTheme(preview?.theme);

  return (
    <main className="mx-auto flex min-h-full max-w-lg flex-col px-6 pb-safe pt-safe">
      <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
        <DisposableCamera preset="classic35" width={220} />
        {error ? (
          <>
            <h1 className="font-display text-3xl font-semibold">Hmm, that invite didn’t work</h1>
            <p className="text-ink-soft">{error}</p>
            <Link to="/"><Button variant="secondary">Go home</Button></Link>
          </>
        ) : preview && (
          <>
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-ink-faint">You’re invited to</p>
            <div className="w-full rounded-[26px] p-6 shadow-soft" style={{ background: t.bg, color: t.fg }}>
              <h1 className="font-display text-3xl font-semibold">{preview.name}</h1>
              <p className={t.soft}>{peopleLine(...othersOf(preview, profile?.displayName))}</p>
            </div>
            <p className="font-mono text-sm text-ink-soft">{formatInviteCode(code!)}</p>
          </>
        )}
      </div>
      {preview && (
        <div className="pb-4">
          {preview.alreadyMember ? (
            <Button
              size="lg"
              className="w-full"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                const l = await landing(preview.groupId);
                nav(l.to, { replace: true });
              }}
            >
              You’re already in — open group
            </Button>
          ) : (
            <Button
              size="lg"
              className="w-full"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await api.joinGroup({ code: code! });
                  const l = await landing(r.groupId);
                  // on the camera the readout says "You're in"; on the group page the toast welcomes
                  if (l.left == null) toast(`Welcome to ${r.name}!`);
                  nav(l.to, { replace: true, state: l.left != null ? { joined: { left: l.left } } : null });
                } catch (e) {
                  toast(errorMessage(e), 'error');
                } finally {
                  setBusy(false);
                }
              }}
            >
              Join {preview.name}
            </Button>
          )}
        </div>
      )}
    </main>
  );
}
