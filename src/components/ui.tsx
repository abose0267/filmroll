import { createContext, forwardRef, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { AnimatePresence, motion, useDragControls, useReducedMotion } from 'motion/react';
import { Check, ChevronLeft, ChevronRight, CircleAlert, Loader2, X } from 'lucide-react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { initials } from '@/lib/format';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark' | 'onDark' | 'outlineDark' | 'onTheme';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-terra text-cream active:bg-terra-press disabled:bg-paper-2 disabled:text-ink-faint', // cream on terra 5.5:1
  secondary: 'bg-cream text-ink ring-1 ring-inset ring-line-strong/60 active:bg-paper-2 disabled:bg-paper-2 disabled:text-ink-faint disabled:ring-line',
  ghost: 'text-ink-soft active:bg-ink/6 disabled:text-ink-faint',
  danger: 'bg-danger text-cream active:bg-[#963229] disabled:bg-paper-2 disabled:text-ink-faint',
  dark: 'bg-ink text-cream active:bg-black disabled:bg-paper-2 disabled:text-ink-faint',
  // on the dark camera / reveal
  onDark: 'bg-cream text-ink active:bg-paper-2 disabled:bg-white/10 disabled:text-cream/50',
  outlineDark: 'text-cream ring-1 ring-inset ring-white/24 active:bg-white/8 disabled:text-cream/50 disabled:ring-white/12',
  // on a group-coloured card: the card's text colour as the fill (style set from `theme`)
  onTheme: 'active:brightness-95 disabled:opacity-60',
};

/** Pairs with `variant="onTheme"`: the group's colours (cardTheme(g)), so the button is fg-filled with bg text. */
export interface ButtonTheme { bg: string; fg: string; scrim?: boolean }

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
  theme?: ButtonTheme;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'primary', size = 'md', loading, icon, theme, className, children, disabled, style, ...rest }, ref) {
  // a mid-tone theme (text on a scrim) gets the dark button: neither colour reads on the other
  const v: Variant = variant === 'onTheme' && (!theme || theme.scrim) ? 'dark' : variant;
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        'inline-flex select-none items-center justify-center gap-2 rounded-full font-semibold transition-[transform,background-color,opacity] duration-150 ease-out-soft active:scale-[0.97] disabled:active:scale-100',
        // sm is 36 px tall but its hit area is padded to 44
        size === 'sm' && 'relative h-9 px-4 text-label before:absolute before:inset-x-0 before:-inset-y-1 before:content-[""]',
        size === 'md' && 'h-11 px-5 text-[15px]',
        size === 'lg' && 'h-[52px] px-6 text-base',
        VARIANTS[v],
        className,
      )}
      style={v === 'onTheme' && theme ? { background: theme.fg, color: theme.bg, ...style } : style}
      {...rest}
    >
      {loading ? <Loader2 className="size-5 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

/** Same look as Button, for a router Link or <a> (pass to className). */
export function buttonClass(variant: Exclude<Variant, 'onTheme'> = 'primary', size: 'sm' | 'md' | 'lg' = 'md') {
  return cx(
    'inline-flex select-none items-center justify-center gap-2 rounded-full font-semibold transition-[transform,background-color] duration-150 active:scale-[0.97]',
    size === 'sm' ? 'h-9 px-4 text-label' : size === 'md' ? 'h-11 px-5 text-[15px]' : 'h-[52px] px-6 text-base',
    VARIANTS[variant],
  );
}

/** A raised cream card on paper: a hairline, no shadow. */
export const cardClass = 'rounded-[22px] bg-cream ring-1 ring-line p-5';

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button aria-label={label} title={label} className={cx('grid size-11 place-items-center rounded-full transition active:scale-95 active:bg-ink/5', className)} {...rest}>
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('animate-spin text-terra', className ?? 'size-6')} aria-label="Loading" />;
}

export function FullScreenLoader({ label }: { label?: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 text-ink-soft" role="status">
      <FilmSpinner />
      {label && <p className="text-sm">{label}</p>}
    </div>
  );
}

/** A tiny rotating film reel. */
export function FilmSpinner({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" className="animate-[spin_2.4s_linear_infinite]" aria-hidden>
      <circle cx="22" cy="22" r="20" fill="#2E2B29" />
      <circle cx="22" cy="22" r="5" fill="#F4EBDD" />
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return <circle key={i} cx={22 + Math.cos(a) * 12} cy={22 + Math.sin(a) * 12} r="4.2" fill="#F4EBDD" />;
      })}
    </svg>
  );
}

/** `ring`: the 2 px edge, in the colour of the surface it sits on (cream by default; a group card passes its bg). */
export function Avatar({ name, url, size = 36, className, ring }: { name: string; url?: string | null; size?: number; className?: string; ring?: string }) {
  const [broken, setBroken] = useState(false);
  const hue = Array.from(name).reduce((h, c) => h + c.charCodeAt(0), 0) % 5;
  const bg = ['#E9826A', '#E2A548', '#A9B79A', '#8C7FA8', '#C79A7A'][hue];
  return (
    // The white edge is a real border inside the avatar's own box (not an outer ring),
    // so neighbouring elements can never paint over it on iOS.
    <span className={cx('box-border grid shrink-0 place-items-center overflow-hidden rounded-full border-2 border-cream font-sans font-semibold text-cream', className)} style={{ width: size, height: size, background: bg, fontSize: size * 0.36, ...(ring && { borderColor: ring }) }} aria-label={name} role="img">
      {url && !broken ? <img src={url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" onError={() => setBroken(true)} /> : initials(name)}
    </span>
  );
}

export function AvatarStack({ people, size = 30, max = 5, ring }: { people: { name: string; photoURL: string | null; uid?: string }[]; size?: number; max?: number; ring?: string }) {
  const shown = people.slice(0, max);
  const more = people.length - shown.length;
  return (
    <div className="flex items-center">
      {shown.map((p, i) => (
        <div key={p.uid ?? i} className="shrink-0" style={{ marginLeft: i ? -size * 0.3 : 0, zIndex: shown.length - i }}>
          <Avatar name={p.name} url={p.photoURL} size={size} ring={ring} />
        </div>
      ))}
      {more > 0 && (
        <span className="box-border grid shrink-0 place-items-center rounded-full border-2 border-cream bg-paper-2 text-xs font-semibold text-ink-soft" style={{ width: size, height: size, marginLeft: -size * 0.3, ...(ring && { borderColor: ring }) }}>
          +{more}
        </span>
      )}
    </div>
  );
}

/** Bottom sheet with drag-to-dismiss, focus handling and Escape to close. */
export function Sheet({ open, onClose, title, children, tall }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; tall?: boolean }) {
  const controls = useDragControls();
  const reduce = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Only on open/close: focus the panel, restore focus afterwards, Escape closes.
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    addEventListener('keydown', onKey);
    requestAnimationFrame(() => panel.current?.focus());
    return () => {
      removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open]);
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.div className="absolute inset-0 bg-ink/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            tabIndex={-1}
            className={cx('absolute inset-x-0 bottom-0 mx-auto flex max-w-lg flex-col rounded-t-[28px] bg-cream text-ink shadow-lift outline-none', tall ? 'h-[min(88dvh,calc(100dvh-var(--safe-top)-24px))]' : 'max-h-[min(88dvh,calc(100dvh-var(--safe-top)-24px))]')}
            initial={reduce ? { opacity: 0 } : { y: '100%' }}
            animate={reduce ? { opacity: 1 } : { y: 0 }}
            exit={reduce ? { opacity: 0 } : { y: '100%' }}
            transition={{ type: 'spring', damping: 40, stiffness: 420 }}
            drag={reduce ? false : 'y'}
            dragControls={controls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, i) => (i.offset.y > 120 || i.velocity.y > 600) && onClose()}
          >
            <div className="flex shrink-0 cursor-grab touch-none flex-col items-center pt-2" onPointerDown={(e) => controls.start(e)}>
              <span className="h-[5px] w-9 rounded-full bg-ink/15" />
              <div className="flex min-h-[52px] w-full items-center justify-between gap-2 px-5">
                {title ? <h2 id={titleId} className="min-w-0 font-display text-section">{title}</h2> : <span />}
                <IconButton label="Close" onClick={onClose} className="-mr-2">
                  <X className="size-5" />
                </IconButton>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-safe">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/**
 * A labelled field. The control is the child (TextInput, TextArea, select…). With `error`, the message
 * is announced (aria-live) under the control; pass `aria-invalid` on the control yourself where it matters.
 */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-label text-ink">{label}</span>
      {children}
      {error ? (
        <span className="mt-1.5 flex items-start gap-1.5 text-small text-danger" aria-live="polite">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </span>
      ) : hint ? <span className="mt-1.5 block text-caption text-ink-soft">{hint}</span> : null}
    </label>
  );
}

export const inputClass = 'block min-h-12 w-full rounded-[14px] bg-cream px-4 py-3 text-base leading-6 text-ink ring-1 ring-inset ring-line-strong placeholder:text-ink-faint outline-none transition-shadow focus:ring-2 focus:ring-terra aria-[invalid=true]:ring-danger';

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(inputClass, className)} {...rest} />;
});

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(inputClass, 'min-h-24 resize-none', className)} {...rest} />;
}

/** The iOS-size switch track on its own (decorative; the row around it is the switch). */
export function SwitchTrack({ checked }: { checked: boolean }) {
  return (
    <span aria-hidden className={cx('relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200', checked ? 'bg-terra' : 'bg-paper-2 ring-1 ring-inset ring-line-strong')}>
      <span className={cx('absolute top-[2px] size-[27px] rounded-full bg-cream shadow-[0_1px_3px_rgb(43_38_34/0.25)] transition-transform duration-200 ease-out-soft', checked ? 'translate-x-[22px]' : 'translate-x-[2px]')} />
    </span>
  );
}

export function Toggle({ checked, onChange, label, description, className }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; className?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={cx('flex min-h-14 w-full items-center justify-between gap-4 py-3 text-left', className)}>
      <span className="min-w-0">
        <span className="block text-copy font-medium">{label}</span>
        {description && <span className="block text-small text-ink-soft">{description}</span>}
      </span>
      <SwitchTrack checked={checked} />
    </button>
  );
}

export function Segmented<T extends string | number>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex min-h-11 rounded-full bg-paper-2 p-1">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx('relative min-h-9 flex-1 rounded-full px-2 text-label transition-colors duration-200 before:absolute before:inset-x-0 before:-inset-y-1 before:content-[""]', value === o.value ? 'bg-cream text-ink shadow-soft' : 'text-ink-soft active:text-ink')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ art, title, children, action }: { art?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {art && <div className="mb-4 max-w-40 [&>svg]:h-auto [&>svg]:max-w-full">{art}</div>}
      <h3 className="font-display text-section">{title}</h3>
      {children && <p className="mt-2 max-w-[300px] text-small text-ink-soft">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/**
 * Page header on paper: back · title (one line) · right slot. `background`/`color` are only for the
 * dark album header; light pages pass neither.
 */
export function PageHeader({ title, back, right, sub, background, color }: { title: ReactNode; back?: boolean | string; right?: ReactNode; sub?: ReactNode; background?: string; color?: string }) {
  const nav = useNavigate();
  return (
    <header className="px-5 pb-2 pt-safe" style={background ? { background, color } : undefined}>
      <div className="flex min-h-[52px] items-center gap-1">
        {back && (
          <IconButton label="Back" onClick={() => (typeof back === 'string' ? nav(back) : history.length > 1 ? nav(-1) : nav('/'))} className="-ml-3" style={color ? { color } : undefined}>
            <ChevronLeft className="size-6" strokeWidth={1.75} />
          </IconButton>
        )}
        <div className="min-w-0 flex-1">
          {/* a long name steps down a size and wraps to two lines instead of cutting off */}
          <h1 className={cx('line-clamp-2 font-display [overflow-wrap:anywhere]', typeof title === 'string' && title.length > 12 ? 'text-title !text-[1.375rem] !leading-[1.2]' : 'text-title')}>{title}</h1>
          {sub && <p className={cx('mt-0.5 truncate text-small', !color && 'text-ink-soft')} style={color ? { color, opacity: 0.75 } : undefined}>{sub}</p>}
        </div>
        {right}
      </div>
    </header>
  );
}

// ---------- lists, chips, sections ----------

/** A section title (h2) with an optional action on the right; 12 px above its content. */
export function SectionTitle({ children, action, id, className }: { children: ReactNode; action?: ReactNode; id?: string; className?: string }) {
  return (
    <div className={cx('mb-3 flex min-h-11 items-center justify-between gap-3', className)}>
      <h2 id={id} className="min-w-0 font-display text-section">{children}</h2>
      {action}
    </div>
  );
}

/** Rows in one cream, hairline-bordered group (iOS-style list). Children are ListRows. */
export function ListGroup({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <div role={label ? 'group' : undefined} aria-label={label} className={cx('overflow-hidden rounded-[14px] bg-cream ring-1 ring-line divide-y divide-line', className)}>
      {children}
    </div>
  );
}

interface ListRowBase {
  leading?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  /** Defaults: a chevron for links, a radio circle for radio rows, nothing otherwise. */
  trailing?: ReactNode;
  /** Title size: 'card' (17/600, default) or 'label' (14/600). */
  size?: 'card' | 'label';
  className?: string;
}
type ListRowProps = ListRowBase &
  (
    | { to: string; state?: unknown; onClick?: () => void; href?: never; radio?: never; selected?: never; disabled?: never }
    | { href: string; to?: never; onClick?: never; radio?: never; selected?: never; disabled?: never }
    | { onClick: () => void; radio?: boolean; selected?: boolean; disabled?: boolean; to?: never; href?: never; label?: string }
    | { to?: never; href?: never; onClick?: never; radio?: never; selected?: never; disabled?: never }
  );

/** The 22 px radio circle of a radio row (selected: terra with a cream check). */
export function RadioMark({ selected }: { selected: boolean }) {
  return (
    <span aria-hidden className={cx('grid size-[22px] shrink-0 place-items-center rounded-full', selected ? 'bg-terra text-cream' : 'ring-[1.5px] ring-inset ring-line-strong')}>
      {selected && <Check className="size-3.5 stroke-[3]" />}
    </span>
  );
}

/**
 * One row: leading · title/detail · trailing, min 56 px. As a link (`to` or `href`), a button
 * (`onClick`; with `radio` it's role="radio" with aria-checked), or static (none of them).
 */
export function ListRow(props: ListRowProps) {
  const { leading, title, detail, size = 'card', className } = props;
  const interactive = !!(props.to || props.href || props.onClick);
  const trailing = props.trailing !== undefined ? props.trailing : props.radio ? <RadioMark selected={!!props.selected} /> : props.to || props.href ? <ChevronRight className="size-[18px] shrink-0 text-ink-faint" aria-hidden /> : null;
  const cls = cx('flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left', interactive && 'transition-colors active:bg-paper-2', className);
  const body = (
    <>
      {leading && <span className="flex shrink-0 items-center">{leading}</span>}
      <span className="min-w-0 flex-1">
        <span className={cx('block', size === 'card' ? 'text-card' : 'text-label')}>{title}</span>
        {detail && <span className="mt-0.5 block text-small text-ink-soft">{detail}</span>}
      </span>
      {trailing}
    </>
  );
  if (props.to) return <RouterLink to={props.to} state={props.state} onClick={props.onClick} className={cls}>{body}</RouterLink>;
  if (props.href) return <a href={props.href} className={cls}>{body}</a>;
  if (props.onClick)
    return (
      <button type="button" onClick={props.onClick} disabled={props.disabled} role={props.radio ? 'radio' : undefined} aria-checked={props.radio ? !!props.selected : undefined} aria-label={'label' in props ? props.label : undefined} className={cx(cls, 'disabled:opacity-45')}>
        {body}
      </button>
    );
  return <div className={cls}>{body}</div>;
}

/** A filter / suggestion chip (36 px, hit area 44). With `selected` it's a toggle (aria-pressed). */
export function Chip({ children, selected, onClick, icon, className, label }: { children: ReactNode; selected?: boolean; onClick?: () => void; icon?: ReactNode; className?: string; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected === undefined ? undefined : selected}
      aria-label={label}
      className={cx(
        'relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-label ring-1 transition-colors duration-150 active:scale-[0.97] before:absolute before:inset-x-0 before:-inset-y-1 before:content-[""]',
        selected ? 'bg-ink text-cream ring-ink' : 'bg-cream text-ink ring-line active:bg-paper-2',
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

// ---------- toasts ----------
interface Toast { id: number; text: string; tone: 'info' | 'error' }
type ToastSink = (text: string, tone: Toast['tone']) => void;
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => undefined);
const SinkCtx = createContext<{ set: (s: ToastSink | null) => void; active: boolean }>({ set: () => undefined, active: false });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const shown = useRef(toasts);
  shown.current = toasts;
  const sink = useRef<ToastSink | null>(null);
  const [sunk, setSunk] = useState(false);
  const push = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    if (sink.current) return sink.current(text, tone);
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);
  const setSink = useCallback((s: ToastSink | null) => {
    sink.current = s;
    setSunk(!!s);
    if (!s) return;
    // A toast still up from the previous screen moves into the sink rather than covering it.
    const last = shown.current.at(-1);
    setToasts([]);
    if (last) s(last.text, last.tone);
  }, []);
  const sinkValue = useMemo(() => ({ set: setSink, active: sunk }), [setSink, sunk]);
  return (
    <ToastCtx.Provider value={push}>
      <SinkCtx.Provider value={sinkValue}>{children}</SinkCtx.Provider>
      {/* while a screen takes the toasts, the stack isn't drawn at all: a toast moving into the readout leaves at once, with no exit animation */}
      {/* just above the tab bar, never over a page's header (its Back button and title stay readable) */}
      {!sunk && <div className="pointer-events-none fixed inset-x-0 z-[70] flex flex-col items-center gap-2 px-4" style={{ bottom: 'calc(var(--nav-h) + var(--safe-bottom) + 12px)' }} aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 20, opacity: 0 }}
              className={cx('max-w-[360px] rounded-[22px] px-5 py-3 text-center text-label shadow-lift', t.tone === 'error' ? 'bg-danger text-cream' : 'bg-ink text-cream')}
            >
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>}
    </ToastCtx.Provider>
  );
}

/**
 * A screen with its own status line (the camera's readout) takes over every
 * toast while it's mounted, so nothing pops up over it. Callers of useToast
 * don't change; once the screen unmounts, toasts go back to the global stack.
 */
export function useToastSink(sink: ToastSink) {
  const { set } = useContext(SinkCtx);
  useEffect(() => {
    set(sink);
    return () => set(null);
  }, [set, sink]);
}

/** True while a screen has taken over toasts (the global offline banner stays out of its way too). */
export const useToastsSunk = () => useContext(SinkCtx).active;

export const useToast = () => useContext(ToastCtx);

/**
 * The strip behind the phone's status bar (clock/battery). Headers scroll
 * away, so this keeps content from showing through the status bar in the
 * installed app. Pages can tint it to match their own top colour.
 */
export function useStatusBarColor(color: string | undefined) {
  useEffect(() => {
    if (!color) return;
    const root = document.documentElement;
    const prev = root.style.getPropertyValue('--statusbar');
    root.style.setProperty('--statusbar', color);
    return () => {
      if (prev) root.style.setProperty('--statusbar', prev);
      else root.style.removeProperty('--statusbar');
    };
  }, [color]);
}

export function StatusBarBackdrop() {
  return <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[45]" style={{ height: 'env(safe-area-inset-top, 0px)', background: 'var(--statusbar, var(--color-paper))' }} />;
}
