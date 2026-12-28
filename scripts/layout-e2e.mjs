// Layout e2e: the [e2e] criteria of M1, M2, M3 and M5 in the UI-overhaul product spec, measured in the browser
// at every iPhone size, upright and sideways, and with 125 % text.
// Prereqs: emulators + `VITE_USE_EMULATORS=true vite --port 5174`.
// Usage: CHROME_PATH=... node scripts/layout-e2e.mjs [baseUrl] [outDir]
import { chromium, devices } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://127.0.0.1:5174';
const OUT = process.argv[3] || 'layout-screens';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const base = { ...devices['iPhone 14'] };
delete base.defaultBrowserType;
const errors = [];
let pass = 0;
const fails = [];
function check(ok, label, detail = '') {
  if (ok) pass++;
  else fails.push(`${label}${detail ? ` (${detail})` : ''}`);
  console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
}

const UPRIGHT = [['375x667', 375, 667], ['390x844', 390, 844], ['440x956', 440, 956]];
const SIDEWAYS = [['844x390', 844, 390], ['956x440', 956, 440]];
// every size the spec names: upright, upright with 125 % text, sideways
const ALL = [
  ...UPRIGHT.map(([t, w, h]) => ({ tag: t, w, h, big: false })),
  ...UPRIGHT.map(([t, w, h]) => ({ tag: `${t}+125%`, w, h, big: true })),
  ...SIDEWAYS.map(([t, w, h]) => ({ tag: t, w, h, big: false })),
];
const big = (p, on) => p.evaluate((on) => { document.documentElement.style.fontSize = on ? '125%' : ''; }, on);

async function user(name) {
  const ctx = await browser.newContext({ ...base, permissions: ['camera'] });
  await ctx.addInitScript(() => localStorage.setItem('filmroll:install-skip', '1'));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/apis\.google\.com|ERR_TUNNEL|ERR_CONNECTION|net::ERR/.test(m.text())) errors.push(`[${name} console] ${m.text()}`); });
  await page.goto(BASE + '/');
  await page.getByRole('link', { name: 'Continue with email' }).click();
  await page.getByRole('button', { name: /New here/ }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(`${name.toLowerCase()}-${Date.now()}@example.com`);
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(/\/welcome/);
  for (const b of ['Next', 'Next', 'Set up my profile']) await page.getByRole('button', { name: b }).click();
  await page.getByRole('button', { name: 'Start using FilmRoll' }).click();
  await page.waitForURL(BASE + '/');
  const tut = page.getByRole('dialog', { name: 'How FilmRoll works' });
  await tut.waitFor();
  await tut.getByRole('button', { name: 'Skip' }).click();
  await tut.waitFor({ state: 'detached' });
  await page.waitForTimeout(800);
  return { ctx, page };
}

async function photo(page, i) {
  const d = await page.evaluate(async (i) => {
    const c = document.createElement('canvas');
    c.width = 600; c.height = 800;
    const x = c.getContext('2d');
    x.fillStyle = `hsl(${(i * 47) % 360} 60% 60%)`; x.fillRect(0, 0, 600, 800);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    return Array.from(new Uint8Array(await b.arrayBuffer()));
  }, i);
  return { name: `p${i}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(d) };
}
async function wind(page) {
  const w = page.getByRole('slider', { name: 'Wind the film' });
  await w.waitFor();
  for (let k = 0; k < 10; k++) await w.press('ArrowRight');
}
async function shootOne(page, i) {
  await wind(page);
  await page.locator('input[type=file][capture]').setInputFiles(await photo(page, i));
  await page.getByLabel('Caption').fill(`Shot ${i + 1}`);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: /^Take photo/ }).or(page.getByText(/whole roll/)).first().waitFor({ timeout: 30000 });
}

async function go(page, path, large) {
  await page.goto(BASE + path);
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(900);
  await big(page, large);
  await page.waitForTimeout(250);
}

// ---------- measurements (run in the page) ----------
const measureNav = (page) => page.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const navs = [...document.querySelectorAll('nav[aria-label="Main"]')].filter(vis);
  return navs.map((n) => {
    const r = n.getBoundingClientRect();
    let above = null;
    for (const d of n.querySelectorAll('*')) {
      if (!vis(d)) continue;
      const b = d.getBoundingClientRect();
      if (b.top < r.top - 0.5 && (!above || b.top < above.top)) above = { top: Math.round(b.top), tag: d.tagName, cls: String(d.className).slice(0, 40) };
    }
    const links = [...n.querySelectorAll('a')].filter(vis).map((a) => {
      const b = a.getBoundingClientRect();
      // the caption is the last leaf span (the Activity badge is an earlier one)
      const label = [...a.querySelectorAll('span')].filter((s) => s.children.length === 0 && s.textContent.trim()).pop();
      const lh = label ? parseFloat(getComputedStyle(label).lineHeight) || parseFloat(getComputedStyle(label).fontSize) * 1.3 : 0;
      return { name: a.getAttribute('aria-label') || a.textContent.trim(), w: Math.round(b.width), h: Math.round(b.height), labelLines: label ? +(label.getBoundingClientRect().height / lh).toFixed(2) : 0 };
    });
    const buttons = [...n.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent.trim());
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height, above, links, buttons };
  });
});
const scrollW = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, iw: innerWidth }));

// visible /^Take photo/ buttons and whether each is inside main[aria-label=Camera]
const shutters = (page) => page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => {
  const n = b.getAttribute('aria-label') || b.textContent.trim();
  const r = b.getBoundingClientRect();
  return /^Take photo/.test(n) && r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden';
}).map((b) => { const r = b.getBoundingClientRect(); return { inMain: !!b.closest('main[aria-label="Camera"]'), inNav: !!b.closest('nav'), x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, r: r.right, t: r.top, b: r.bottom }; }));

async function main() {
  const { page: p } = await user('Tester');
  await p.setViewportSize({ width: 390, height: 844 });
  // group + first roll (12 shots, develops when full)
  await p.getByRole('button', { name: 'Start a group' }).click();
  await p.getByLabel('Group name').fill('Layout Group');
  await p.getByRole('button', { name: 'Create group' }).click();
  await p.waitForURL(/\/g\/[^/]+\?invite=1/);
  const gid = new URL(p.url()).pathname.split('/')[2];
  await p.waitForTimeout(800);
  await p.getByRole('button', { name: 'Close' }).click();
  const loadRoll = async (name) => {
    await p.getByRole('button', { name: 'Start a new roll' }).click();
    await p.getByLabel('Roll name').fill(name);
    await p.getByRole('radio', { name: '12 photos' }).click();
    await p.getByRole('radio', { name: /When the roll is full/ }).click();
    await p.getByRole('button', { name: 'Load 12 exposures' }).click();
    await p.waitForURL(new RegExp(`/g/${gid}$`));
    await p.getByText(/0 \/ 12/).first().waitFor();
  };
  await loadRoll('October Memories');
  console.log('Setup: shooting 12 to develop the first roll');
  await p.goto(`${BASE}/?g=${gid}`);
  for (let i = 0; i < 12; i++) await shootOne(p, i);
  await p.goto(`${BASE}/g/${gid}`);
  let albumHref = null;
  for (let t = 0; t < 60 && !albumHref; t++) {
    albumHref = await p.locator(`a[href*="/g/${gid}/r/"]`).first().getAttribute('href', { timeout: 1500 }).catch(() => null);
    if (!albumHref) { await p.waitForTimeout(2000); await p.reload(); }
  }
  if (!albumHref) throw new Error('first roll never developed');
  const rid = albumHref.split('/r/')[1];
  await p.goto(`${BASE}/g/${gid}/r/${rid}`); await p.waitForTimeout(5000); // reveal once so it isn't replayed
  // second roll: a 40-character name, 3 shots, so the active card sits above a developed roll
  await p.goto(`${BASE}/g/${gid}`);
  const LONG = 'Summer Weekend at the Lake House in Maine'.slice(0, 40);
  await loadRoll(LONG);
  await p.goto(`${BASE}/?g=${gid}`);
  for (let i = 0; i < 3; i++) await shootOne(p, 20 + i);
  console.log(`Setup done: group ${gid}, developed roll ${rid}, active roll "${LONG}" (${LONG.length} chars) with 3 shots`);

  const LIGHT = [
    ['groups', '/groups'], ['albums', '/groups?view=rolls'], ['group', `/g/${gid}`], ['group-settings', `/g/${gid}/settings`],
    ['new-roll', `/g/${gid}/new-roll`], ['activity', '/notifications'], ['profile', '/profile'], ['about', '/about'],
  ];
  const SHELL = [['home-camera', `/?g=${gid}`], ...LIGHT];

  // ---------- M1.1, M1.2, M1.7 : upright nav on every AppShell page ----------
  console.log('\nM1.1 / M1.2 / M1.7 — flat nav, Camera link, no sideways scroll');
  for (const s of ALL) {
    await p.setViewportSize({ width: s.w, height: s.h });
    const upright = s.w < s.h;
    for (const [name, path] of SHELL) {
      await go(p, path, s.big);
      const navs = await measureNav(p);
      const id = `${name} @${s.tag}`;
      if (upright) {
        const n = navs[0];
        const ih = s.h;
        check(navs.length === 1 && Math.abs(n.bottom - ih) <= 1 && n.w >= s.w - 1, `M1.1 ${id}: one Main nav at the bottom, full width`, n ? `bottom ${Math.round(n.bottom)}/${ih}, width ${Math.round(n.w)}` : 'no nav');
        if (n) {
          check(n.h >= 56 && n.h <= 57.5, `M1.1 ${id}: nav 56 px (+1 px hairline, safe area 0)`, `height ${n.h.toFixed(1)}`);
          check(!n.above, `M1.1 ${id}: nothing above the nav's top edge`, n.above ? `${n.above.tag}.${n.above.cls} top ${n.above.top} < ${Math.round(n.top)}` : `top ${Math.round(n.top)}`);
          check(n.links.length === 3 && n.links.every((l) => l.w >= 56 && l.h >= 56), `M1.1 ${id}: 3 tab links ≥ 56×56`, n.links.map((l) => `${l.name} ${l.w}×${l.h}`).join(', '));
          if (s.big) check(n.links.every((l) => l.labelLines > 0 && l.labelLines < 1.6), `M1.7 ${id}: tab labels on one line`, n.links.map((l) => `${l.name} ${l.labelLines} lines`).join(', '));
        }
      }
      const all = navs;
      const hasCamLink = all.some((n) => n.links.some((l) => l.name === 'Camera'));
      const badBtn = all.flatMap((n) => n.buttons).filter((b) => /^Take photo/.test(b) || b === 'Save this shot');
      check(all.length > 0 && hasCamLink && badBtn.length === 0, `M1.2 ${id}: Camera is a link, no shutter in the nav`, `navs ${all.length}, camera link ${hasCamLink}, shutter buttons in nav [${badBtn.join(', ')}]`);
      const sw = await scrollW(p);
      check(sw.sw <= sw.iw && sw.bw <= sw.iw, `M1.7 ${id}: no sideways scroll`, `scrollWidth ${sw.sw}/${sw.bw} vs ${sw.iw}`);
    }
  }

  // ---------- M1.3, M1.4 : one shutter, camera upright and sideways ----------
  console.log('\nM1.3 / M1.4 — one shutter, sideways camera geometry');
  for (const s of ALL) {
    await p.setViewportSize({ width: s.w, height: s.h });
    for (const [name, path] of [['/', `/?g=${gid}`], ['/camera', `/camera?g=${gid}`]]) {
      await go(p, path, s.big);
      await p.locator('main[aria-label="Camera"]').waitFor({ timeout: 15000 }).catch(() => {});
      await p.waitForFunction(() => { const v = document.querySelector('video'); return v && v.videoWidth > 0; }, null, { timeout: 10000 }).catch(() => {});
      const sh = await shutters(p);
      const id = `${name} @${s.tag}`;
      check(sh.length === 1 && sh[0].inMain && !sh[0].inNav, `M1.4 ${id}: exactly one visible Take photo, inside main[Camera]`, `${sh.length} found${sh[0] ? `, inMain ${sh[0].inMain}` : ''}`);
      if (s.w > s.h && name === '/') {
        const g = await p.evaluate(() => {
          const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
          const navs = [...document.querySelectorAll('nav[aria-label="Main"]')].filter((n) => n.getBoundingClientRect().width > 0).map(box);
          const vf = box(document.querySelector('[data-viewfinder]'));
          const parts = [document.querySelector('[data-shutter]'), document.querySelector('[role="slider"][aria-label="Wind the film"]')].filter(Boolean).map(box);
          const ctl = parts.length ? { l: Math.min(...parts.map((x) => x.l)), r: Math.max(...parts.map((x) => x.r)), t: Math.min(...parts.map((x) => x.t)), b: Math.max(...parts.map((x) => x.b)) } : null;
          const v = document.querySelector('video');
          const feed = !!v && v.videoWidth > 0 && v.getBoundingClientRect().width > 0;
          const perm = /camera/i.test(document.querySelector('main[aria-label="Camera"]')?.innerText || '') && /allow|permission|blocked/i.test(document.querySelector('main[aria-label="Camera"]')?.innerText || '');
          return { navs, vf, ctl, feed, perm, iw: innerWidth, ih: innerHeight };
        });
        const ov = (a, b) => a && b && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
        const rail = g.navs[0];
        check(g.navs.length === 1 && rail && rail.r - rail.l < g.iw / 3 && rail.b - rail.t >= g.ih - 1, `M1.3 ${id}: no bottom bar, one side rail`, g.navs.map((n) => `${Math.round(n.l)}–${Math.round(n.r)} × ${Math.round(n.t)}–${Math.round(n.b)}`).join('; '));
        if (rail && g.ctl) {
          const railLeft = (rail.l + rail.r) / 2 < g.iw / 2;
          const ctlLeft = (g.ctl.l + g.ctl.r) / 2 < g.iw / 2;
          check(railLeft !== ctlLeft, `M1.3 ${id}: rail on the side away from the controls`, `rail ${railLeft ? 'left' : 'right'}, controls ${ctlLeft ? 'left' : 'right'}`);
          check(!ov(rail, g.vf) && !ov(rail, g.ctl) && !ov(g.vf, g.ctl), `M1.3 ${id}: rail, viewfinder, controls don't intersect`, `rail ${Math.round(rail.l)}–${Math.round(rail.r)}, viewfinder ${g.vf ? `${Math.round(g.vf.l)}–${Math.round(g.vf.r)}` : 'none'}, controls ${Math.round(g.ctl.l)}–${Math.round(g.ctl.r)}`);
        } else check(false, `M1.3 ${id}: rail and controls found`, JSON.stringify({ rail: !!rail, ctl: !!g.ctl }));
        check(g.feed || g.perm, `M1.3 ${id}: viewfinder shows the feed or the permission card`, `feed ${g.feed}, permission card ${g.perm}`);
        await p.screenshot({ path: `${OUT}/m1-camera-${s.tag.replace('%', 'pc')}.png` });
      }
    }
  }

  // ---------- M1.6 : Done hit-tests on the note stage at 375x667 ----------
  console.log('\nM1.6 — note stage Done at 375×667');
  for (const large of [false, true]) {
    await p.setViewportSize({ width: 375, height: 667 });
    await go(p, `/?g=${gid}`, large);
    await wind(p);
    await p.locator('input[type=file][capture]').setInputFiles(await photo(p, 30 + Number(large)));
    await p.getByLabel('Caption').waitFor();
    await p.waitForTimeout(800);
    const hit = await p.evaluate(() => {
      const d = [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent.trim()) === 'Done' && b.getBoundingClientRect().width > 0);
      if (!d) return { found: false };
      const r = d.getBoundingClientRect();
      const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { found: true, ok: !!e && (e === d || d.contains(e)), at: `${Math.round(r.left + r.width / 2)},${Math.round(r.top + r.height / 2)}`, got: e ? `${e.tagName}.${String(e.className).slice(0, 30)}` : 'null', h: Math.round(r.height) };
    });
    await p.screenshot({ path: `${OUT}/m1-note-375x667${large ? '-bigtext' : ''}.png` });
    check(hit.found && hit.ok, `M1.6 note @375x667${large ? '+125%' : ''}: elementFromPoint(Done centre) is Done`, hit.found ? `at ${hit.at} → ${hit.got}, Done ${hit.h} px tall` : 'Done not found');
    await p.getByRole('button', { name: 'Done' }).click();
    await p.getByRole('button', { name: /^Take photo/ }).first().waitFor({ timeout: 30000 });
  }

  // ---------- M1.5 : sideways light pages, left rail, content clear of it ----------
  console.log('\nM1.5 — sideways light pages');
  for (const s of ALL.filter((x) => x.w > x.h)) {
    await p.setViewportSize({ width: s.w, height: s.h });
    for (const [name, path] of LIGHT) {
      await go(p, path, false);
      const r = await p.evaluate(() => {
        const navs = [...document.querySelectorAll('nav[aria-label="Main"]')].filter((n) => n.getBoundingClientRect().width > 0);
        const rail = navs[0]?.getBoundingClientRect();
        let minLeft = Infinity, who = '';
        if (rail) {
          for (const e of document.body.querySelectorAll('h1,h2,h3,p,a,button,img,input,textarea,label,li,section,svg')) {
            if (e.closest('nav[aria-label="Main"]') || e.closest('[role="dialog"]')) continue;
            const b = e.getBoundingClientRect();
            const st = getComputedStyle(e);
            if (b.width <= 1 || b.height <= 1 || st.visibility === 'hidden' || st.position === 'fixed') continue;
            if (b.right <= 0) continue;
            if (b.left < minLeft) { minLeft = b.left; who = `${e.tagName} "${(e.textContent || '').trim().slice(0, 24)}"`; }
          }
        }
        return { n: navs.length, rail: rail ? { l: rail.left, r: rail.right, w: rail.width, h: rail.height } : null, minLeft, who, iw: innerWidth, ih: innerHeight };
      });
      const id = `${name} @${s.tag}`;
      check(r.n === 1 && r.rail && r.rail.l === 0 && r.rail.w < 120 && r.rail.h >= r.ih - 1, `M1.5 ${id}: left rail, no bottom bar`, r.rail ? `${r.n} nav, rail x ${r.rail.l}–${r.rail.r}, height ${r.rail.h}` : 'no nav');
      if (r.rail) check(r.minLeft >= r.rail.r - 0.5, `M1.5 ${id}: content clear of the rail`, `content left ${Math.round(r.minLeft)} (${r.who}) ≥ rail right ${Math.round(r.rail.r)}`);
    }
  }

  // ---------- M2 : the Group page ----------
  console.log('\nM2.1 / M2.2 / M2.3 — Group page');
  for (const s of ALL) {
    await p.setViewportSize({ width: s.w, height: s.h });
    await go(p, `/g/${gid}`, s.big);
    await p.getByText('Developed rolls').waitFor();
    await p.locator(`a[href*="/g/${gid}/r/"]`).first().waitFor({ timeout: 10000 }).catch(() => {});
    const id = `group @${s.tag}`;
    // the grid can still be growing (images, late rows): scroll, settle, scroll again
    await p.waitForTimeout(800);
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await p.waitForTimeout(600);
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await p.waitForTimeout(400);
    const end = await p.evaluate((gid) => {
      const items = [...document.querySelectorAll(`a[href*="/g/${gid}/r/"]`)].filter((a) => a.getBoundingClientRect().width > 0);
      const last = items[items.length - 1];
      const nav = [...document.querySelectorAll('nav[aria-label="Main"]')].find((n) => n.getBoundingClientRect().width > 0);
      const nr = nav?.getBoundingClientRect();
      const bottomBar = nr && nr.width >= innerWidth - 1;
      const limit = bottomBar ? nr.top : innerHeight;
      return { n: items.length, lastBottom: last ? last.getBoundingClientRect().bottom : null, limit, bottomBar };
    }, gid);
    if (end.lastBottom != null) {
      const gap = end.limit - end.lastBottom;
      check(gap >= 24, `M2.1 ${id}: last developed roll ≥ 24 px above ${end.bottomBar ? 'the nav' : 'the viewport bottom'}`, `gap ${gap.toFixed(1)} px (${end.n} item${end.n === 1 ? '' : 's'})`);
    } else check(false, `M2.1 ${id}: developed-roll items present`, 'none found');
    await p.screenshot({ path: `${OUT}/m2-group-end-${s.tag.replace('%', 'pc')}.png` });
    const hits = await p.evaluate(async (gid) => {
      const out = [];
      for (const a of [...document.querySelectorAll(`a[href*="/g/${gid}/r/"]`)]) {
        a.scrollIntoView({ block: 'center' });
        await new Promise((r) => setTimeout(r, 150));
        const svg = a.querySelector('span[aria-hidden]') || a;
        const r = svg.getBoundingClientRect();
        const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        out.push({ ok: !!e && (e === a || a.contains(e)), got: e ? `${e.tagName}${e.closest('nav') ? ' in nav' : ''}` : 'null' });
      }
      return out;
    }, gid);
    check(hits.length > 0 && hits.every((h) => h.ok), `M2.1 ${id}: every canister link hit-tests to itself`, hits.map((h, i) => `#${i + 1} ${h.ok ? 'ok' : `→ ${h.got}`}`).join(', '));

    await p.evaluate(() => window.scrollTo(0, 0));
    await p.waitForTimeout(300);
    const g = await p.evaluate(() => {
      const re = /^\d+ \/ \d+ memories captured$/;
      const els = [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && re.test((e.textContent || '').trim()) && e.getBoundingClientRect().width > 0);
      const line = els[0];
      let lines = null, font = null;
      if (line) {
        const st = getComputedStyle(line);
        const lh = parseFloat(st.lineHeight) || parseFloat(st.fontSize) * 1.3;
        lines = +(line.getBoundingClientRect().height / lh).toFixed(2);
        font = st.fontFamily;
      }
      const text = document.body.innerText;
      const meters = [...document.querySelectorAll('[role="meter"]')].filter((m) => m.getBoundingClientRect().width > 0).length;
      // visible text nodes that end in an ellipsis
      const ell = [], cut = [];
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const t = w.currentNode.textContent.trim();
        const el = w.currentNode.parentElement;
        if (!t || !el || el.getBoundingClientRect().width === 0 || el.closest('.sr-only,[aria-hidden="true"]')) continue;
        if (/(…|\.\.\.)$/.test(t)) ell.push(t.slice(-30));
        const st = getComputedStyle(el);
        // CSS truncation: allowed only for the header title (M2.6), reported as a note
        if (st.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) (el.closest('header') && /^H1$/.test(el.tagName) ? cut : ell).push(`[css-truncated] ${t.slice(0, 30)}`);
      }
      const name = document.getElementById('active-roll');
      let nameLines = null, nameText = null;
      if (name) {
        const st = getComputedStyle(name);
        nameLines = +(name.getBoundingClientRect().height / parseFloat(st.lineHeight)).toFixed(2);
        nameText = name.textContent.trim();
        if (st.webkitLineClamp && st.webkitLineClamp !== 'none' && name.scrollHeight > name.clientHeight + 1) ell.push(`[line-clamped] ${nameText}`);
      }
      return { count: els.length, lines, font, remaining: /shots remaining/i.test(text), meters, ell, cut, nameLines, nameText };
    });
    check(g.count === 1, `M2.2 ${id}: count line exactly once`, `${g.count} found`);
    check(!g.remaining, `M2.2 ${id}: no "shots remaining"`);
    check(g.meters === 1, `M2.2 ${id}: exactly one role=meter`, `${g.meters} meters`);
    check(g.lines != null && g.lines < 1.6, `M2.2 ${id}: count line on one line`, `${g.lines} lines`);
    check(!!g.font && /^"?DM Sans/.test(g.font), `M2.2 ${id}: count line in DM Sans`, g.font || 'n/a');
    check(g.ell.length === 0, `M2.3 ${id}: no visible text ends in an ellipsis`, g.ell.join(' | ') || 'none');
    if (g.cut.length) console.log(`  · note ${id}: header title truncated by CSS (allowed by M2.6): ${g.cut.join(' | ')}`);
    check(g.nameLines != null && g.nameLines <= (id.includes('125') ? 3.05 : 2.05), `M2.3 ${id}: 40-char roll name ≤ ${id.includes('125') ? 3 : 2} lines (PO round 2: 3 at 125 %)`, `${g.nameLines} lines "${g.nameText}"`);
  }

  // ---------- M3.2, M3.3, M3.6, M5.1 : the look on light pages ----------
  console.log('\nM3.2 / M3.3 / M5.1 — no coral buttons, no mono sentences, nothing at the right edge');
  const LIGHTX = [...LIGHT, ['album', `/g/${gid}/r/${rid}`]];
  for (const s of ALL) {
    await p.setViewportSize({ width: s.w, height: s.h });
    for (const [name, path] of LIGHTX) {
      await go(p, path, s.big);
      if (name === 'album') await p.waitForTimeout(1500);
      const id = `${name} @${s.tag}`;
      for (const scroll of [0, 1]) {
        if (scroll) { await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await p.waitForTimeout(300); }
        const r = await p.evaluate(() => {
          const vis = (e) => { const b = e.getBoundingClientRect(); const st = getComputedStyle(e); return b.width > 1 && b.height > 1 && st.visibility !== 'hidden' && st.display !== 'none'; };
          const coral = [...document.querySelectorAll('button,a,[role="button"]')].filter((e) => vis(e) && getComputedStyle(e).backgroundColor === 'rgb(217, 113, 78)').map((e) => (e.getAttribute('aria-label') || e.textContent.trim()).slice(0, 30));
          const mono = [];
          for (const e of document.body.querySelectorAll('*')) {
            if (!vis(e) || e.closest('svg,[aria-hidden="true"],.sr-only,[data-readout],[data-counter]')) continue;
            const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
            if (!own || !/[a-z]/i.test(own)) continue;
            if (/DM Mono/.test(getComputedStyle(e).fontFamily)) mono.push(`${e.tagName}.${String(e.className).split(' ').slice(0, 3).join('.')} "${own.slice(0, 30)}"`);
          }
          const edge = [];
          for (const e of document.body.querySelectorAll('*')) {
            const st = getComputedStyle(e);
            if (st.position !== 'fixed' && st.position !== 'absolute') continue;
            if (!vis(e) || e.closest('[role="dialog"],.sr-only') || st.clip !== 'auto' && st.clip !== '' ) continue;
            const b = e.getBoundingClientRect();
            if (b.width >= innerWidth - 2) continue; // full-width bars and sheets
            if (b.right <= 0 || b.left >= innerWidth || b.bottom <= 0 || b.top >= innerHeight) continue;
            // inside a full-width fixed bar (its own children) is part of the bar
            let p = e.parentElement, inBar = false;
            while (p && p !== document.body) { const ps = getComputedStyle(p); if ((ps.position === 'fixed' || ps.position === 'sticky') && p.getBoundingClientRect().width >= innerWidth - 2) { inBar = true; break; } p = p.parentElement; }
            if (inBar) continue;
            if (b.right > innerWidth - 12) edge.push(`${e.tagName}.${String(e.className).split(' ').slice(0, 4).join('.')} right ${Math.round(b.right)}/${innerWidth}`);
          }
          let gear = null;
          const gb = [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Group settings');
          if (gb) gear = innerWidth - gb.getBoundingClientRect().right;
          return { coral, mono, edge, gear };
        });
        const sfx = scroll ? ' (scrolled to end)' : '';
        check(r.coral.length === 0, `M3.2 ${id}${sfx}: no coral-filled button`, r.coral.join(', ') || 'none');
        check(r.mono.length === 0, `M3.3 ${id}${sfx}: no sentence in DM Mono`, r.mono.slice(0, 4).join(' | ') || 'none');
        if (name !== 'album') check(r.edge.length === 0, `M5.1 ${id}${sfx}: no fixed/absolute element within 12 px of the right edge`, r.edge.slice(0, 4).join(' | ') || 'none');
        if (name === 'group' && !scroll) check(r.gear != null && r.gear >= 16, `M5.1 ${id}: settings button ≥ 16 px from the right edge`, `${r.gear?.toFixed(1)} px`);
      }
    }
  }

  // ---------- M3.3 : named text computes to DM Sans ----------
  console.log('\nM3.3 — count line, eyebrows and body text in DM Sans');
  await p.setViewportSize({ width: 390, height: 844 });
  for (const [name, path] of [['group', `/g/${gid}`], ['groups', '/groups'], ['activity', '/notifications']]) {
    await go(p, path, false);
    const f = await p.evaluate(() => {
      const out = [];
      for (const e of document.querySelectorAll('.eyebrow, p')) {
        if (e.closest('svg,[aria-hidden="true"],.sr-only') || e.getBoundingClientRect().width === 0 || !e.textContent.trim()) continue;
        out.push({ t: e.textContent.trim().slice(0, 24), f: getComputedStyle(e).fontFamily.split(',')[0].replace(/"/g, ''), mono: e.matches('.font-mono') });
      }
      return out;
    });
    const bad = f.filter((x) => x.f !== 'DM Sans' && x.f !== 'Fraunces');
    check(f.length > 0 && bad.length === 0, `M3.3 ${name} @390x844: eyebrows and body text compute to DM Sans`, `${f.length} checked${bad.length ? `; not DM Sans: ${bad.map((b) => `"${b.t}" ${b.f}`).join(', ')}` : ''}`);
  }

  // ---------- M3.6 : tap targets ----------
  console.log('\nM3.6 — tap targets ≥ 44×44 (probed with elementFromPoint 22 px from the centre)');
  const probe = (sel, filter) => p.evaluate(({ sel, filter }) => {
    const out = [];
    for (const e of document.querySelectorAll(sel)) {
      const b = e.getBoundingClientRect();
      if (b.width === 0 || b.height === 0 || e.closest('.sr-only')) continue;
      const n = (e.getAttribute('aria-label') || e.textContent.trim()).slice(0, 26);
      if (filter && !new RegExp(filter).test(n)) continue;
      e.scrollIntoView({ block: 'center', inline: 'center' });
      const r = e.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hw = Math.max(r.width / 2, 21.5), hh = Math.max(r.height / 2, 21.5);
      const pts = [[cx - hw + 1.5, cy], [cx + hw - 1.5, cy], [cx, cy - hh + 1.5], [cx, cy + hh - 1.5]];
      const ok = pts.every(([x, y]) => { const h = document.elementFromPoint(x, y); return h && (h === e || e.contains(h)); });
      out.push({ n, w: Math.round(r.width), h: Math.round(r.height), ok });
    }
    return out;
  }, { sel, filter });
  const report = (label, items) => check(items.length > 0 && items.every((i) => i.ok), `M3.6 ${label}`, items.map((i) => `${i.n} ${i.w}×${i.h}${i.ok ? '' : ' ✗'}`).join(', ') || 'none found');
  await go(p, `/g/${gid}`, false);
  report('tab links', await probe('nav[aria-label="Main"] a'));
  report('group header icon buttons + back', await probe('header button, header a'));
  report('sm buttons (Invite)', await probe('button', '^Invite$'));
  await go(p, `/g/${gid}/new-roll`, false);
  report('chips (name suggestions) on New roll', await probe('button[class*="before:-inset-y-1"]'));
  report('segmented options on New roll', await probe('[role="radiogroup"] [role="radio"].rounded-full, div.rounded-full > [role="radio"]'));
  await go(p, '/groups', false);
  report('Groups header', await probe('header button, header a'));
  report('Groups segmented (View)', await probe('[role="radio"]'));
  await go(p, `/g/${gid}/r/${rid}`, false);
  await p.waitForTimeout(2000);
  // the reveal plays until it is opened once
  const openAlbum = p.getByRole('button', { name: 'Open the album' });
  await openAlbum.or(p.getByRole('button', { name: /^Open frame/ })).first().waitFor({ timeout: 20000 }).catch(() => {});
  if (await openAlbum.count()) { await openAlbum.click(); await p.waitForTimeout(1500); }
  const img = p.getByRole('button', { name: /^Open frame/ }).first();
  if (await img.count()) {
    await img.click();
    await p.waitForTimeout(1200);
    report('viewer reactions + icons', await probe('[role="dialog"] button'));
    await p.screenshot({ path: `${OUT}/m3-viewer-390x844.png` });
  } else check(false, 'M3.6 viewer: a photo to open', 'no Open frame button in the album');

  console.log(`\nConsole/page errors: ${errors.length ? '\n' + errors.join('\n') : 'none'}`);
}

try {
  await main();
} catch (e) {
  fails.push(`SCRIPT ERROR: ${e.message.split('\n')[0]}`);
  console.log('SCRIPT ERROR:', e.message);
} finally {
  await browser.close();
}
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(`${fails.length} layout check${fails.length === 1 ? '' : 's'} failed:\n- ${fails.join('\n- ')}`); process.exitCode = 1; }
else console.log('All layout checks passed');
