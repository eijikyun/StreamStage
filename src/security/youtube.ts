/**
 * YouTube links: nothing is downloaded or stored. OBS plays the video with YouTube's
 * own embedded player (youtube-nocookie.com) and the room only keeps the video id
 * plus the play/pause state.
 */

export const YOUTUBE_FRAME_ORIGIN = 'https://www.youtube-nocookie.com';
export const YOUTUBE_THUMB_ORIGIN = 'https://i.ytimg.com';

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtube-nocookie.com',
]);

/** "90", "90s", "1m30s", "1h2m3s" -> seconds */
function parseStart(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Math.min(Number(raw), 86400);
  const m = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m) return 0;
  return Math.min(Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0), 86400);
}

export function parseYouTubeLink(input: string): { id: string; start: number } | null {
  const raw = String(input || '').trim();
  if (raw.length > 600) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;

  let id = '';
  const parts = u.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be') {
    id = parts[0] || '';
  } else if (u.pathname === '/watch') {
    id = u.searchParams.get('v') || '';
  } else if (['shorts', 'live', 'embed', 'v'].includes(parts[0] || '')) {
    id = parts[1] || '';
  }
  if (!ID_RE.test(id)) return null;
  return { id, start: parseStart(u.searchParams.get('t') || u.searchParams.get('start')) };
}

export function isYouTubeId(id: unknown): id is string {
  return typeof id === 'string' && ID_RE.test(id);
}

/** Video title from YouTube's public oEmbed (optional; null if it fails or is slow) */
export async function fetchYouTubeTitle(id: string): Promise<string | null> {
  try {
    const target = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
    const res = await fetch(target, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: unknown };
    if (typeof data.title !== 'string') return null;
    return data.title.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100) || null;
  } catch {
    return null;
  }
}
