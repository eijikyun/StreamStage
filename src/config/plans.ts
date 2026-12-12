export type PlanId = 'free' | 'trial' | 'pro';

export interface PlanLimits {
  id: PlanId;
  label: string;
  priceMonthlyUsd: number;
  maxRooms: number;
  maxConcurrentMods: number;
  maxFileBytes: number;
  maxRoomStorageBytes: number;
  mediaRetentionHours: number; // 0 = permanent library allowed
  allowPermanentLibrary: boolean;
  allowVideoUploads: boolean;
  allowDiscordIntegration: boolean;
}

/**
 * Single source of truth for plan quotas and monetization tiers.
 * Adjust limits here and every route/room enforces them automatically.
 */
export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  free: {
    id: 'free',
    label: 'Gratis',
    priceMonthlyUsd: 0,
    maxRooms: 1,
    maxConcurrentMods: 2,
    maxFileBytes: 4 * 1024 * 1024, // 4 MB (images, GIFs, short clips)
    maxRoomStorageBytes: 40 * 1024 * 1024, // 40 MB FIFO rolling cap
    mediaRetentionHours: 24,
    allowPermanentLibrary: false,
    allowVideoUploads: true,
    allowDiscordIntegration: false,
  },
  trial: {
    id: 'trial',
    label: 'Prueba Pro (7 días)',
    priceMonthlyUsd: 0,
    maxRooms: 2,
    maxConcurrentMods: 5,
    maxFileBytes: 12 * 1024 * 1024, // 12 MB
    maxRoomStorageBytes: 150 * 1024 * 1024, // 150 MB rolling cap
    mediaRetentionHours: 24,
    allowPermanentLibrary: false, // Prevents trial abuse of permanent storage
    allowVideoUploads: true,
    allowDiscordIntegration: true,
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    priceMonthlyUsd: 6,
    maxRooms: 10,
    maxConcurrentMods: 25,
    maxFileBytes: 20 * 1024 * 1024, // 20 MB with R2
    maxRoomStorageBytes: 1024 * 1024 * 1024, // 1 GB per room
    mediaRetentionHours: 0, // Permanent library supported
    allowPermanentLibrary: true,
    allowVideoUploads: true,
    allowDiscordIntegration: true,
  },
};

export function getPlanLimits(plan: PlanId = 'free'): PlanLimits {
  return PLAN_LIMITS[plan] ?? PLAN_LIMITS.free;
}
