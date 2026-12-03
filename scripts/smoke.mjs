// Smoke test on the live sites: does the extension still find tiles, add its controls, read channel
// names and hide a category? Run after a build: `npm run build && npm run smoke`.
// A site that does not load (bot check, outage) is reported as SKIP, not as a failure.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const EXT = resolve('.output/chrome-mv3');
const OUT = resolve('smoke-output');
const HEADLESS = !process.argv.includes('--headed');

// "Just Chatting" is among the biggest categories on both sites, so some tiles must turn into placeholders.
const SEED = {
  v: 1,
  channels: {},
  categories: {
    'just chatting': {
      key: 'just chatting',
      name: 'Just Chatting',
      slugs: { twitch: 'just-chatting', kick: 'just-chatting' },
      on: { twitch: true, kick: true },
      addedAt: 1,
    },
  },
  settings: { lang: 'en', hiddenTiles: 'placeholder', phHintDone: true, rateDone: true },
};

const PAGES = [
  { site: 'twitch', url: 'https://www.twitch.tv/directory/all', placeholders: true },
  { site: 'twitch', url: 'https://www.twitch.tv/directory/category/irl' },
  { site: 'kick', url: 'https://kick.com/browse', placeholders: true },
  { site: 'kick', url: 'https://kick.com/category/irl' },
];

/** Channel names never contain spaces; a stream title read by mistake does. */
const looksLikeName = (s) => !!s && !/\s/.test(s) && s.length <= 40;

async function check(page, p) {
  const res = await page.goto(p.url, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => null);
  const title = await page.title().catch(() => '');
  if (!res || res.status() >= 400 || /just a moment|attention required|access denied/i.test(title))
    return { status: 'SKIP', why: `page did not load (${res?.status() ?? 'no response'} "${title}")` };

  await page.waitForSelector('[data-hc-item="tile"]', { timeout: 30_000 }).catch(() => {});
  const n = await page.evaluate(() => ({
    tiles: document.querySelectorAll('[data-hc-item="tile"]').length,
    x: document.querySelectorAll('[data-hc-item="tile"] > .hc-x').length,
    ph: document.querySelectorAll('[data-hc-ph]').length,
  }));
  const problems = [];
  if (n.tiles < 5) problems.push(`only ${n.tiles} tiles recognised`);
  if (n.x < 3) problems.push(`only ${n.x} X buttons`);
  if (p.placeholders && n.ph < 1) problems.push('hidden category left no placeholder');

  // Channel name in the X menu ("Hide channel <name>") must be a name, not a stream title.
  // A stream tile's X opens a menu (title "Hide"); a category tile's X would hide the category at once.
  const x = page.locator('[data-hc-item="tile"]:not([data-hc-ph]) > .hc-x[title="Hide"]').first();
  if ((await x.count()) > 0) {
    await x.scrollIntoViewIfNeeded().catch(() => {});
    await x
      .locator('..')
      .hover()
      .catch(() => {});
    await x.click({ timeout: 5_000 }).catch(() => {});
    const first = await page
      .locator('.hc-menu button')
      .first()
      .textContent({ timeout: 3_000 })
      .catch(() => null);
    const name = first?.replace(/^Hide channel\s+/, '');
    if (first && !looksLikeName(name)) problems.push(`channel name looks wrong: "${first}"`);
    if (!first) problems.push('X menu did not open');
    await page.keyboard.press('Escape').catch(() => {});
  }
  const status = problems.length ? 'FAIL' : 'PASS';
  if (status === 'FAIL') {
    mkdirSync(OUT, { recursive: true });
    const base = join(OUT, `${p.site}-${new URL(p.url).pathname.replaceAll('/', '_')}`);
    await page.screenshot({ path: `${base}.png`, fullPage: false }).catch(() => {});
  }
  return { status, why: problems.join('; ') || `${n.tiles} tiles, ${n.x} X, ${n.ph} placeholders` };
}

const profile = mkdtempSync(join(tmpdir(), 'hc-smoke-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: HEADLESS,
  locale: 'en-US',
  viewport: { width: 1400, height: 900 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
let failed = 0;
try {
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  // Let the install handler finish its own write first, or it may overwrite the seed.
  await new Promise((r) => setTimeout(r, 1500));
  await sw.evaluate((data) => chrome.storage.local.set({ hc_data: data }), SEED);
  const back = await sw.evaluate(() => chrome.storage.local.get('hc_data'));
  if (!back.hc_data?.categories?.['just chatting']) throw new Error('could not seed the hidden list');
  const page = await ctx.newPage();
  for (const p of PAGES) {
    const r = await check(page, p).catch((e) => ({ status: 'FAIL', why: String(e) }));
    if (r.status === 'FAIL') failed++;
    console.log(`${r.status.padEnd(4)} ${p.url}  ${r.why}`);
  }
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
