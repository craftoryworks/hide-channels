import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { refreshRemote } from '../core/remote';
import { update } from '../core/store';

export default defineBackground(() => {
  browser.runtime.onStartup.addListener(() => refreshRemote());
  browser.runtime.onInstalled.addListener(({ reason }) => {
    refreshRemote();
    // First-use date for the rating prompt. After an update: the oldest entry is the best guess.
    update((d) => {
      if (d.settings.since) return;
      const added = [...Object.values(d.channels), ...Object.values(d.categories)].map((e) => e.addedAt);
      d.settings.since = Math.min(Date.now(), ...added);
    }).catch(() => {});
    if (reason === 'install') browser.tabs.create({ url: browser.runtime.getURL('/options.html?welcome') });
  });
  browser.runtime.onMessage.addListener((msg: unknown, sender) => {
    if (sender.id !== browser.runtime.id) return;
    const m = msg as { type?: string; hash?: string };
    // Content scripts ping on page load, so long browser sessions also get regular refreshes.
    if (m?.type === 'remote') {
      refreshRemote();
      return;
    }
    if (m?.type !== 'openOptions') return;
    const hash = m.hash && /^[a-z]+$/.test(m.hash) ? `#${m.hash}` : '';
    browser.tabs.create({ url: browser.runtime.getURL(`/options.html${hash}`) });
  });
});
