import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { loadPrefs, MAX_RECENT_COLORS, sanitizePrefs, savePrefs } from './prefs';

const STORAGE_KEY = 'paint-for-mac:prefs:v1';

function installLocalStorage(): Map<string, string> {
  const store = new Map<string, string>();
  const fake = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  };
  (globalThis as unknown as { localStorage: typeof fake }).localStorage = fake;
  return store;
}

const originalLocalStorage = (globalThis as unknown as { localStorage?: unknown }).localStorage;

beforeEach(() => {
  installLocalStorage();
});

afterEach(() => {
  if (originalLocalStorage === undefined) {
    delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
  } else {
    (globalThis as unknown as { localStorage?: unknown }).localStorage = originalLocalStorage;
  }
});

describe('sanitizePrefs', () => {
  test('normalizes colors and recents', () => {
    expect(sanitizePrefs({ color: ' ABC ', recent: ['#ff0000', '0f0', '#FF0000', 'nope'] })).toEqual({
      color: '#aabbcc',
      recent: ['#ff0000', '#00ff00'],
    });
  });

  test('drops bad shapes entirely', () => {
    expect(sanitizePrefs(null)).toEqual({});
    expect(sanitizePrefs(undefined)).toEqual({});
    expect(sanitizePrefs('oops')).toEqual({});
    expect(sanitizePrefs(['#ff0000'])).toEqual({});
    expect(sanitizePrefs(42)).toEqual({});
  });

  test('ignores invalid fields but keeps valid ones', () => {
    expect(sanitizePrefs({ color: 123, recent: 'nope' })).toEqual({});
    expect(sanitizePrefs({ color: 'not-a-color', recent: ['#123456'] })).toEqual({
      recent: ['#123456'],
    });
    expect(sanitizePrefs({ color: '#112233', recent: [null, 7, {}, '#112233'] })).toEqual({
      color: '#112233',
      recent: ['#112233'],
    });
  });

  test('caps recents at the maximum after deduplicating', () => {
    const recent = ['#111111', '#111111', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777', '#888888'];
    const result = sanitizePrefs({ recent });
    expect(result.recent).toEqual(['#111111', '#222222', '#333333', '#444444', '#555555', '#666666']);
    expect(result.recent).toHaveLength(MAX_RECENT_COLORS);
  });

  test('treats an empty recent list as valid', () => {
    expect(sanitizePrefs({ recent: [] })).toEqual({ recent: [] });
  });
});

describe('loadPrefs / savePrefs', () => {
  test('round-trips sanitized preferences', () => {
    savePrefs({ color: '#ABCDEF', recent: ['abc', '#ABC', 'nope', '#123456', '#789012', '#345678', '#456789', '#567890', '#678901'] });
    expect(loadPrefs()).toEqual({
      color: '#abcdef',
      recent: ['#aabbcc', '#123456', '#789012', '#345678', '#456789', '#567890'],
    });
  });

  test('savePrefs strips unexpected values before writing', () => {
    const store = installLocalStorage();
    savePrefs({ color: 'not-a-color', recent: ['#fff', '#fff', 'nope'] });
    expect(JSON.parse(store.get(STORAGE_KEY)!)).toEqual({ recent: ['#ffffff'] });
  });

  test('returns empty prefs when storage is missing', () => {
    delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
    expect(loadPrefs()).toEqual({});
    expect(() => savePrefs({ color: '#ffffff' })).not.toThrow();
  });

  test('recovers from corrupt or non-object JSON', () => {
    const store = installLocalStorage();
    store.set(STORAGE_KEY, '{not json');
    expect(loadPrefs()).toEqual({});
    store.set(STORAGE_KEY, 'null');
    expect(loadPrefs()).toEqual({});
    store.set(STORAGE_KEY, '"#ff0000"');
    expect(loadPrefs()).toEqual({});
    store.set(STORAGE_KEY, '{"color":"#abc","recent":[1,"#def"]}');
    expect(loadPrefs()).toEqual({ color: '#aabbcc', recent: ['#ddeeff'] });
  });

  test('does not throw when storage access fails', () => {
    const throwing = {
      getItem: () => {
        throw new Error('security error');
      },
      setItem: () => {
        throw new Error('quota exceeded');
      },
    };
    (globalThis as unknown as { localStorage: typeof throwing }).localStorage = throwing;
    expect(loadPrefs()).toEqual({});
    expect(() => savePrefs({ color: '#ffffff' })).not.toThrow();
  });

  test('keeps valid secondary color and theme preferences', () => {
    const store = installLocalStorage();
    savePrefs({ color: '#000000', secondary: '#FFFFFF', theme: 'dark', layersOpen: false, recent: [] });
    expect(loadPrefs()).toEqual({
      color: '#000000',
      secondary: '#ffffff',
      theme: 'dark',
      layersOpen: false,
      recent: [],
    });
    store.set(STORAGE_KEY, JSON.stringify({ secondary: 'nope', theme: 'neon', layersOpen: 'yes' }));
    expect(loadPrefs()).toEqual({});
  });
});
