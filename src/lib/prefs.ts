import { normalizeHex } from './paint';

export type PaintPrefs = {
  color?: string;
  recent?: string[];
};

const STORAGE_KEY = 'paint-for-mac:prefs:v1';

export function loadPrefs(): PaintPrefs {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const result: PaintPrefs = {};
    if (typeof parsed.color === 'string') {
      const color = normalizeHex(parsed.color);
      if (color) result.color = color;
    }
    if (Array.isArray(parsed.recent)) {
      const recent: string[] = [];
      for (const entry of parsed.recent) {
        if (typeof entry !== 'string') continue;
        const hex = normalizeHex(entry);
        if (hex && !recent.includes(hex)) recent.push(hex);
        if (recent.length >= 6) break;
      }
      result.recent = recent;
    }
    return result;
  } catch {
    return {};
  }
}

export function savePrefs(prefs: PaintPrefs) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable in private browsing or sandboxed webviews; preferences are optional.
  }
}
