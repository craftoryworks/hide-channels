import { describe, expect, it } from 'vitest';
import { addCategory, addChannel, emptyData } from '../core/data';
import { shouldAskRating, storeReviewUrl } from './rate';

const DAY = 24 * 60 * 60 * 1000;

describe('rating prompt', () => {
  it('asks after 30 days and 5 entries, until answered', () => {
    const d = emptyData();
    const now = Date.now();
    d.settings.since = now - 31 * DAY;
    for (const c of ['a', 'b', 'c', 'd']) addChannel(d, c);
    expect(shouldAskRating(d, now)).toBe(false);
    addCategory(d, { name: 'Slots' });
    expect(shouldAskRating(d, now)).toBe(true);
    d.settings.since = now - 5 * DAY;
    expect(shouldAskRating(d, now)).toBe(false);
    d.settings.since = undefined;
    expect(shouldAskRating(d, now)).toBe(false);
    d.settings.since = now - 31 * DAY;
    d.settings.rateDone = true;
    expect(shouldAskRating(d, now)).toBe(false);
  });

  it('links to the store of the browser', () => {
    const chrome = 'Mozilla/5.0 AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36';
    expect(storeReviewUrl(chrome, false)).toContain('chromewebstore.google.com');
    expect(storeReviewUrl(`${chrome} Edg/142.0.0.0`, false)).toContain('microsoftedge.microsoft.com');
    expect(storeReviewUrl(`${chrome} OPR/120.0.0.0`, false)).toBeUndefined();
    expect(storeReviewUrl('Mozilla/5.0 Firefox/145.0', true)).toContain('addons.mozilla.org');
  });
});
