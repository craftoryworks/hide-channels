import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { startEngine } from '../content/engine';
import { applyRemote } from '../core/remote';
import { S, twitch } from '../platforms/twitch/adapter';

export default defineContentScript({
  // Main and mobile site only: dashboard., dev., help., clips., player. have nothing to hide.
  matches: ['https://www.twitch.tv/*', 'https://twitch.tv/*', 'https://m.twitch.tv/*'],
  excludeMatches: ['https://www.twitch.tv/popout/*'],
  runAt: 'document_start',
  async main(ctx) {
    await applyRemote('twitch', S);
    browser.runtime.sendMessage({ type: 'remote' }).catch(() => {});
    startEngine(twitch, ctx);
  },
});
