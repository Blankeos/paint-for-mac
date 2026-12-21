import { describe, expect, test } from 'bun:test';
import { DEFAULT_MAX_HISTORY_ENTRIES, SnapshotHistory } from './history';
import {
  CANVAS_LIMITS,
  DEFAULT_TEXT_OPTIONS,
  TEXT_FONTS,
  TEXT_SIZE,
  clampTextSize,
  constrainEnd,
  fileStem,
  fitImageWithin,
  floodFill,
  formatBytes,
  hexToRgba,
  isCanvasBlank,
  isLightColor,
  layoutTextBlock,
  normalizeHex,
  normalizeRect,
  normalizeTextOptions,
  resizePlacement,
  rgbToHex,
  safeFileName,
  splitTextLines,
  textFontCss,
  textFontLabel,
  textFontStack,
  textHasInk,
  textLineHeight,
  textOverlayPlacement,
  validateCanvasSize,
  type RGBA,
} from './paint';

const RED: RGBA = { r: 255, g: 0, b: 0, a: 255 };
const BLUE: RGBA = { r: 0, g: 0, b: 255, a: 255 };

function makePixels(
  width: number,
  height: number,
  fill: [number, number, number, number] = [255, 255, 255, 255]
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = fill[0];
    data[i * 4 + 1] = fill[1];
    data[i * 4 + 2] = fill[2];
    data[i * 4 + 3] = fill[3];
  }
  return data;
}

function pixelAt(data: Uint8ClampedArray, width: number, x: number, y: number) {
  const i = (y * width + x) * 4;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
}

describe('color helpers', () => {
  test('normalizeHex accepts short, long, mixed case and missing hash', () => {
    expect(normalizeHex('#ABC')).toBe('#aabbcc');
    expect(normalizeHex('d9532b')).toBe('#d9532b');
    expect(normalizeHex('  #FfFfFf ')).toBe('#ffffff');
  });

  test('normalizeHex rejects malformed values', () => {
    expect(normalizeHex('')).toBeNull();
    expect(normalizeHex('#12')).toBeNull();
    expect(normalizeHex('#12345')).toBeNull();
    expect(normalizeHex('#gggggg')).toBeNull();
    expect(normalizeHex('rgb(0,0,0)')).toBeNull();
  });

  test('hexToRgba and rgbToHex round-trip', () => {
    expect(hexToRgba('#d9532b')).toEqual({ r: 217, g: 83, b: 43, a: 255 });
    expect(rgbToHex(217, 83, 43)).toBe('#d9532b');
    expect(rgbToHex(255.4, -20, 300)).toBe('#ff00ff');
  });

  test('isLightColor separates paper from ink', () => {
    expect(isLightColor('#ffffff')).toBe(true);
    expect(isLightColor('#fcd34d')).toBe(true);
    expect(isLightColor('#1d1b18')).toBe(false);
    expect(isLightColor('#1c7ed6')).toBe(false);
  });
});

describe('formatBytes', () => {
  test('formats bytes, kilobytes and megabytes', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(150 * 1024)).toBe('150 KB');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.50 MB');
  });
});

describe('validateCanvasSize', () => {
  test('accepts sensible dimensions', () => {
    expect(validateCanvasSize(800, 600)).toBeNull();
    expect(validateCanvasSize(CANVAS_LIMITS.min, CANVAS_LIMITS.min)).toBeNull();
    expect(validateCanvasSize(3000, 2000)).toBeNull();
  });

  test('rejects missing, fractional, tiny, huge and oversized values', () => {
    expect(validateCanvasSize(NaN, 600)).toMatch(/Enter/);
    expect(validateCanvasSize(800.5, 600)).toMatch(/whole numbers/);
    expect(validateCanvasSize(15, 600)).toMatch(/Minimum/);
    expect(validateCanvasSize(3001, 100)).toMatch(/Maximum side/);
    expect(validateCanvasSize(3000, 3000)).toMatch(/megapixels/);
  });

  test('maxPixels matches the advertised budget', () => {
    expect(CANVAS_LIMITS.maxPixels).toBe(6_000_000);
    expect(validateCanvasSize(2400, 2500)).toBeNull();
    expect(validateCanvasSize(2500, 2500)).toMatch(/megapixels/);
  });
});

describe('geometry', () => {
  test('normalizeRect works in every drag direction', () => {
    expect(normalizeRect({ x: 10, y: 20 }, { x: 40, y: 60 })).toEqual({ x: 10, y: 20, w: 30, h: 40 });
    expect(normalizeRect({ x: 40, y: 60 }, { x: 10, y: 20 })).toEqual({ x: 10, y: 20, w: 30, h: 40 });
    expect(normalizeRect({ x: 40, y: 20 }, { x: 10, y: 60 })).toEqual({ x: 10, y: 20, w: 30, h: 40 });
  });

  test('constrainEnd snaps lines to 45 degree steps when Shift is held', () => {
    const snapped = constrainEnd('line', { x: 0, y: 0 }, { x: 100, y: 10 }, true);
    expect(snapped.x).toBeCloseTo(Math.hypot(100, 10), 5);
    expect(snapped.y).toBeCloseTo(0, 5);

    const diagonal = constrainEnd('line', { x: 0, y: 0 }, { x: 50, y: 48 }, true);
    expect(diagonal.x).toBeCloseTo(diagonal.y, 5);

    const free = constrainEnd('line', { x: 0, y: 0 }, { x: 100, y: 10 }, false);
    expect(free).toEqual({ x: 100, y: 10 });
  });

  test('constrainEnd makes rectangles square and ellipses circular in any quadrant', () => {
    expect(constrainEnd('rect', { x: 10, y: 10 }, { x: 60, y: 30 }, true)).toEqual({
      x: 60,
      y: 60,
    });
    expect(constrainEnd('rect', { x: 100, y: 100 }, { x: 60, y: 90 }, true)).toEqual({
      x: 60,
      y: 60,
    });
    expect(constrainEnd('ellipse', { x: 50, y: 50 }, { x: 80, y: 20 }, true)).toEqual({
      x: 80,
      y: 20,
    });
  });
});

describe('resizePlacement', () => {
  test('growing from the top-left keeps artwork in place', () => {
    expect(resizePlacement(100, 80, 200, 160, 'tl')).toEqual({
      sx: 0,
      sy: 0,
      sw: 100,
      sh: 80,
      dx: 0,
      dy: 0,
    });
  });

  test('growing from the center offsets artwork by half the difference', () => {
    expect(resizePlacement(100, 80, 200, 160, 'mc')).toEqual({
      sx: 0,
      sy: 0,
      sw: 100,
      sh: 80,
      dx: 50,
      dy: 40,
    });
  });

  test('growing from the bottom-right pins artwork to the new bottom-right', () => {
    expect(resizePlacement(100, 80, 200, 160, 'br')).toEqual({
      sx: 0,
      sy: 0,
      sw: 100,
      sh: 80,
      dx: 100,
      dy: 80,
    });
  });

  test('shrinking crops from the side opposite the anchor', () => {
    expect(resizePlacement(100, 80, 60, 40, 'br')).toEqual({
      sx: 40,
      sy: 40,
      sw: 60,
      sh: 40,
      dx: 0,
      dy: 0,
    });
    expect(resizePlacement(100, 80, 60, 40, 'tl')).toEqual({
      sx: 0,
      sy: 0,
      sw: 60,
      sh: 40,
      dx: 0,
      dy: 0,
    });
    expect(resizePlacement(101, 81, 50, 40, 'mc')).toEqual({
      sx: 26,
      sy: 21,
      sw: 50,
      sh: 40,
      dx: 0,
      dy: 0,
    });
  });

  test('mixed grow and shrink axes are handled independently', () => {
    expect(resizePlacement(100, 80, 160, 40, 'tr')).toEqual({
      sx: 0,
      sy: 0,
      sw: 100,
      sh: 40,
      dx: 60,
      dy: 0,
    });
  });
});

describe('fitImageWithin', () => {
  test('leaves small images untouched', () => {
    expect(fitImageWithin(640, 480)).toEqual({ width: 640, height: 480, scaled: false });
  });

  test('scales oversized dimensions down proportionally', () => {
    const result = fitImageWithin(6000, 3000);
    expect(result.scaled).toBe(true);
    expect(result.width).toBe(3000);
    expect(result.height).toBe(1500);
    expect(result.width).toBeLessThanOrEqual(CANVAS_LIMITS.max);
  });

  test('respects the megapixel budget on large squares', () => {
    const result = fitImageWithin(4000, 4000);
    expect(result.scaled).toBe(true);
    expect(result.width * result.height).toBeLessThanOrEqual(CANVAS_LIMITS.maxPixels);
    expect(result.width).toBe(result.height);
  });

  test('returns an empty result for non-finite or invalid dimensions and limits', () => {
    expect(fitImageWithin(NaN, 100)).toEqual({ width: 0, height: 0, scaled: false });
    expect(fitImageWithin(100, Infinity)).toEqual({ width: 0, height: 0, scaled: false });
    expect(fitImageWithin(0, 100)).toEqual({ width: 0, height: 0, scaled: false });
    expect(fitImageWithin(-10, 100)).toEqual({ width: 0, height: 0, scaled: false });
    expect(fitImageWithin(100, 100, 0, 1000)).toEqual({ width: 0, height: 0, scaled: false });
    expect(fitImageWithin(100, 100, 100, NaN)).toEqual({ width: 0, height: 0, scaled: false });
  });

  test('scales to a tighter maxDim while preserving the aspect ratio', () => {
    expect(fitImageWithin(100, 50, 40, 100_000)).toEqual({ width: 40, height: 20, scaled: true });
    expect(fitImageWithin(50, 100, 40, 100_000)).toEqual({ width: 20, height: 40, scaled: true });
  });
});

describe('floodFill', () => {
  test('fills a connected region and leaves a barrier untouched', () => {
    const width = 5;
    const height = 5;
    const data = makePixels(width, height);
    // Vertical black barrier at x = 2.
    for (let y = 0; y < height; y++) {
      const i = (y * width + 2) * 4;
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
    }

    const changed = floodFill(data, width, height, 0, 0, RED, 10);
    expect(changed).toBe(true);
    expect(pixelAt(data, width, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(data, width, 1, 4)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(data, width, 2, 2)).toEqual([0, 0, 0, 255]);
    expect(pixelAt(data, width, 3, 0)).toEqual([255, 255, 255, 255]);
    expect(pixelAt(data, width, 4, 4)).toEqual([255, 255, 255, 255]);
  });

  test('returns false when the region already has the fill color', () => {
    const data = makePixels(3, 3, [255, 0, 0, 255]);
    expect(floodFill(data, 3, 3, 1, 1, RED, 32)).toBe(false);
  });

  test('returns false for out-of-bounds starts', () => {
    const data = makePixels(3, 3);
    expect(floodFill(data, 3, 3, -1, 0, RED)).toBe(false);
    expect(floodFill(data, 3, 3, 3, 0, RED)).toBe(false);
    expect(floodFill(data, 3, 3, 0, 3, RED)).toBe(false);
  });

  test('returns false and leaves pixels untouched for non-finite starts', () => {
    const data = makePixels(3, 3);
    const before = data.slice();
    expect(floodFill(data, 3, 3, NaN, 1, RED, 32)).toBe(false);
    expect(floodFill(data, 3, 3, 1, NaN, RED, 32)).toBe(false);
    expect(floodFill(data, 3, 3, Infinity, 1, RED, 32)).toBe(false);
    expect(data).toEqual(before);
  });

  test('treats non-finite or negative tolerance as zero tolerance', () => {
    const width = 3;
    const height = 1;
    const data = makePixels(width, height);
    data[4] = 250;
    data[5] = 250;
    data[6] = 250;

    const nonFinite = data.slice();
    expect(floodFill(nonFinite, width, height, 0, 0, RED, NaN)).toBe(true);
    expect(pixelAt(nonFinite, width, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(nonFinite, width, 1, 0)).toEqual([250, 250, 250, 255]);

    const negative = data.slice();
    expect(floodFill(negative, width, height, 0, 0, BLUE, -10)).toBe(true);
    expect(pixelAt(negative, width, 0, 0)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(negative, width, 1, 0)).toEqual([250, 250, 250, 255]);
    expect(pixelAt(negative, width, 2, 0)).toEqual([255, 255, 255, 255]);
  });

  test('tolerance controls how far a fill spreads across similar shades', () => {
    const width = 4;
    const height = 1;
    const data = makePixels(width, height);
    // 255, 240, 220, 180 grey steps.
    [255, 240, 220, 180].forEach((shade, x) => {
      const i = x * 4;
      data[i] = shade;
      data[i + 1] = shade;
      data[i + 2] = shade;
    });

    const tight = data.slice();
    floodFill(tight, width, height, 0, 0, RED, 10);
    expect(pixelAt(tight, width, 1, 0)).toEqual([240, 240, 240, 255]);
    expect(pixelAt(tight, width, 0, 0)).toEqual([255, 0, 0, 255]);

    const loose = data.slice();
    floodFill(loose, width, height, 0, 0, RED, 40);
    expect(pixelAt(loose, width, 1, 0)).toEqual([255, 0, 0, 255]);
    // 220 is 35 away from 255, so it is absorbed; 180 is 40 away from the original start pixel
    // but still outside tolerance, so it stays.
    expect(pixelAt(loose, width, 2, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(loose, width, 3, 0)).toEqual([180, 180, 180, 255]);
  });

  test('fills transparent regions and respects alpha', () => {
    const width = 3;
    const height = 3;
    const data = makePixels(width, height, [0, 0, 0, 0]);
    // Make the top-left pixel opaque so the transparent region is an L shape.
    data[0] = 10;
    data[1] = 20;
    data[2] = 30;
    data[3] = 255;

    const changed = floodFill(data, width, height, 2, 2, BLUE, 0);
    expect(changed).toBe(true);
    expect(pixelAt(data, width, 0, 0)).toEqual([10, 20, 30, 255]);
    expect(pixelAt(data, width, 1, 0)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(data, width, 2, 2)).toEqual([0, 0, 255, 255]);
  });

  test('a fill that covers the entire canvas does not loop or overflow', () => {
    const width = 64;
    const height = 64;
    const data = makePixels(width, height);
    expect(floodFill(data, width, height, 32, 32, BLUE, 1000)).toBe(true);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        expect(pixelAt(data, width, x, y)).toEqual([0, 0, 255, 255]);
      }
    }
  });
});

describe('isCanvasBlank', () => {
  test('detects blank white, blank transparent and painted pixels', () => {
    const white = makePixels(2, 2);
    expect(isCanvasBlank(white, 'white')).toBe(true);
    expect(isCanvasBlank(white, 'transparent')).toBe(false);

    const clear = makePixels(2, 2, [0, 0, 0, 0]);
    expect(isCanvasBlank(clear, 'transparent')).toBe(true);
    expect(isCanvasBlank(clear, 'white')).toBe(false);

    const painted = makePixels(2, 2);
    painted[0] = 250;
    expect(isCanvasBlank(painted, 'white')).toBe(false);
  });
});

describe('filenames', () => {
  test('fileStem strips directories and the final extension', () => {
    expect(fileStem('photo.png')).toBe('photo');
    expect(fileStem('/Users/carlo/Desktop/sketch.v2.jpg')).toBe('sketch.v2');
    expect(fileStem('holiday')).toBe('holiday');
  });

  test('safeFileName removes characters that break filesystems', () => {
    expect(safeFileName('My: sketch / v2?')).toBe('My- sketch - v2');
    expect(safeFileName('   ')).toBe('untitled');
    expect(safeFileName('normal name')).toBe('normal name');
  });
});

describe('SnapshotHistory', () => {
  const sizeOf = (n: number) => n;

  test('supports undo and redo and exposes disabled state', () => {
    const history = new SnapshotHistory<number>(100, sizeOf);
    history.reset(1);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);

    history.push(2);
    history.push(3);
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);
    expect(history.undo()).toBe(2);
    expect(history.undo()).toBe(1);
    expect(history.undo()).toBeNull();
    expect(history.canRedo).toBe(true);
    expect(history.redo()).toBe(2);
    expect(history.redo()).toBe(3);
    expect(history.redo()).toBeNull();
    expect(history.current()).toBe(3);
  });

  test('a new push after undo drops the redo branch', () => {
    const history = new SnapshotHistory<number>(100, sizeOf);
    history.reset(1);
    history.push(2);
    history.push(3);
    history.undo();
    history.push(4);
    expect(history.canRedo).toBe(false);
    expect(history.current()).toBe(4);
    expect(history.undo()).toBe(2);
    expect(history.undo()).toBe(1);
  });

  test('drops the oldest snapshots when over budget but keeps at least two', () => {
    const history = new SnapshotHistory<number>(25, sizeOf);
    history.reset(10);
    history.push(10);
    history.push(10);
    history.push(10);
    // 40 bytes total; the two oldest snapshots are dropped, leaving 20 bytes in two entries.
    expect(history.length).toBe(2);
    expect(history.byteSize).toBe(20);
    expect(history.undo()).toBe(10);
    expect(history.canUndo).toBe(false);
  });

  test('never drops below two entries even when a single snapshot exceeds the budget', () => {
    const history = new SnapshotHistory<number>(5, sizeOf);
    history.reset(20);
    history.push(20);
    history.push(20);
    expect(history.length).toBe(2);
    expect(history.canUndo).toBe(true);
    expect(history.undo()).toBe(20);
  });

  test('reset clears previous history and byte accounting', () => {
    const history = new SnapshotHistory<number>(30, sizeOf);
    history.reset(10);
    history.push(10);
    history.push(10);
    history.reset(5);
    expect(history.length).toBe(1);
    expect(history.byteSize).toBe(5);
    expect(history.canUndo).toBe(false);
    history.push(7);
    expect(history.byteSize).toBe(12);
  });

  test('caps the number of retained entries independently of the byte budget', () => {
    const history = new SnapshotHistory<number>(1000, sizeOf, 3);
    history.reset(1);
    history.push(2);
    history.push(3);
    history.push(4);
    expect(history.length).toBe(3);
    expect(history.byteSize).toBe(9);
    expect(history.current()).toBe(4);
    expect(history.undo()).toBe(3);
    expect(history.undo()).toBe(2);
    expect(history.undo()).toBeNull();
    expect(history.canUndo).toBe(false);
    expect(history.redo()).toBe(3);
    expect(history.redo()).toBe(4);
    expect(history.canRedo).toBe(false);
  });

  test('entry cap still keeps at least two snapshots for undo', () => {
    const history = new SnapshotHistory<number>(1000, sizeOf, 1);
    history.reset(1);
    history.push(2);
    history.push(3);
    expect(history.length).toBe(2);
    expect(history.byteSize).toBe(5);
    expect(history.canUndo).toBe(true);
    expect(history.undo()).toBe(2);
    expect(history.canUndo).toBe(false);
  });

  test('entry cap applies after dropping a redo branch', () => {
    const history = new SnapshotHistory<number>(1000, sizeOf, 3);
    history.reset(1);
    history.push(2);
    history.push(3);
    history.push(4);
    expect(history.undo()).toBe(3);
    history.push(9);
    expect(history.length).toBe(3);
    expect(history.byteSize).toBe(14);
    expect(history.canRedo).toBe(false);
    expect(history.current()).toBe(9);
    expect(history.undo()).toBe(3);
    expect(history.undo()).toBe(2);
    expect(history.undo()).toBeNull();
  });

  test('default entry cap bounds long sessions on small canvases', () => {
    const history = new SnapshotHistory<number>(Number.MAX_SAFE_INTEGER, sizeOf);
    history.reset(0);
    for (let i = 1; i <= DEFAULT_MAX_HISTORY_ENTRIES + 50; i++) history.push(i);
    expect(history.length).toBe(DEFAULT_MAX_HISTORY_ENTRIES);
    const last = DEFAULT_MAX_HISTORY_ENTRIES + 50;
    const first = last - DEFAULT_MAX_HISTORY_ENTRIES + 1;
    expect(history.byteSize).toBe(((first + last) * DEFAULT_MAX_HISTORY_ENTRIES) / 2);
    expect(history.current()).toBe(last);
  });
});

describe('text options and layout', () => {
  test('ships three font families with usable CSS stacks', () => {
    expect(TEXT_FONTS.map((font) => font.id)).toEqual(['sans', 'serif', 'mono']);
    expect(TEXT_FONTS.map((font) => font.label)).toEqual(['Sans', 'Serif', 'Mono']);
    const generic: Record<string, string> = { sans: 'sans-serif', serif: 'serif', mono: 'monospace' };
    for (const font of TEXT_FONTS) {
      expect(font.stack.trim().length).toBeGreaterThan(0);
      expect(font.stack.endsWith(generic[font.id])).toBe(true);
      expect(textFontStack(font.id)).toBe(font.stack);
      expect(textFontLabel(font.id)).toBe(font.label);
    }
  });

  test('clamps text sizes and normalizes malformed options', () => {
    expect(DEFAULT_TEXT_OPTIONS).toEqual({ font: 'sans', size: TEXT_SIZE.default, bold: false, italic: false });
    expect(clampTextSize(1)).toBe(TEXT_SIZE.min);
    expect(clampTextSize(999)).toBe(TEXT_SIZE.max);
    expect(clampTextSize(31.6)).toBe(32);
    expect(clampTextSize(Number.NaN)).toBe(TEXT_SIZE.default);
    expect(clampTextSize(Number.POSITIVE_INFINITY)).toBe(TEXT_SIZE.default);
    expect(normalizeTextOptions()).toEqual(DEFAULT_TEXT_OPTIONS);
    expect(normalizeTextOptions({ font: 'serif', size: 5, bold: true })).toEqual({
      font: 'serif',
      size: TEXT_SIZE.min,
      bold: true,
      italic: false,
    });
    expect(
      normalizeTextOptions({ font: 'comic' as never, size: 400, bold: 1 as never, italic: true })
    ).toEqual({ font: 'sans', size: TEXT_SIZE.max, bold: true, italic: true });
  });

  test('builds canvas font strings from weight, slant, size, and stack', () => {
    expect(textFontCss({ font: 'serif', size: 40, bold: false, italic: false })).toBe(
      `400 40px ${textFontStack('serif')}`
    );
    expect(textFontCss({ font: 'mono', size: 18, bold: true, italic: true })).toBe(
      `italic 700 18px ${textFontStack('mono')}`
    );
    // Out-of-range sizes are normalized before building the shorthand.
    expect(textFontCss({ font: 'sans', size: 500, bold: true, italic: false })).toBe(
      `700 ${TEXT_SIZE.max}px ${textFontStack('sans')}`
    );
  });

  test('line height grows with size and keeps lines from colliding', () => {
    for (const size of [TEXT_SIZE.min, 16, 32, 64, TEXT_SIZE.max]) {
      expect(textLineHeight(size)).toBeGreaterThan(size);
      expect(textLineHeight(size)).toBeGreaterThanOrEqual(Math.round(size * 1.25));
    }
  });

  test('splits lines across every newline convention', () => {
    expect(splitTextLines('')).toEqual(['']);
    expect(splitTextLines('one line')).toEqual(['one line']);
    expect(splitTextLines('a\nb')).toEqual(['a', 'b']);
    expect(splitTextLines('a\r\nb\rc')).toEqual(['a', 'b', 'c']);
    expect(splitTextLines('a\n')).toEqual(['a', '']);
    expect(splitTextLines(null as unknown as string)).toEqual(['']);
  });

  test('detects visible ink so blank entries are not committed', () => {
    expect(textHasInk('hello')).toBe(true);
    expect(textHasInk('  \n\t')).toBe(false);
    expect(textHasInk('')).toBe(false);
    expect(textHasInk('\n\n')).toBe(false);
    expect(textHasInk(' \n x')).toBe(true);
  });

  test('lays out multiline blocks using the supplied measurer', () => {
    const layout = layoutTextBlock('Hello\nWider line\n', 32, (line) => line.length * 10);
    expect(layout.lines).toEqual(['Hello', 'Wider line', '']);
    expect(layout.width).toBe(100);
    expect(layout.lineHeight).toBe(textLineHeight(32));
    expect(layout.height).toBe(layout.lineHeight * 3);

    const empty = layoutTextBlock('', 32, () => 0);
    expect(empty.width).toBe(0);
    expect(empty.height).toBe(textLineHeight(32));
    // Non-finite measurements never poison the width.
    const guarded = layoutTextBlock('x', 32, () => Number.NaN);
    expect(guarded.width).toBe(0);
  });

  test('places the inline editor over the canvas through pan and zoom', () => {
    expect(textOverlayPlacement({ x: 100, y: 50 }, { zoom: 1, panX: 20, panY: 10 }, 32)).toEqual({
      left: 120,
      top: 60,
      fontSize: 32,
      lineHeight: textLineHeight(32),
    });
    const zoomed = textOverlayPlacement(
      { x: 100, y: 50 },
      { zoom: 2, panX: -40, panY: 15 },
      20
    );
    expect(zoomed.left).toBe(160);
    expect(zoomed.top).toBe(115);
    expect(zoomed.fontSize).toBe(40);
    expect(zoomed.lineHeight).toBe(textLineHeight(20) * 2);
    // Invalid zoom falls back to 1:1 rather than producing NaN positions.
    const fallback = textOverlayPlacement({ x: 10, y: 20 }, { zoom: 0, panX: 5, panY: 5 }, 999);
    expect(fallback).toEqual({
      left: 15,
      top: 25,
      fontSize: TEXT_SIZE.max,
      lineHeight: textLineHeight(TEXT_SIZE.max),
    });
  });
});
