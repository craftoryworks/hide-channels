import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { applyRemote, parseRemote, refreshRemote } from './remote';

describe('remote selectors', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    fakeBrowser.reset();
  });

  it('parses only names to short selector strings', () => {
    expect(parseRemote({ v: 2, twitch: { a: 'b' } })).toBeUndefined();
    expect(
      parseRemote({
        v: 1,
        twitch: { card: 'div.x', 'bad key': 'a', n: 5, long: 'x'.repeat(600) },
        kick: 'no',
      }),
    ).toEqual({ twitch: { card: 'div.x' } });
  });

  it('downloads at most every 6 hours and keeps old data on errors', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ v: 1, kick: { cards: '.c' } })));
    vi.stubGlobal('fetch', fetchMock);
    await refreshRemote(1_000_000);
    await refreshRemote(1_000_000 + 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('offline'))),
    );
    await refreshRemote(1_000_000 + 2 * 24 * 60 * 60 * 1000);
    const table = { cards: 'default', other: 'x' };
    await applyRemote('kick', table);
    expect(table).toEqual({ cards: '.c', other: 'x' });
  });

  it('ignores unknown names and invalid selectors', async () => {
    await fakeBrowser.storage.local.set({
      hc_remote: { at: Date.now(), data: { twitch: { card: '[[[', unknown: 'div', notice: 'li.n' } } },
    });
    const table: Record<string, string> = { card: 'default', notice: 'old' };
    await applyRemote('twitch', table);
    expect(table).toEqual({ card: 'default', notice: 'li.n' });
  });
});
