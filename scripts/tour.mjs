// Screenshot tour: every main screen at several iPhone sizes, upright and sideways, and with larger text.
// Prereqs: emulators + `VITE_USE_EMULATORS=true vite --port 5174`.
// Usage: CHROME_PATH=... node scripts/tour.mjs [baseUrl] [outDir]
import { chromium, devices } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://127.0.0.1:5174';
const OUT = process.argv[3] || 'tour-screens';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const base = { ...devices['iPhone 14'] };
delete base.defaultBrowserType;
const errors = [];

async function user(name) {
  const ctx = await browser.newContext({ ...base, permissions: ['camera'] });
  await ctx.addInitScript(() => localStorage.setItem('filmroll:install-skip', '1'));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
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
    c.width = 1200; c.height = 1600;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 1600);
    g.addColorStop(0, `hsl(${(i * 47) % 360} 60% 70%)`);
    g.addColorStop(1, `hsl(${(i * 47 + 60) % 360} 50% 35%)`);
    x.fillStyle = g; x.fillRect(0, 0, 1200, 1600);
    x.font = '520px serif'; x.textAlign = 'center';
    x.fillText(['☕', '🐶', '🎸', '🚗', '🌊', '🍜'][i % 6], 600, 1000);
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return Array.from(new Uint8Array(await b.arrayBuffer()));
  }, i);
  return { name: `p${i}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(d) };
}

async function shootOne(page, i) {
  const w = page.getByRole('slider', { name: 'Wind the film' });
  await w.waitFor();
  for (let k = 0; k < 10; k++) await w.press('ArrowRight');
  await page.locator('input[type=file][capture]').setInputFiles(await photo(page, i));
  await page.getByLabel('Caption').fill(`Shot ${i + 1}`);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: /^Take photo/ }).or(page.getByText(/whole roll/)).first().waitFor({ timeout: 30000 });
}

const SIZES = [
  ['375x667', 375, 667], ['390x844', 390, 844], ['440x956', 440, 956],
  ['844x390', 844, 390], ['956x440', 956, 440],
];
const big = (p, on) => p.evaluate((on) => { document.documentElement.style.fontSize = on ? '125%' : ''; }, on);

async function snap(page, name, { scrollEnd = false } = {}) {
  await page.waitForTimeout(700);
  if (scrollEnd) { await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(400); }
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

async function tourAt(page, label, gid, rid, sizes, phase) {
  for (const [tag, w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    for (const large of [false, true]) {
      if (large && w > h) continue; // large text: upright only
      const sfx = `${tag}${large ? '-bigtext' : ''}`;
      const go = async (path) => { await page.goto(BASE + path); await page.waitForTimeout(600); await big(page, large); };
      if (phase === 'active') {
        await go(`/?g=${gid}`);
        await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.videoWidth > 0; }, null, { timeout: 15000 }).catch(() => {});
        await snap(page, `${label}-home-camera-${sfx}`);
        await go(`/g/${gid}`); await snap(page, `${label}-group-${sfx}`); await snap(page, `${label}-group-end-${sfx}`, { scrollEnd: true });
        if (w < h) {
          await go('/groups'); await snap(page, `${label}-groups-${sfx}`);
          await go('/notifications'); await snap(page, `${label}-activity-${sfx}`);
          await go('/profile'); await snap(page, `${label}-profile-${sfx}`);
          await go(`/g/${gid}/new-roll`); await snap(page, `${label}-new-roll-${sfx}`);
          await go(`/g/${gid}/settings`); await snap(page, `${label}-group-settings-${sfx}`);
        }
      } else {
        await go(`/g/${gid}/r/${rid}`); await page.waitForTimeout(2500); await snap(page, `${label}-album-${sfx}`);
        await go(`/g/${gid}`); await snap(page, `${label}-group-developed-${sfx}`, { scrollEnd: true });
        await go('/groups?view=rolls'); await snap(page, `${label}-albums-${sfx}`);
        await go('/'); await snap(page, `${label}-home-nocamera-${sfx}`);
      }
    }
  }
}

try {
  const alice = await user('Tester');
  const p = alice.page;
  await p.getByRole('button', { name: 'Start a group' }).click();
  await p.getByLabel('Group name').fill('Test Group');
  await p.getByRole('button', { name: 'Create group' }).click();
  await p.waitForURL(/\/g\/[^/]+\?invite=1/);
  const gid = new URL(p.url()).pathname.split('/')[2];
  await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/a-invite-390x844.png` });
  await p.getByRole('button', { name: 'Close' }).click();
  await p.getByRole('button', { name: 'Start a new roll' }).click();
  await p.getByLabel('Roll name').fill('October Memories');
  await p.getByRole('radio', { name: '12 photos' }).click();
  await p.getByRole('radio', { name: /When the roll is full/ }).click();
  await p.getByRole('button', { name: 'Load 12 exposures' }).click();
  await p.waitForURL(new RegExp(`/g/${gid}$`));
  await p.getByText(/0 \/ 12/).first().waitFor();
  await tourAt(p, 'a', gid, null, SIZES, 'active');
  // camera mid-roll: a few shots, then the note screen upright and sideways
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(`${BASE}/?g=${gid}`);
  for (let i = 0; i < 3; i++) await shootOne(p, i);
  await snap(p, 'b-home-camera-3shot-390x844');
  const w = p.getByRole('slider', { name: 'Wind the film' });
  for (let k = 0; k < 10; k++) await w.press('ArrowRight');
  await snap(p, 'b-home-camera-wound-390x844');
  await p.locator('input[type=file][capture]').setInputFiles(await photo(p, 3));
  await p.getByLabel('Caption').waitFor();
  await snap(p, 'b-note-390x844');
  await p.setViewportSize({ width: 844, height: 390 });
  await snap(p, 'b-note-844x390');
  await p.getByRole('button', { name: 'Done' }).click();
  await p.getByRole('button', { name: /^Take photo/ }).first().waitFor({ timeout: 30000 });
  await snap(p, 'b-camera-after-844x390');
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(`${BASE}/g/${gid}`); await snap(p, 'b-group-4shot-390x844');
  await p.goto(`${BASE}/?g=${gid}`);
  for (let i = 4; i < 12; i++) await shootOne(p, i);
  await snap(p, 'c-last-390x844');
  // wait for development
  const rid = await p.evaluate(() => null);
  await p.goto(`${BASE}/g/${gid}`);
  await p.getByText('Developed rolls').waitFor();
  let albumHref = null;
  for (let t = 0; t < 60 && !albumHref; t++) {
    albumHref = await p.locator(`a[href*="/g/${gid}/r/"]`).first().getAttribute('href').catch(() => null);
    if (!albumHref) { await p.waitForTimeout(2000); await p.reload(); }
  }
  const r = albumHref ? albumHref.split('/r/')[1] : rid;
  await p.goto(`${BASE}/g/${gid}/r/${r}`);
  await p.waitForTimeout(6000); // reveal
  await snap(p, 'c-reveal-390x844');
  await tourAt(p, 'd', gid, r, SIZES, 'developed');
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(`${BASE}/g/${gid}/r/${r}`); await p.waitForTimeout(2500);
  const img = p.locator('img[src^="blob:"]').first();
  if (await img.count()) { await img.click(); await snap(p, 'd-viewer-390x844'); }
  console.log(`Tour done → ${OUT}. Page errors: ${errors.length ? errors.join('\n') : 'none'}`);
} catch (e) {
  console.log('TOUR FAILED:', e.message);
  console.log(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
