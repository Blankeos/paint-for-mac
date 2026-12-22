import { normalizeHex } from './paint';

export type PaintPrefs = {
  color?: string;
  secondary?: string;
  recent?: string[];
  theme?: 'light' | 'dark';
  layersOpen?: boolean;
};

export const MAX_RECENT_COLORS = 6;
const STORAGE_KEY = 'paint-for-mac:prefs:v1';

/**
 * Keeps only well-formed preference values: a normalized hex color and up to six unique,
 * normalized recent colors. Anything else (wrong types, bad hex, duplicates) is dropped.
 */
export function sanitizePrefs(input: unknown): PaintPrefs {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const record = input as Record<string, unknown>;
  const result: PaintPrefs = {};

  if (typeof record.color === 'string') {
    const color = normalizeHex(record.color);
    if (color) result.color = color;
  }

  if (typeof record.secondary === 'string') {
    const secondary = normalizeHex(record.secondary);
    if (secondary) result.secondary = secondary;
  }

  if (record.theme === 'light' || record.theme === 'dark') {
    result.theme = record.theme;
  }

  if (typeof record.layersOpen === 'boolean') {
    result.layersOpen = record.layersOpen;
  }

  if (Array.isArray(record.recent)) {
    const recent: string[] = [];
    for (const entry of record.recent) {
      if (typeof entry !== 'string') continue;
      const hex = normalizeHex(entry);
      if (hex && !recent.includes(hex)) recent.push(hex);
      if (recent.length >= MAX_RECENT_COLORS) break;
    }
    result.recent = recent;
  }

  return result;
}

export function loadPrefs(): PaintPrefs {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return sanitizePrefs(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function savePrefs(prefs: PaintPrefs) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizePrefs(prefs)));
  } catch {
    // Storage can be unavailable in private browsing or sandboxed webviews; preferences are optional.
  }
}
