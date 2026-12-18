// The link a share page's Open in Antidraw goes to (@antidraw/share-page), and
// the app is opened with (main/main.ts): antidraw://s/<slug>, after the page's
// own address, antidraw.com/s/<slug>. It names a published site and nothing
// more: the app asks its own server what's there, so a link can't point it
// anywhere else.

// A slug is one DNS label (@antidraw/server's lib/slug.ts).
const LINK_RE = /^antidraw:\/\/s\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\/?$/;

export const openLink = (slug: string) => `antidraw://s/${slug}`;

/** The slug an Open in Antidraw link names; null for anything else the app is opened with. */
export const slugFromOpenLink = (link: string): string | null => LINK_RE.exec(link)?.[1] ?? null;
