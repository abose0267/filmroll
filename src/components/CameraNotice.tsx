import { useId, type ReactNode } from 'react';
import { Camera as CameraIcon, CameraOff, CircleSlash, Sparkles } from 'lucide-react';
import { cx } from './ui';

export type NoticeKind = 'prompt' | 'denied' | 'none' | 'busy' | 'stopped' | 'unsupported' | 'developed' | 'closed';

const ICONS: Record<NoticeKind, typeof CameraIcon> = {
  prompt: CameraIcon,
  denied: CameraOff,
  none: CameraOff,
  busy: CameraIcon,
  stopped: CameraIcon,
  unsupported: CameraOff,
  developed: Sparkles,
  closed: CircleSlash,
};

export interface NoticeAction {
  label: string;
  /** A shorter label for small slots (one line); the full one stays its name where it contains it. */
  short?: string;
  onClick: () => void;
}

/**
 * What the viewfinder says when there's no picture to show: camera not allowed yet, denied,
 * missing, busy, stopped, unsupported, or the roll developed or closed while you were here.
 * Plain words, one main action (cream: coral means the shutter), never a dead control.
 * `small` is for slots under 320 px tall (landscape, small phones): no icon, short labels, a hint of
 * at most 2 lines. The buttons always stack full width, one line each (side by side they turn into circles).
 */
export function CameraNotice({ kind, heading, body, hint, primary, secondary, small }: { kind: NoticeKind; heading: ReactNode; body?: ReactNode; hint?: string; primary?: NoticeAction; secondary?: NoticeAction; small?: boolean }) {
  const id = useId();
  const Icon = ICONS[kind];
  return (
    <div role="group" aria-labelledby={id} data-notice={kind} className={cx('absolute inset-0 grid place-items-center text-center', small ? 'p-3' : 'p-5')}>
      <div className={cx('flex w-full flex-col items-center', small ? 'max-w-[340px] gap-1.5' : 'max-w-[280px] gap-3')}>
        {!small && <Icon className="size-8 text-cream/60" aria-hidden />}
        <p id={id} className="line-clamp-2 text-[15px] font-semibold leading-snug text-cream">{heading}</p>
        {body && <p className="text-sm leading-snug text-cream/75">{body}</p>}
        {hint && <p className={cx('font-mono text-[12px] leading-snug text-amber', small && 'line-clamp-2')}>{hint}</p>}
        {(primary || secondary) && (
          <div className={cx('mt-1 flex w-full flex-col', small ? 'gap-1.5' : 'gap-2')}>
            {primary && <NoticeButton action={primary} small={small} main />}
            {secondary && <NoticeButton action={secondary} small={small} />}
          </div>
        )}
      </div>
    </div>
  );
}

function NoticeButton({ action, small, main }: { action: NoticeAction; small?: boolean; main?: boolean }) {
  const label = small && action.short ? action.short : action.label;
  // the full sentence stays its name where it still contains the words on screen (label in name)
  const name = label !== action.label && action.label.includes(label) ? action.label : undefined;
  return (
    <button
      type="button"
      onClick={action.onClick}
      aria-label={name}
      className={cx(
        'min-h-11 w-full rounded-full px-4 py-2.5 text-sm font-semibold leading-tight',
        main ? 'bg-cream text-ink active:bg-paper-2' : 'bg-white/10 text-cream ring-1 ring-inset ring-cream/40 active:bg-white/20',
      )}
    >
      {label}
    </button>
  );
}
