/** Coin rules and family-day helpers. Keep all tuning constants here. */

export const STARTING_COINS = 1000;
export const MAX_COINS_PER_DAY = 100;
export const GAME_COINS_PER_DAY = 100;

export const MIN_ITEM_PRICE = 0;
export const MAX_ITEM_PRICE = 1000;
export const MAX_ITEM_NAME_LENGTH = 64;
export const MAX_ITEM_ID_LENGTH = 64;

export interface TimeZoneEnv {
  FAMILY_TIME_ZONE?: string;
}

/** Resolves the family's IANA time zone, falling back to UTC if missing or invalid. */
export function resolveTimeZone(env: TimeZoneEnv): string {
  const candidate = env.FAMILY_TIME_ZONE?.trim();
  if (!candidate) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

/** Formats a millisecond timestamp as YYYY-MM-DD in the family's time zone. */
export function getDayKey(nowMs: number, env: TimeZoneEnv): string {
  const timeZone = resolveTimeZone(env);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(nowMs));

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}
