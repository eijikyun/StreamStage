export type PlanId = 'none' | 'free' | 'trial' | 'pro' | 'founder';

/**
 * New sign-ups get the free plan only while this is true. For now it is closed:
 * existing accounts keep their plan; new accounts can sign in (and be mods in other
 * people's rooms) but have no plan, so they can't create rooms until paid plans open.
 */
export const FREE_PLAN_OPEN = false;

/** Plan given to an account created now. */
export function signupPlan(): PlanId {
  return FREE_PLAN_OPEN ? 'free' : 'none';
}

export interface PlanLimits {
  id: PlanId;
  label: string;
  priceMonthlyUsd: number;
  priceYearlyUsd: number;
  maxRooms: number;
  maxConcurrentMods: number;
  maxFileBytes: number;
  maxRoomStorageBytes: number;
  mediaRetentionHours: number; // 0 = permanent library allowed
  allowModsLive: boolean;
  allowPermanentLibrary: boolean;
  allowVideoUploads: boolean;
  allowAudioUploads: boolean;
  allowDiscordIntegration: boolean;
}

function parseEmailCsv(csv?: string): string[] {
  return (csv ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Designated accounts come ONLY from Cloudflare secrets, never from source code (the repo is public):
 *   - FOUNDER_EMAILS: comma-separated, full unlimited access + "Fundador" role
 *   - VIP_EMAILS:     comma-separated, complimentary Pro access
 * Set them with `npx wrangler secret put FOUNDER_EMAILS` / `npx wrangler secret put VIP_EMAILS`.
 */
export function resolveDesignatedPlan(email: string, founderCsv?: string, vipCsv?: string): PlanId | null {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  if (parseEmailCsv(founderCsv).includes(normalized)) return 'founder';
  if (parseEmailCsv(vipCsv).includes(normalized)) return 'pro';
  return null;
}

/**
 * Single source of truth for plan quotas and monetization tiers.
 * Free is intentionally lean (images/GIFs/text only, 1 mod, 2 MB max, 15 MB FIFO)
 * so infrastructure costs stay near $0 and Pro delivers clear, immediate value.
 */
export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  none: {
    id: 'none',
    label: 'Sin plan',
    priceMonthlyUsd: 0,
    priceYearlyUsd: 0,
    maxRooms: 0, // Can sign in and moderate other rooms, but can't own rooms
    maxConcurrentMods: 0,
    maxFileBytes: 0,
    maxRoomStorageBytes: 0,
    mediaRetentionHours: 6,
    allowModsLive: false,
    allowPermanentLibrary: false,
    allowVideoUploads: false,
    allowAudioUploads: false,
    allowDiscordIntegration: false,
  },
  free: {
    id: 'free',
    label: 'Gratis',
    priceMonthlyUsd: 0,
    priceYearlyUsd: 0,
    maxRooms: 1,
    maxConcurrentMods: 1,
    maxFileBytes: 2 * 1024 * 1024, // 2 MB max (compressed WebP / GIFs)
    maxRoomStorageBytes: 15 * 1024 * 1024, // 15 MB rolling FIFO cap
    mediaRetentionHours: 6,
    allowModsLive: false, // Tray mode only on Free
    allowPermanentLibrary: false,
    allowVideoUploads: false, // Videos & audio are Pro features
    allowAudioUploads: false,
    allowDiscordIntegration: false,
  },
  trial: {
    id: 'trial',
    label: 'Prueba Pro (7 días)',
    priceMonthlyUsd: 0,
    priceYearlyUsd: 0,
    maxRooms: 2,
    maxConcurrentMods: 5,
    maxFileBytes: 8 * 1024 * 1024,
    maxRoomStorageBytes: 80 * 1024 * 1024,
    mediaRetentionHours: 24,
    allowModsLive: true,
    allowPermanentLibrary: false, // Prevents trial abuse of permanent storage
    allowVideoUploads: true,
    allowAudioUploads: true,
    allowDiscordIntegration: true,
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    priceMonthlyUsd: 6,
    priceYearlyUsd: 59,
    maxRooms: 5,
    maxConcurrentMods: 15,
    maxFileBytes: 20 * 1024 * 1024, // 20 MB (R2, or 1 MB pieces in the room SQLite)
    maxRoomStorageBytes: 1024 * 1024 * 1024, // 1 GB per room
    mediaRetentionHours: 0, // Permanent library supported
    allowModsLive: true,
    allowPermanentLibrary: true,
    allowVideoUploads: true,
    allowAudioUploads: true,
    allowDiscordIntegration: true,
  },
  founder: {
    id: 'founder',
    label: 'Fundador',
    priceMonthlyUsd: 0,
    priceYearlyUsd: 0,
    maxRooms: 25,
    maxConcurrentMods: 50,
    maxFileBytes: 20 * 1024 * 1024,
    maxRoomStorageBytes: 2 * 1024 * 1024 * 1024,
    mediaRetentionHours: 0,
    allowModsLive: true,
    allowPermanentLibrary: true,
    allowVideoUploads: true,
    allowAudioUploads: true,
    allowDiscordIntegration: true,
  },
};

export function getPlanLimits(plan: PlanId = 'free'): PlanLimits {
  return PLAN_LIMITS[plan] ?? PLAN_LIMITS.free;
}
