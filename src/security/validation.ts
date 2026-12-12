import type { MediaKind } from '../types';

export const ALLOWED_MIME: Record<string, { ext: string; kind: MediaKind }> = {
  'image/png': { ext: 'png', kind: 'image' },
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' },
  'audio/mpeg': { ext: 'mp3', kind: 'audio' },
  'audio/ogg': { ext: 'ogg', kind: 'audio' },
  'audio/wav': { ext: 'wav', kind: 'audio' },
};

export function generateToken(bytes = 24): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomRoomId(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = 'live-';
  for (const b of bytes) out += chars[b % chars.length];
  return out;
}

export function securityHeaders(): HeadersInit {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
}

export function sanitizeHexColor(value: string | undefined, fallback: string, allowTransparent = false): string {
  if (allowTransparent && value === 'transparent') return 'transparent';
  if (value && /^#[0-9a-f]{3,8}$/i.test(value)) return value;
  return fallback;
}

export function validateMediaKey(key: string): { roomId: string } | null {
  const match = key.match(/^rooms\/([a-z0-9-]+)\/[a-z0-9-]+\.[a-z0-9]+$/i);
  if (!match) return null;
  return { roomId: match[1] };
}
