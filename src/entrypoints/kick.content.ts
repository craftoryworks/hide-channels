import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { startEngine } from '../content/engine';
import { applyRemote } from '../core/remote';
import { kick, S } from '../platforms/kick/adapter';

export default defineContentScript({
  // Only the main site: dashboard. and player. have nothing to hide.
  matches: ['https://kick.com/*', 'https://www.kick.com/*'],
  runAt: 'document_start',
  async main(ctx) {
    await applyRemote('kick', S);
    browser.runtime.sendMessage({ type: 'remote' }).catch(() => {});
    startEngine(kick, ctx);
  },
});
