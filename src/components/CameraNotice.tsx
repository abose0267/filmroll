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
        {!small && (
          <span className="mb-1 grid size-14 place-items-center rounded-full bg-body-2 ring-1 ring-inset ring-white/8">
            <Icon className="size-[26px] text-cream/80" strokeWidth={1.75} aria-hidden />
          </span>
        )}
        <p id={id} className={cx('line-clamp-2 font-semibold text-cream', small ? 'text-label' : 'text-card')}>{heading}</p>
        {body && <p className="text-small text-cream/68">{body}</p>}
        {hint && <p className={cx('text-small text-amber', small && 'line-clamp-2')}>{hint}</p>}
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
        'w-full rounded-full px-4 font-semibold leading-tight transition-[transform,background-color] duration-150 active:scale-[0.97]',
        small ? 'min-h-11 py-2.5 text-label' : 'min-h-12 py-3 text-[15px]',
        // the one action is cream (onDark); the other is outlined (outlineDark). Coral means the shutter.
        main ? 'bg-cream text-ink active:bg-paper-2' : 'text-cream ring-1 ring-inset ring-white/24 active:bg-white/8',
      )}
    >
      {label}
    </button>
  );
}
