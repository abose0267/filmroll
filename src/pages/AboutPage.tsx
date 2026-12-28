import { useState, type ReactNode } from 'react';
import { ChevronDown, PlayCircle } from 'lucide-react';
import { Button, PageHeader, SectionTitle, cx } from '@/components/ui';
import { DisposableCamera } from '@/components/film';
import Tutorial from '@/components/Tutorial';
import { TAGLINE } from '@shared/constants';
import { PRESETS, PRESET_IDS } from '@shared/presets';

function Feature({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3 px-4 py-4">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-paper-2 font-mono text-sm text-ink" aria-hidden>{n}</span>
      <div className="min-w-0">
        <h3 className="text-label text-ink">{title}</h3>
        <p className="mt-0.5 text-small text-ink-soft">{children}</p>
      </div>
    </li>
  );
}

function Faq({ q, children }: { q: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left text-label text-ink transition-colors active:bg-paper-2" onClick={() => setOpen(!open)} aria-expanded={open}>
        {q}
        <ChevronDown className={cx('size-5 shrink-0 text-ink-faint transition-transform duration-200', open && 'rotate-180')} strokeWidth={1.75} aria-hidden />
      </button>
      {open && <div className="px-4 pb-4 text-small text-ink-soft">{children}</div>}
    </div>
  );
}

const GROUP = 'divide-y divide-line overflow-hidden rounded-[14px] bg-cream ring-1 ring-line';
const BUILD_SHA = typeof __BUILD_SHA__ !== 'undefined' && __BUILD_SHA__ ? __BUILD_SHA__.slice(0, 7) : 'dev';
const BUILD_DATE = typeof __BUILD_DATE__ !== 'undefined' && __BUILD_DATE__ ? new Date(__BUILD_DATE__).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';

/** What FilmRoll is and everything it can do (Profile → About FilmRoll). */
export default function AboutPage() {
  const [tutorial, setTutorial] = useState(false);
  return (
    <div className="mx-auto max-w-lg">
      <PageHeader back="/profile" title="About FilmRoll" />
      <div className="space-y-8 px-5 pb-6 pt-2">
        <section className="flex flex-col items-center gap-5 pt-2 text-center">
          <DisposableCamera preset="softPastel" counter={false} width={180} />
          <div className="space-y-2">
            <h2 className="font-display text-section">{TAGLINE}</h2>
            <p className="mx-auto max-w-[340px] text-body text-ink-soft">
              FilmRoll is a shared disposable camera for friends who live apart. Everyone adds moments from their own day to the same roll — but nobody sees
              anything until it develops. Then the whole group discovers how those moments fit together.
            </p>
          </div>
          <Button variant="secondary" icon={<PlayCircle className="size-5" strokeWidth={1.75} aria-hidden />} onClick={() => setTutorial(true)}>Replay the tutorial</Button>
        </section>

        <section>
          <SectionTitle>How it works</SectionTitle>
          <ol className={GROUP}>
            <Feature n={1} title="Make a private group">Invite-only. Share a link or an 8-letter code; nothing is public or searchable. You can be in several groups.</Feature>
            <Feature n={2} title="Load a roll">Pick 12, 24 or 36 shared exposures, a film look, and when it develops: when it’s full, on a date, or whichever comes first.</Feature>
            <Feature n={3} title="Wind and shoot">FilmRoll opens straight to the camera. Tap the roll name to switch rolls, wind the film wheel, press the shutter — no preview, no retakes. You get 3 seconds to undo and can add a short note.</Feature>
            <Feature n={4} title="No peeking">Every photo stays hidden from everyone, including you, until the roll develops. You only see how full the roll is and who’s shot.</Feature>
            <Feature n={5} title="Develop together">Everyone gets the reveal at the same moment: a developing animation, then a contact sheet of the whole roll.</Feature>
            <Feature n={6} title="Keep it forever">React and comment, save private favorites, download originals. Every roll is kept under Groups → Past rolls, and old ones resurface on their anniversaries.</Feature>
          </ol>
        </section>

        <section>
          <SectionTitle>Film looks</SectionTitle>
          <ul className="grid grid-cols-2 gap-3">
            {PRESET_IDS.map((id) => (
              <li key={id} className="rounded-[14px] bg-cream p-4 ring-1 ring-line">
                <span className="mb-3 block h-2 w-10 rounded-full" style={{ background: PRESETS[id].canister.body }} aria-hidden />
                <p className="text-label text-ink">{PRESETS[id].name}</p>
                <p className="mt-0.5 text-small text-ink-soft">{PRESETS[id].description}</p>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <SectionTitle>Questions</SectionTitle>
          <div className={GROUP}>
            <Faq q="Can anyone see my photos before the roll develops?">No — not your friends, not you. Hidden photos can’t be read from the database or storage by anyone until the server marks the roll developed.</Faq>
            <Faq q="Can FilmRoll itself see our photos?">
              Normally photos are private to your group and hidden from everyone until the roll develops, but they’re stored like most apps store photos. For more,
              a group can turn on <b>end-to-end encryption</b> (Group settings → Privacy): each photo and note is locked on the phone that took it, and only phones of
              people in the group hold the key — not FilmRoll, not its developer, not Google. The trade-off: if everyone loses their keys and nobody saved a recovery code
              (Profile → Encryption), those photos can’t be recovered by anyone.
            </Faq>
            <Faq q="Why can’t I upload photos from my camera roll?">FilmRoll is about what’s happening now. Only shots taken in the app (or just now with your phone’s camera, if the in-app camera can’t open) go on the roll.</Faq>
            <Faq q="What if two of us take the last shot at once?">The roll never goes over its limit — one of you gets the last exposure and the other is told it’s full.</Faq>
            <Faq q="I don’t like winding before every shot.">Turn it off in Profile → Camera → “Wind the film before each shot”.</Faq>
            <Faq q="What happens if nobody shoots?">The roll still develops on its date — as an empty roll — and you can load a new one.</Faq>
            <Faq q="Can I install it like an app?">Yes — and it works best that way (it opens full-screen and can notify you). On iPhone, tap Share → Add to Home Screen in Safari (on newer iPhones Share is inside the ••• menu). On Android, use “Install app” in Chrome’s menu.</Faq>
            <Faq q="How do I delete my data?">Profile → Delete account removes your profile, every photo you added, your comments, reactions and favorites, and removes you from your groups.</Faq>
          </div>
        </section>

        <div className="space-y-0.5 text-center text-caption text-ink-faint">
          <p>No followers, no streaks, no feeds — just your friends.</p>
          <p>Build {BUILD_SHA}{BUILD_DATE ? ` · ${BUILD_DATE}` : ''}</p>
        </div>
      </div>
      {tutorial && <Tutorial onDone={() => setTutorial(false)} />}
    </div>
  );
}
