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
  onClick: () => void;
}

/**
 * What the viewfinder says when there's no picture to show: camera not allowed yet, denied,
 * missing, busy, stopped, unsupported, or the roll developed or closed while you were here.
 * Plain words, one main action (cream: coral means the shutter), never a dead control.
 * `small` is for slots under 320 px tall (landscape, small phones): no icon, buttons side by side.
 */
export function CameraNotice({ kind, heading, body, hint, primary, secondary, small }: { kind: NoticeKind; heading: ReactNode; body?: ReactNode; hint?: string; primary?: NoticeAction; secondary?: NoticeAction; small?: boolean }) {
  const id = useId();
  const Icon = ICONS[kind];
  return (
    <div role="group" aria-labelledby={id} data-notice={kind} className={cx('absolute inset-0 grid place-items-center text-center', small ? 'p-4' : 'p-5')}>
      <div className={cx('flex w-full flex-col items-center', small ? 'max-w-[340px] gap-2' : 'max-w-[280px] gap-3')}>
        {!small && <Icon className="size-8 text-cream/60" aria-hidden />}
        <p id={id} className="line-clamp-2 text-[15px] font-semibold leading-snug text-cream">{heading}</p>
        {body && <p className="text-sm leading-snug text-cream/75">{body}</p>}
        {hint && <p className="font-mono text-[12px] leading-snug text-amber">{hint}</p>}
        {(primary || secondary) && (
          <div className={cx('mt-1 flex w-full gap-2', small ? 'flex-row justify-center' : 'flex-col')}>
            {primary && (
              <button type="button" onClick={primary.onClick} className={cx('min-h-11 rounded-full bg-cream px-5 py-2.5 text-[15px] font-semibold leading-tight text-ink active:bg-paper-2', small && 'flex-1')}>
                {primary.label}
              </button>
            )}
            {secondary && (
              <button type="button" onClick={secondary.onClick} className={cx('min-h-11 rounded-full bg-white/10 px-5 py-2.5 text-sm font-semibold leading-tight text-cream ring-1 ring-inset ring-cream/40 active:bg-white/20', small && 'flex-1')}>
                {secondary.label}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
