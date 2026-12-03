import { browser } from 'wxt/browser';
import type { Platform } from './types';

/**
 * Remote selector file: plain data (CSS selectors by name), never code. The background script
 * downloads it at most every 6 hours; content scripts use it over the built-in defaults. Nothing is
 * sent with the request: no list, no settings, no identifiers.
 */
export const REMOTE_URL =
  'https://raw.githubusercontent.com/craftoryworks/hide-channels/main/remote/selectors.json';
const KEY = 'hc_remote';
const EVERY = 6 * 60 * 60 * 1000;
const MAX_BYTES = 64 * 1024;
const MAX_SELECTOR = 500;

export type Overrides = Partial<Record<Platform, Record<string, string>>>;
interface Stored {
  at: number;
  data: Overrides;
}

/** Keeps only `{ twitch|kick: { name: selector } }` with short string values. */
export function parseRemote(raw: unknown): Overrides | undefined {
  if (typeof raw !== 'object' || raw === null || (raw as { v?: unknown }).v !== 1) return;
  const out: Overrides = {};
  for (const p of ['twitch', 'kick'] as const) {
    const sec = (raw as Record<string, unknown>)[p];
    if (typeof sec !== 'object' || sec === null) continue;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(sec)) {
      if (/^[a-zA-Z]{1,40}$/.test(k) && typeof v === 'string' && v.trim() && v.length <= MAX_SELECTOR)
        clean[k] = v.trim();
    }
    out[p] = clean;
  }
  return out;
}

/** Background: download a newer file when the stored one is older than 6 hours. Never throws. */
export async function refreshRemote(now = Date.now()): Promise<void> {
  try {
    const r = await browser.storage.local.get(KEY);
    const cur = r[KEY] as Stored | undefined;
    if (cur && now - cur.at < EVERY) return;
    // Remember the attempt even if it fails, so a broken network doesn't mean a request per page.
    let data = cur?.data ?? {};
    try {
      const res = await fetch(REMOTE_URL, {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      const text = res.ok ? await res.text() : '';
      if (text && text.length <= MAX_BYTES) data = parseRemote(JSON.parse(text)) ?? data;
    } catch {
      // offline, blocked or malformed: keep what we had
    }
    await browser.storage.local.set({ [KEY]: { at: now, data } satisfies Stored });
  } catch {
    // storage unavailable: the built-in selectors keep working
  }
}

/**
 * Content script: copies valid overrides into the adapter's selector table. Unknown names and
 * selectors the browser can't parse are ignored.
 */
export async function applyRemote(p: Platform, table: Record<string, string>): Promise<void> {
  try {
    const r = await browser.storage.local.get(KEY);
    const o = (r[KEY] as Stored | undefined)?.data?.[p];
    if (!o) return;
    for (const [k, v] of Object.entries(o)) {
      if (!(k in table)) continue;
      try {
        document.createDocumentFragment().querySelector(v);
      } catch {
        continue;
      }
      table[k] = v;
    }
  } catch {
    // storage unavailable: keep defaults
  }
}
