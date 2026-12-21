import { describe, expect, test } from 'bun:test';
import { normalizeHex, type ToolId } from './paint';
import {
  DEFAULT_COLOR,
  DEFAULT_FILL_TOLERANCE,
  DEFAULT_SIZES,
  PALETTE,
  TOOLS,
  TOOL_BY_ID,
  TOOL_GROUPS,
  paletteNameFor,
  toolSupportsSize,
} from './tools';

describe('tool metadata', () => {
  test('covers every ToolId exactly once', () => {
    const allIds: ToolId[] = [
      'select',
      'hand',
      'pencil',
      'brush',
      'eraser',
      'line',
      'rect',
      'ellipse',
      'fill',
      'eyedropper',
      'text',
    ];
    expect(TOOLS.map((tool) => tool.id).sort()).toEqual([...allIds].sort());
    expect(new Set(TOOLS.map((tool) => tool.id)).size).toBe(TOOLS.length);
  });

  test('shortcuts are unique single uppercase letters', () => {
    const shortcuts = TOOLS.map((tool) => tool.shortcut);
    expect(new Set(shortcuts).size).toBe(shortcuts.length);
    for (const shortcut of shortcuts) {
      expect(shortcut).toMatch(/^[A-Z]$/);
    }
  });

  test('groups preserve order and include every tool once', () => {
    expect(TOOL_GROUPS.map((group) => group.id)).toEqual(['navigate', 'paint', 'shapes', 'color']);
    expect(TOOL_GROUPS.map((group) => group.label)).toEqual([
      'Navigate',
      'Paint',
      'Shapes',
      'Color tools',
    ]);
    const grouped = TOOL_GROUPS.flatMap((group) => group.tools);
    expect(grouped.map((tool) => tool.id).sort()).toEqual(TOOLS.map((tool) => tool.id).sort());
    for (const group of TOOL_GROUPS) {
      for (const tool of group.tools) {
        expect(tool.group).toBe(group.id);
      }
    }
  });

  test('TOOL_BY_ID is consistent with TOOLS', () => {
    for (const tool of TOOLS) {
      expect(TOOL_BY_ID[tool.id]).toBe(tool);
      expect(tool.label.trim().length).toBeGreaterThan(0);
      expect(tool.description.trim().length).toBeGreaterThan(0);
    }
  });

  test('size metadata is coherent and matches defaults', () => {
    expect(Object.keys(DEFAULT_SIZES).sort()).toEqual(TOOLS.map((tool) => tool.id).sort());
    for (const tool of TOOLS) {
      const hasSize = tool.minSize !== undefined || tool.maxSize !== undefined;
      expect(toolSupportsSize(tool.id)).toBe(hasSize);
      if (hasSize) {
        expect(tool.minSize).toBeGreaterThanOrEqual(1);
        expect(tool.maxSize).toBeGreaterThan(tool.minSize!);
        expect(tool.defaultSize).toBeDefined();
        expect(tool.defaultSize!).toBeGreaterThanOrEqual(tool.minSize!);
        expect(tool.defaultSize!).toBeLessThanOrEqual(tool.maxSize!);
        expect(DEFAULT_SIZES[tool.id]).toBe(tool.defaultSize!);
      } else {
        expect(tool.defaultSize).toBeUndefined();
        expect(DEFAULT_SIZES[tool.id]).toBe(0);
      }
    }
  });
});

describe('palette', () => {
  test('names and lowercase 6-digit hex values are unique', () => {
    const names = PALETTE.map((color) => color.name);
    const hexes = PALETTE.map((color) => color.hex);
    expect(names.every((name) => name.trim().length > 0)).toBe(true);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(hexes).size).toBe(hexes.length);
    for (const hex of hexes) {
      expect(hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(normalizeHex(hex)).toBe(hex);
    }
  });

  test('the default colour is a named palette swatch', () => {
    expect(normalizeHex(DEFAULT_COLOR)).toBe(DEFAULT_COLOR);
    expect(PALETTE.some((color) => color.hex.toLowerCase() === DEFAULT_COLOR.toLowerCase())).toBe(
      true
    );
    expect(paletteNameFor(DEFAULT_COLOR)).toBe('Persimmon');
    expect(DEFAULT_FILL_TOLERANCE).toBeGreaterThanOrEqual(0);
    expect(DEFAULT_FILL_TOLERANCE).toBeLessThanOrEqual(255);
  });

  test('paletteNameFor is case-insensitive and returns null for unknown colours', () => {
    expect(paletteNameFor('#D9532B')).toBe('Persimmon');
    expect(paletteNameFor('#1D1B18')).toBe('Ink');
    expect(paletteNameFor('#000000')).toBeNull();
    expect(paletteNameFor('not-a-color')).toBeNull();
  });
});
