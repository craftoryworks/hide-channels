// Smoke test on the live sites: does the extension still find tiles, add its controls, read channel
// names and hide a category? Run after a build: `npm run build && npm run smoke`.
// A site that does not load (bot check, outage) is reported as SKIP, not as a failure.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const EXT = resolve('.output/chrome-mv3');
const OUT = resolve('smoke-output');
const HEADLESS = !process.argv.includes('--headed');

// "Just Chatting" is among the biggest categories on both sites, so usually some tiles turn into
// placeholders right away; if not, check() hides the category of a visible tile through the X menu.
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

/**
 * Channel names never contain spaces; a stream title read by mistake does. Twitch shows
 * non-Latin names as "Display Name (login)", e.g. "加藤純一うん〇ちゃん (kato_junichi0817)".
 */
const looksLikeName = (s) => {
  if (!s || s.length > 60) return false;
  const login = /^.+ \((\w+)\)$/.exec(s)?.[1];
  return login ? !/[|]/.test(s) : !/\s/.test(s);
};

async function check(page, p) {
  const res = await page.goto(p.url, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => null);
  const title = await page.title().catch(() => '');
  if (!res || res.status() >= 400 || /just a moment|attention required|access denied/i.test(title))
    return { status: 'SKIP', why: `page did not load (${res?.status() ?? 'no response'} "${title}")` };

  await page.waitForSelector('[data-hc-item="tile"]', { timeout: 30_000 }).catch(() => {});
  const count = () =>
    page.evaluate(() => ({
      tiles: document.querySelectorAll('[data-hc-item="tile"]').length,
      x: document.querySelectorAll('[data-hc-item="tile"] > .hc-x').length,
      ph: document.querySelectorAll('[data-hc-ph]').length,
    }));
  let n = await count();
  const problems = [];
  if (n.tiles < 5)
    problems.push(`only ${n.tiles} stream tiles recognised (expected 5+) - tile selectors probably outdated`);
  if (n.x < 3) problems.push(`only ${n.x} X buttons added to ${n.tiles} tiles (expected 3+)`);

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
    const items = page.locator('.hc-menu button');
    const first = await items
      .first()
      .textContent({ timeout: 3_000 })
      .catch(() => null);
    const name = first?.replace(/^Hide channel\s+/, '');
    if (first && !looksLikeName(name))
      problems.push(
        `X menu shows a stream title instead of a channel name: "${first}" - channel name selector outdated`,
      );
    if (!first) problems.push('clicking X did not open the menu');

    // Just Chatting is not always on the first screen (big esports events), so hide the category
    // of this tile through the menu - the same way a user does. Tiles hidden this way get the
    // "will be hidden, undo" overlay first and become placeholders after a reload.
    if (p.placeholders && n.ph < 1 && first) {
      const cat = items.filter({ hasText: /^Hide category / }).first();
      const label = await cat.textContent({ timeout: 1_000 }).catch(() => null);
      if (label) {
        await cat.click({ timeout: 3_000 }).catch(() => {});
        const marked = await page
          .waitForSelector('[data-hc-pending]', { timeout: 5_000 })
          .then(() => true)
          .catch(() => false);
        if (!marked) problems.push(`"${label}" from the X menu did not mark any tile as "will be hidden"`);
        else {
          await page.reload({ waitUntil: 'domcontentloaded', timeout: 45_000 }).catch(() => {});
          await page.waitForSelector('[data-hc-ph]', { timeout: 30_000 }).catch(() => {});
          n = await count();
          if (n.ph < 1)
            problems.push(`after "${label}" and a reload no tile was turned into a "hidden" placeholder`);
        }
      } else {
        problems.push('X menu has no "Hide category" item - category selector on tiles outdated');
      }
    } else {
      await page.keyboard.press('Escape').catch(() => {});
    }
  }
  if (p.placeholders && n.ph < 1 && !problems.length)
    problems.push('no tile was turned into a "hidden" placeholder');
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
const results = [];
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
    results.push({ ...r, url: p.url });
    console.log(`${r.status.padEnd(4)} ${p.url}  ${r.why}`);
  }
} catch (e) {
  failed++;
  results.push({ status: 'FAIL', url: 'setup', why: String(e) });
  console.log(`FAIL setup  ${e}`);
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}

// On GitHub Actions: the reason goes to the run page (annotations) and to a summary table,
// so a failure says what broke without opening the log.
if (process.env.GITHUB_ACTIONS) {
  const esc = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  for (const r of results) {
    if (r.status === 'PASS') continue;
    const level = r.status === 'FAIL' ? 'error' : 'warning';
    console.log(`::${level} title=${r.status} ${esc(r.url)}::${esc(r.why)}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const icon = { PASS: '✅', FAIL: '❌', SKIP: '⚠️' };
    const rows = results.map(
      (r) =>
        `| ${icon[r.status]} ${r.status} | ${r.url} | ${r.why.replace(/[\\|]/g, '\\$&').replace(/\n/g, ' ')} |`,
    );
    const md = ['## Live sites test', '', '| Result | Page | Details |', '|---|---|---|', ...rows, ''].join(
      '\n',
    );
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  }
}
process.exit(failed ? 1 : 0);
