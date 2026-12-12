import type { Env } from '../types';

export const SESSION_COOKIE = 'ss_session';
export const OAUTH_COOKIE = 'ss_oauth_tmp';

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function getSigningKey(env: Env): Promise<CryptoKey | null> {
  const rawSecret = env.SESSION_SECRET;
  if (!rawSecret || rawSecret.length < 16) return null;
  const enc = new TextEncoder().encode(rawSecret);
  return crypto.subtle.importKey('raw', enc, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function signSessionToken(payload: { uid: string; exp: number }, env: Env): Promise<string> {
  const key = await getSigningKey(env);
  if (!key) throw new Error('SESSION_SECRET not configured');
  const data = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
  return `${data}.${base64UrlEncode(sig)}`;
}

export async function verifySessionToken(token: string, env: Env): Promise<{ uid: string; exp: number } | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sigStr] = parts;
  try {
    const key = await getSigningKey(env);
    if (!key) return null;
    const sig = base64UrlDecode(sigStr);
    const ok = await crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(data));
    if (!ok) return null;
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlDecode(data))) as { uid: string; exp: number };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get('cookie') || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      // Malformed %-encoding (e.g. "%E0"): ignore this cookie instead of failing the whole request
    }
  }
  return out;
}

export async function getSessionUserId(request: Request, env: Env): Promise<string | null> {
  const cookies = parseCookies(request);
  const raw = cookies[SESSION_COOKIE];
  if (!raw) return null;
  const verified = await verifySessionToken(raw, env);
  return verified?.uid ?? null;
}

export function buildCookie(name: string, value: string, maxAgeSec: number, isHttps: boolean): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const verifier = base64UrlEncode(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return { verifier, challenge: base64UrlEncode(digest) };
}
