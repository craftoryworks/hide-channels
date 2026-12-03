import type { Adapter, Carousel, ChannelPage, Item, Section } from '../../content/types';
import type { CategoryRef } from '../../core/data';
import type { SectionId } from '../../core/types';
import { categoryFromHref, loginFromHref } from './urls';

/**
 * Selectors that Twitch changes most often. Defaults live here; a newer set can arrive from the
 * remote file (see core/remote.ts) without a new release. Keys are part of that file's format.
 */
export const S = {
  /** Containers of stream / video / clip / category cards. */
  card: [
    'div[data-test-selector="shelf-card-selector"]',
    'div[data-target][style^="order:"]',
    '[data-a-target^="video-tower-card-"]',
    '[data-a-target^="clips-card-"]',
    '[data-a-target^="live-game-card-"]',
  ].join(','),
  searchResult: '[data-a-target^="search-result-"]',
  previewChannelLink: 'a[data-a-target="preview-card-channel-link"][href]',
  previewImageLink: 'a[data-a-target="preview-card-image-link"][href]',
  previewName: '[data-a-target="preview-card-channel-link"] p[title]',
  previewGameLink: 'a[data-a-target="preview-card-game-link"]',
  boxArtLink: 'a[data-a-target="tw-box-art-card-link"][href]',
  sideNav: '[data-test-selector="side-nav"]',
  sideNavLink: 'a.side-nav-card__link[href], a.side-nav-card[href]',
  sideNavTitle: '[data-a-target="side-nav-title"]',
  sideNavGroup: '[data-a-target="side-nav-bar"] [role="group"]',
  sideNavMeta: '[data-a-target="side-nav-card-metadata"] p[title]:not([data-a-target="side-nav-title"])',
  recommendedLink: 'a[data-a-id^="recommended-channel-"]',
  similarLink: 'a[data-a-id^="similarity-channel-"]',
  followedLink: 'a[data-a-id^="followed-channel-"]',
  sideNavHeader: '[data-a-target="side-nav-header-expanded"]',
  showMore: '[data-a-target="side-nav-show-more-button"]',
  notice: '[data-test-selector="persistent-notification"]',
  noticeLink: 'a[data-test-selector="persistent-notification__click"]',
  toasts: '[data-a-target="onsite-notifications-toast-manager"]',
  searchTray: '#search-tray__container [role="row"]',
  carousel: '[data-a-target="front-page-carousel"]',
  carouselSlide: '[data-a-target^="featured-item-index-"]',
  carouselName: '[data-a-target="carousel-display-name"]',
  carouselNext: '[data-a-target="featured-item-right-button"]',
  channelActions: '[data-target="channel-header-right"]',
  gameLink: 'a[data-a-target="stream-game-link"]',
};

const txt = (e: Element | null | undefined) => e?.textContent?.trim() || undefined;
/** First element matching the first selector that matches anything (priority order, not DOM order). */
const first = (root: ParentNode, ...sels: string[]) => {
  for (const s of sels) {
    const e = root.querySelector(s);
    if (e) return e;
  }
  return null;
};

/** Climb from an <article> while the ancestor still holds only this one card. */
function articleContainer(a: Element): HTMLElement | null {
  const art = a.closest('article');
  if (!art) return null;
  let cur: HTMLElement = art;
  for (let i = 0; i < 3; i++) {
    const p = cur.parentElement;
    if (!p || p.getElementsByTagName('article')[1]) break; // [1] stops at the 2nd article
    cur = p;
  }
  return cur;
}

function categoryIn(root: Element): CategoryRef | undefined {
  const a =
    root.querySelector<HTMLAnchorElement>(S.previewGameLink) ||
    root.querySelector<HTMLAnchorElement>('a[href*="/directory/category/"]');
  const slug = categoryFromHref(a?.getAttribute('href'));
  if (!slug) return;
  return { slug, name: txt(a) };
}

function streamCards(doc: Document, out: Map<HTMLElement, Item>) {
  const anchors = doc.querySelectorAll<HTMLAnchorElement>(`${S.previewChannelLink}, ${S.previewImageLink}`);
  for (const a of anchors) {
    if (a.closest(S.searchResult) || a.closest(S.sideNav)) continue;
    const box = (a.closest<HTMLElement>(S.card) || articleContainer(a)) as HTMLElement | null;
    if (!box || out.has(box)) continue;
    const login =
      loginFromHref(box.querySelector(S.previewChannelLink)?.getAttribute('href')) ||
      loginFromHref(box.querySelector(S.previewImageLink)?.getAttribute('href'));
    if (!login) continue;
    // p[title] holds the bare name; the outer element's text also includes badges ("Zweryfikowane").
    const displayName = box.querySelector(S.previewName)?.getAttribute('title') || undefined;
    out.set(box, { el: box, kind: 'tile', login, displayName, category: categoryIn(box) });
  }
}

/** m.twitch.tv: each stream is an <article> with links /login, /login/home and the category. */
function mobileCards(doc: Document, out: Map<HTMLElement, Item>) {
  if (doc.location?.hostname !== 'm.twitch.tv') return;
  for (const art of doc.querySelectorAll<HTMLElement>('article')) {
    const home = art.querySelector('a[href$="/home"]');
    const login = loginFromHref(home?.getAttribute('href'));
    if (!login) continue;
    let box = art;
    while (box.parentElement && box.parentElement !== doc.body && box.parentElement.childElementCount === 1)
      box = box.parentElement;
    if (out.has(box)) continue;
    // "Display Name (login)" when the two differ
    const name = txt(home)?.replace(new RegExp(`\\s*\\(${login}\\)$`, 'i'), '');
    out.set(box, { el: box, kind: 'tile', login, displayName: name, category: categoryIn(art) });
  }
}

function categoryTiles(doc: Document, out: Map<HTMLElement, Item>) {
  for (const a of doc.querySelectorAll<HTMLAnchorElement>(S.boxArtLink)) {
    if (a.closest(S.searchResult)) continue;
    const slug = categoryFromHref(a.getAttribute('href'));
    if (!slug) continue;
    const box = a.closest<HTMLElement>(S.card) || a.parentElement;
    if (!box || out.has(box)) continue;
    const name =
      box.querySelector('h2[title]')?.getAttribute('title') || a.getAttribute('aria-label') || undefined;
    out.set(box, { el: box, kind: 'tile', isCategory: true, category: { slug, name } });
  }
}

function sidebar(doc: Document, out: Map<HTMLElement, Item>) {
  const nav = doc.querySelector(S.sideNav);
  if (!nav) return;
  const collapsed = nav.getAttribute('data-a-target') === 'side-nav-bar-collapsed';
  for (const a of nav.querySelectorAll<HTMLAnchorElement>(S.sideNavLink)) {
    const box = a.closest<HTMLElement>('.tw-transition') || a.closest<HTMLElement>('.side-nav-card') || a;
    if (out.has(box)) continue;
    const href = a.getAttribute('href');
    const kind = collapsed ? 'mini' : 'row';
    const name = a.querySelector(S.sideNavTitle)?.getAttribute('title') || undefined;
    const slug = categoryFromHref(href);
    if (slug) {
      out.set(box, { el: box, kind, isCategory: true, category: { slug, name } });
      continue;
    }
    const login = loginFromHref(href);
    if (!login) continue;
    const cat = a.querySelector(S.sideNavMeta)?.getAttribute('title');
    out.set(box, {
      el: box,
      kind,
      login,
      displayName: name || a.querySelector('img[alt]')?.getAttribute('alt') || undefined,
      category: cat ? { name: cat } : undefined,
    });
  }
}

/** Channel of a notification link: only links to the channel itself, never blog or help pages. */
function noticeLogin(a: Element | null): string | undefined {
  const href = a?.getAttribute('href');
  if (!href) return;
  try {
    if (!/^(www\.|m\.)?twitch\.tv$/.test(new URL(href, 'https://www.twitch.tv').hostname)) return;
  } catch {
    return;
  }
  return loginFromHref(href);
}

/** "X is live" notifications: the bell list and the pop-up toasts. */
function notices(doc: Document, out: Map<HTMLElement, Item>) {
  for (const box of doc.querySelectorAll<HTMLElement>(S.notice)) {
    const login = noticeLogin(box.querySelector(S.noticeLink));
    if (login) out.set(box, { el: box, kind: 'notice', login });
  }
  const toasts = doc.querySelector(S.toasts);
  for (const a of toasts?.querySelectorAll('a[href]') ?? []) {
    let box = a as HTMLElement;
    while (box.parentElement && box.parentElement !== toasts) box = box.parentElement;
    const login = noticeLogin(a);
    if (login && !out.has(box)) out.set(box, { el: box, kind: 'notice', login });
  }
}

function search(doc: Document, out: Map<HTMLElement, Item>) {
  for (const row of doc.querySelectorAll<HTMLElement>(S.searchTray)) {
    const a = row.querySelector('a[data-tray-item][href]');
    const href = a?.getAttribute('href');
    const label = a?.getAttribute('aria-label')?.replace(/\s+[--]\s+[^--]+$/, '');
    const slug = categoryFromHref(href);
    if (slug) out.set(row, { el: row, kind: 'search', isCategory: true, category: { slug, name: label } });
    else {
      const login = loginFromHref(href);
      if (login) out.set(row, { el: row, kind: 'search', login });
    }
  }
  for (const box of doc.querySelectorAll<HTMLElement>(S.searchResult)) {
    const tgt = box.getAttribute('data-a-target') || '';
    if (tgt.includes('__') || tgt.startsWith('search-results__')) continue;
    if (tgt === 'search-result-category') {
      const a = box.querySelector('a[href*="/directory/category/"]');
      const slug = categoryFromHref(a?.getAttribute('href'));
      if (slug) out.set(box, { el: box, kind: 'search', isCategory: true, category: { slug, name: txt(a) } });
      continue;
    }
    let login: string | undefined;
    for (const a of box.querySelectorAll('a[href]')) {
      login = loginFromHref(a.getAttribute('href'));
      if (login) break;
    }
    if (login) out.set(box, { el: box, kind: 'search', login, category: categoryIn(box) });
  }
}

export const twitch: Adapter = {
  noise: ['.chat-scrollable-area__message-container', '.chat-list--default'],
  player: ['[data-a-target="video-player"]'],
  platform: 'twitch',

  items(doc) {
    const out = new Map<HTMLElement, Item>();
    notices(doc, out);
    sidebar(doc, out);
    search(doc, out);
    streamCards(doc, out);
    mobileCards(doc, out);
    categoryTiles(doc, out);
    return [...out.values()];
  },

  sections(doc) {
    const res: Section[] = [];
    for (const g of doc.querySelectorAll<HTMLElement>(S.sideNavGroup)) {
      const id: SectionId | undefined = g.querySelector(S.recommendedLink)
        ? 'sidebarChannels'
        : g.querySelector(S.similarLink)
          ? 'sidebarSimilar'
          : !g.querySelector(S.followedLink) &&
              g.querySelector('a.side-nav-card__link[href^="/directory/category/"]')
            ? 'sidebarCategories'
            : undefined;
      if (!id) continue;
      res.push({
        id,
        el: g,
        header: g.querySelector<HTMLElement>(S.sideNavHeader),
      });
    }
    return res;
  },

  carousel(doc): Carousel | undefined {
    const el = doc.querySelector<HTMLElement>(S.carousel);
    const slide = el?.querySelector<HTMLElement>(S.carouselSlide);
    if (!el || !slide) return;
    let login: string | undefined;
    for (const a of slide.querySelectorAll('a[href]')) {
      login = loginFromHref(a.getAttribute('href'));
      if (login) break;
    }
    const ghosts: Carousel['ghosts'] = [];
    for (const g of el.querySelectorAll<HTMLElement>('.featured-content-carousel__item-container')) {
      if (g === slide) continue;
      const m = g
        .querySelector('img')
        ?.getAttribute('src')
        ?.match(/live_user_([a-z0-9_]+)-/i);
      if (m?.[1]) ghosts.push({ el: g, login: m[1].toLowerCase() });
    }
    return {
      el,
      slide,
      login,
      displayName: txt(el.querySelector(S.carouselName)),
      category: categoryIn(slide),
      next: () => el.querySelector<HTMLElement>(S.carouselNext)?.click(),
      ghosts,
    };
  },

  followed(doc) {
    const g = doc
      .querySelector(`[data-a-target="side-nav-bar"] ${S.followedLink}`)
      ?.closest<HTMLElement>('[role="group"]');
    if (!g) return;
    return { el: g, more: g.querySelector<HTMLElement>(S.showMore) };
  },

  channelPage(doc): ChannelPage | undefined {
    const actions = doc.querySelector<HTMLElement>(S.channelActions);
    if (!actions) return;
    const login = loginFromHref(doc.location.pathname);
    if (!login) return;
    const h1 = first(doc, '#live-channel-stream-information h1', '.metadata-layout__support h1', 'h1');
    const link = doc.querySelector<HTMLElement>(S.gameLink);
    const slug = categoryFromHref(link?.getAttribute('href'));
    return {
      login,
      displayName: txt(h1),
      actions,
      categoryLink: slug ? link : null,
      category: slug ? { slug, name: txt(link) } : undefined,
    };
  },

  pageCategory(doc) {
    const slug = categoryFromHref(doc.location.pathname);
    if (!slug) return;
    return { slug, name: txt(doc.querySelector('h1')) };
  },
};
