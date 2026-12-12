/**
 * GIFs by link (like Discord): the tray/stage load the GIF straight from Tenor, Giphy or Imgur,
 * so nothing is stored. Only these hosts are accepted, over https, and the same list is
 * allowed in the pages' Content-Security-Policy (img-src).
 */

/** Hosts that serve the GIF file itself. */
const MEDIA_HOST_PATTERNS: RegExp[] = [
  /^media\d?\.tenor\.com$/,
  /^c\.tenor\.com$/,
  /^media\d?\.giphy\.com$/,
  /^i\.giphy\.com$/,
  /^i\.imgur\.com$/,
];

/** For img-src in the Content-Security-Policy. */
export const GIF_CSP_SOURCES = 'https://*.tenor.com https://*.giphy.com https://i.imgur.com';

const MAX_URL_LENGTH = 600;

function parseHttps(input: string): URL | null {
  const raw = input.trim();
  if (!raw || raw.length > MAX_URL_LENGTH) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return url;
  } catch {
    return null;
  }
}

/** A direct GIF file on an allowed host, or null. */
export function validGifMediaUrl(input: string): string | null {
  const url = parseHttps(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  if (!MEDIA_HOST_PATTERNS.some((p) => p.test(host))) return null;
  // Imgur "gifv" pages: the .gif file sits at the same path
  if (host === 'i.imgur.com' && url.pathname.endsWith('.gifv')) {
    url.pathname = url.pathname.slice(0, -1);
  }
  if (!/\.(gif|webp)$/i.test(url.pathname)) return null;
  url.hash = '';
  return url.toString();
}

/** Whether the text looks like a GIF link we can resolve (used to treat pasted links as GIFs). */
export function looksLikeGifLink(input: string): boolean {
  const url = parseHttps(input);
  if (!url) return false;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  return (
    validGifMediaUrl(input) !== null ||
    host === 'tenor.com' ||
    host === 'giphy.com' ||
    host === 'imgur.com' ||
    host === 'i.imgur.com'
  );
}

function extractMeta(html: string, prop: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`,
    'i'
  );
  const m = html.match(re);
  return m ? (m[1] || m[2] || '').replace(/&amp;/g, '&') : null;
}

/**
 * Turns a link (direct file, or a Tenor/Giphy page) into a direct GIF URL on an allowed host.
 * Only tenor.com pages are fetched, and only to read their og:image tag.
 */
export async function resolveGifLink(input: string): Promise<string | null> {
  const direct = validGifMediaUrl(input);
  if (direct) return direct;

  const url = parseHttps(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');

  // giphy.com/gifs/some-name-ID  ·  giphy.com/embed/ID  ->  media.giphy.com/media/ID/giphy.gif
  if (host === 'giphy.com') {
    const m = url.pathname.match(/^\/(?:gifs|embed|stickers)\/(?:[\w-]*-)?([A-Za-z0-9]{6,40})\/?$/);
    return m ? `https://media.giphy.com/media/${m[1]}/giphy.gif` : null;
  }

  // imgur.com/ID  ->  i.imgur.com/ID.gif (albums and galleries are not supported)
  if (host === 'imgur.com') {
    const m = url.pathname.match(/^\/([A-Za-z0-9]{5,10})\/?$/);
    return m ? `https://i.imgur.com/${m[1]}.gif` : null;
  }

  // tenor.com/view/...  ->  read the page's og:image
  if (host === 'tenor.com' && /^\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?view\//.test(url.pathname)) {
    try {
      const res = await fetch(`https://tenor.com${url.pathname}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; StreamTrayBot/1.0)', Accept: 'text/html' },
        redirect: 'follow',
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      const finalHost = new URL(res.url).hostname.toLowerCase().replace(/^www\./, '');
      if (finalHost !== 'tenor.com') return null;
      const html = (await res.text()).slice(0, 300_000);
      const og = extractMeta(html, 'og:image') || extractMeta(html, 'twitter:image');
      return og ? validGifMediaUrl(og) : null;
    } catch {
      return null;
    }
  }

  return null;
}
