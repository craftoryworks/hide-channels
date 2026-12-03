import type { Data } from '../core/types';

const DAY = 24 * 60 * 60 * 1000;
export const RATE_AFTER_DAYS = 30;
export const RATE_MIN_ENTRIES = 5;

/** Review page of the store this copy was installed from; undefined while a store has no listing yet. */
export function storeReviewUrl(
  ua = navigator.userAgent,
  firefox = import.meta.env.FIREFOX,
): string | undefined {
  if (firefox) return 'https://addons.mozilla.org/firefox/addon/hide-channels-for-twitch-kick/reviews/';
  if (/\bEdg\//.test(ua))
    return 'https://microsoftedge.microsoft.com/addons/detail/pjmackjloeckoelflicldepafnnibmco';
  if (/\bOPR\//.test(ua)) return undefined; // Opera Add-ons listing not published yet
  return 'https://chromewebstore.google.com/detail/mlpaecliiggmhfgmdohfekmdfcneahfa/reviews';
}

export function shouldAskRating(d: Data, now = Date.now()): boolean {
  const s = d.settings;
  if (s.rateDone || !s.since) return false;
  const entries = Object.keys(d.channels).length + Object.keys(d.categories).length;
  return now - s.since >= RATE_AFTER_DAYS * DAY && entries >= RATE_MIN_ENTRIES;
}
