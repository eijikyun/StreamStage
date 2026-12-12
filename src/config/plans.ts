export type PlanId = 'free' | 'trial' | 'pro' | 'founder';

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

/**
 * Founder accounts (full unlimited access + "Fundador" role).
 */
export const FOUNDER_EMAILS: readonly string[] = [
  'earboledagiraldo@gmail.com',
];

/**
 * Manually designated VIP / Premium accounts (complimentary Pro access).
 * Add any friend or partner email here in lowercase.
 */
export const VIP_PRO_EMAILS: readonly string[] = [
  'bday5286@gmail.com',
];

export function resolveDesignatedPlan(email: string, extraVipCsv?: string): PlanId | null {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  if (FOUNDER_EMAILS.includes(normalized)) return 'founder';
  if (VIP_PRO_EMAILS.includes(normalized)) return 'pro';
  if (extraVipCsv) {
    const dynamicList = extraVipCsv
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    if (dynamicList.includes(normalized)) return 'pro';
  }
  return null;
}

/**
 * Single source of truth for plan quotas and monetization tiers.
 * Free is intentionally lean (images/GIFs/text only, 1 mod, 2 MB max, 15 MB FIFO)
 * so infrastructure costs stay near $0 and Pro delivers clear, immediate value.
 */
export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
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
    maxFileBytes: 20 * 1024 * 1024, // 20 MB with R2 (4 MB in SQLite base mode)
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
