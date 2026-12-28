import { useEffect, useRef } from 'react';
import { drawQr } from '@/lib/qr';

/** The invite link as a QR code, made on this phone (lazy chunk; the link never goes to an image service). */
export default function InviteQr({ link }: { link: string }) {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (c.current) drawQr(c.current, link, 216);
  }, [link]);
  return (
    <div className="mx-auto grid size-[232px] place-items-center rounded-[18px] bg-cream ring-1 ring-line">
      <canvas key={link} ref={c} role="img" aria-label="QR code for the invite link" data-qr={link} className="size-[216px] animate-[fadein_160ms_ease-out] [image-rendering:pixelated] motion-reduce:animate-none" />
    </div>
  );
}
