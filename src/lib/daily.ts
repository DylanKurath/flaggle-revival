import type { FlagEntry } from '../types';

const STORAGE_KEY = 'flaggle-revival:daily-v1';
const EPOCH_UTC_MS = Date.UTC(2026, 0, 1); // 2026-01-01

export type RoundStatus = 'playing' | 'won' | 'gave_up';

export interface SavedDailyState {
  dateKey: string;
  targetCode: string;
  /** Guessed flag codes in chronological order (oldest first: #1, #2, ...) */
  guessCodes: string[];
  status: RoundStatus;
  /** IDs of hints the user explicitly clicked to reveal */
  revealedHintIds?: string[];
}

/**
 * Local calendar date key in YYYY-MM-DD format so the daily flag resets at
 * local midnight and every visitor on that calendar day gets the same flag.
 */
export function getTodayDateKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDayIndex(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utcMs = Date.UTC(y, m - 1, d);
  return Math.floor((utcMs - EPOCH_UTC_MS) / 86_400_000);
}

/** Deterministic Mulberry32 PRNG */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically selects a daily flag for the given YYYY-MM-DD dateKey.
 * Shuffles all flags per full cycle so every flag appears once before repeating.
 */
export function getDailyFlag(
  allFlags: FlagEntry[],
  dateKey: string = getTodayDateKey()
): { flag: FlagEntry; dateKey: string; dayIndex: number } {
  const sorted = [...allFlags].sort((a, b) => a.code.localeCompare(b.code));
  const count = sorted.length;
  const dayIndex = getDayIndex(dateKey);

  const cycle = Math.floor(dayIndex / count);
  const offset = ((dayIndex % count) + count) % count;

  // Deterministic Fisher-Yates shuffle for this cycle
  const rng = mulberry32(0x51a9c3e7 ^ Math.imul(cycle + 1, 2654435761));
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
  }

  return {
    flag: sorted[offset],
    dateKey,
    dayIndex,
  };
}

export function loadSavedDailyState(
  dateKey: string,
  expectedTargetCode: string
): SavedDailyState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedDailyState>;
    if (
      parsed.dateKey !== dateKey ||
      parsed.targetCode !== expectedTargetCode ||
      !Array.isArray(parsed.guessCodes) ||
      (parsed.status !== 'playing' &&
        parsed.status !== 'won' &&
        parsed.status !== 'gave_up')
    ) {
      return null;
    }
    return {
      dateKey: parsed.dateKey,
      targetCode: parsed.targetCode,
      guessCodes: parsed.guessCodes.filter((c): c is string => typeof c === 'string'),
      status: parsed.status,
      revealedHintIds: Array.isArray(parsed.revealedHintIds)
        ? parsed.revealedHintIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return null;
  }
}

export function saveDailyState(state: SavedDailyState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
