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

export interface SessionPayload {
  uid: string;
  /** Server-side session id: logout deletes it, so a stolen cookie stops working. */
  sid: string;
  exp: number;
}

export async function signSessionToken(payload: SessionPayload, env: Env): Promise<string> {
  const key = await getSigningKey(env);
  if (!key) throw new Error('SESSION_SECRET not configured');
  const data = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
  return `${data}.${base64UrlEncode(sig)}`;
}

export async function verifySessionToken(token: string, env: Env): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sigStr] = parts;
  try {
    const key = await getSigningKey(env);
    if (!key) return null;
    const sig = base64UrlDecode(sigStr);
    const ok = await crypto.subtle.verify('HMAC', key, sig, new TextEncoder().encode(data));
    if (!ok) return null;
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlDecode(data))) as SessionPayload;
    // Tokens without a server-side session id (issued before revocation existed) are no longer accepted
    if (!parsed.uid || !parsed.sid || !parsed.exp || parsed.exp < Date.now()) return null;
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

function registry(env: Env) {
  return env.ACCOUNT_REGISTRY.get(env.ACCOUNT_REGISTRY.idFromName('global-registry'));
}

/** Signed session from the cookie, without checking whether it was revoked. */
export async function readSessionToken(request: Request, env: Env): Promise<SessionPayload | null> {
  const raw = parseCookies(request)[SESSION_COOKIE];
  if (!raw) return null;
  return verifySessionToken(raw, env);
}

/** Creates a server-side session and returns the signed cookie value. */
export async function createSession(uid: string, maxAgeMs: number, env: Env): Promise<string> {
  const exp = Date.now() + maxAgeMs;
  const res = await registry(env).fetch('https://registry/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: uid, expiresAt: exp }),
  });
  if (!res.ok) throw new Error('Could not create session');
  const { sid } = (await res.json()) as { sid: string };
  return signSessionToken({ uid, sid, exp }, env);
}

/** Deletes the server-side session behind this request's cookie (logout). */
export async function revokeSession(request: Request, env: Env): Promise<void> {
  const s = await readSessionToken(request, env);
  if (!s) return;
  await registry(env).fetch(`https://registry/sessions/${encodeURIComponent(s.sid)}`, { method: 'DELETE' });
}

// One lookup per request even if several handlers ask
const sessionCache = new WeakMap<Request, Promise<string | null>>();

export function getSessionUserId(request: Request, env: Env): Promise<string | null> {
  let p = sessionCache.get(request);
  if (!p) {
    p = (async () => {
      const s = await readSessionToken(request, env);
      if (!s) return null;
      // Signed is not enough: the session must still exist (logout deletes it)
      const res = await registry(env).fetch(
        `https://registry/sessions/${encodeURIComponent(s.sid)}?uid=${encodeURIComponent(s.uid)}`
      );
      return res.ok ? s.uid : null;
    })().catch(() => null);
    sessionCache.set(request, p);
  }
  return p;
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
