import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';
import { Button, Field, PageHeader, TextInput, cx, useToast } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { GROUP_THEMES, LIMITS } from '@shared/constants';
import { textOnTheme } from '@/lib/theme';
import { groupNameError } from '@shared/validation';
import type { GroupTheme } from '@shared/types';

export function ThemePicker({ value, onChange }: { value: GroupTheme; onChange: (t: GroupTheme) => void }) {
  return (
    <div role="radiogroup" aria-label="Group color" className="flex flex-wrap gap-2">
      {GROUP_THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          role="radio"
          aria-checked={value === t.id}
          aria-label={t.label}
          onClick={() => onChange(t.id)}
          className="grid size-11 place-items-center rounded-full transition active:scale-95"
        >
          <span
            className={cx('grid size-9 place-items-center rounded-full ring-1 ring-inset ring-black/10', value === t.id && 'outline-2 outline-offset-2 outline-ink')}
            style={{ background: t.bg, color: textOnTheme(t.id).fg, outlineStyle: value === t.id ? 'solid' : undefined }}
          >
            {value === t.id && <Check className="size-4 stroke-[2.5]" />}
          </span>
        </button>
      ))}
    </div>
  );
}

export default function NewGroupPage() {
  const nav = useNavigate();
  const toast = useToast();
  const [name, setName] = useState('');
  const [theme, setTheme] = useState<GroupTheme>('coral');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = textOnTheme(theme);

  async function create() {
    const err = groupNameError(name);
    if (err) return setError(err);
    setBusy(true);
    try {
      const { groupId } = await api.createGroup({ name: name.trim(), theme });
      nav(`/g/${groupId}?invite=1`, { replace: true });
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader back title="New group" />
      <div className="px-5 pt-2">
        <Field label="Group name" error={error}>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="The Crew" maxLength={LIMITS.groupName} autoFocus />
        </Field>
        <div className="mt-6">
          <p className="mb-2 text-label">Color</p>
          <ThemePicker value={theme} onChange={setTheme} />
        </div>
        <div className={cx('mt-6 flex min-h-24 flex-col justify-center rounded-[22px] p-5 transition-colors', theme === 'cream' && 'ring-1 ring-black/6')} style={{ background: t.bg, color: t.fg }} aria-hidden>
          <p className={cx('text-eyebrow uppercase', t.soft)}>Private group</p>
          <p className="mt-0.5 break-words font-display text-section">{name.trim() || 'The Crew'}</p>
        </div>
        <p className="mt-3 text-center text-caption text-ink-soft">Groups are invite-only. Nobody can find yours unless you share the link.</p>
        <div className="sticky bottom-[calc(var(--nav-h)+var(--safe-bottom))] -mx-5 mt-6 bg-paper/95 px-5 py-3 backdrop-blur-md">
          <Button size="lg" className="w-full" loading={busy} onClick={create}>Create group</Button>
        </div>
      </div>
    </div>
  );
}
