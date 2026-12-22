import { describe, expect, test } from 'bun:test';
import {
  angleFromPointer,
  compositeTransformedPixels,
  flipPixels,
  moveTransform,
  normalizeAngle,
  pointInTransform,
  radiansToDegrees,
  rotate90Pixels,
  rotateVec,
  scaleTransform,
  selectionToTransform,
  snapAngle,
  transformBounds,
  transformCorners,
  type PixelBuffer,
  type Transform,
} from './transform';

function pixelBuffer(width: number, height: number, fill: number[]): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data.set(fill, i * 4);
  }
  return { width, height, data };
}

function px(buffer: PixelBuffer, x: number, y: number): number[] {
  const i = (y * buffer.width + x) * 4;
  return Array.from(buffer.data.slice(i, i + 4));
}

function setPx(buffer: PixelBuffer, x: number, y: number, rgba: number[]) {
  buffer.data.set(rgba, (y * buffer.width + x) * 4);
}

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const CLEAR = [0, 0, 0, 0];

describe('transform math', () => {
  test('selectionToTransform centres the marquee and normalizes tiny rects', () => {
    expect(selectionToTransform({ x: 2, y: 4, w: 6, h: 2 })).toEqual({
      cx: 5,
      cy: 5,
      width: 6,
      height: 2,
      angle: 0,
    });
    const tiny = selectionToTransform({ x: 2, y: 4, w: 0, h: 0 });
    expect(tiny.width).toBe(1);
    expect(tiny.height).toBe(1);
  });

  test('rotateVec rotates clockwise in screen coordinates', () => {
    const p = rotateVec(1, 0, Math.PI / 2);
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.y).toBeCloseTo(1, 6);
  });

  test('normalizeAngle wraps to (-π, π]', () => {
    expect(normalizeAngle(Math.PI * 3)).toBeCloseTo(Math.PI, 6);
    expect(normalizeAngle(-Math.PI * 2.5)).toBeCloseTo(-Math.PI / 2, 6);
    expect(normalizeAngle(Math.PI)).toBeCloseTo(Math.PI, 6);
  });

  test('angleFromPointer maps up to 0°, right to +90°, left to -90°', () => {
    const t = selectionToTransform({ x: 2, y: 2, w: 4, h: 4 });
    expect(radiansToDegrees(angleFromPointer(t, { x: 4, y: -6 }))).toBeCloseTo(0, 6);
    expect(radiansToDegrees(angleFromPointer(t, { x: 14, y: 4 }))).toBeCloseTo(90, 6);
    expect(radiansToDegrees(angleFromPointer(t, { x: -6, y: 4 }))).toBeCloseTo(-90, 6);
    expect(radiansToDegrees(angleFromPointer(t, { x: 4, y: 14 }))).toBeCloseTo(180, 6);
  });

  test('snapAngle snaps to 15° steps', () => {
    expect(radiansToDegrees(snapAngle((17 * Math.PI) / 180))).toBeCloseTo(15, 6);
    expect(radiansToDegrees(snapAngle((23 * Math.PI) / 180))).toBeCloseTo(30, 6);
    expect(radiansToDegrees(snapAngle((-8 * Math.PI) / 180))).toBeCloseTo(-15, 6);
    expect(radiansToDegrees(snapAngle((44 * Math.PI) / 180, 45))).toBeCloseTo(45, 6);
  });

  test('transformCorners and transformBounds rotate around the centre', () => {
    const t: Transform = { cx: 10, cy: 10, width: 6, height: 2, angle: Math.PI / 2 };
    const corners = transformCorners(t);
    // 6x2 box rotated 90° becomes a 2x6 bounds box.
    const bounds = transformBounds(t);
    expect(bounds.x).toBeCloseTo(9, 6);
    expect(bounds.y).toBeCloseTo(7, 6);
    expect(bounds.w).toBeCloseTo(2, 6);
    expect(bounds.h).toBeCloseTo(6, 6);
    expect(corners[0].x).toBeCloseTo(11, 6);
    expect(corners[0].y).toBeCloseTo(7, 6);
  });

  test('moveTransform translates the centre without touching size or angle', () => {
    const moved = moveTransform({ cx: 5, cy: 5, width: 4, height: 2, angle: 0.3 }, 3, -2);
    expect(moved).toEqual({ cx: 8, cy: 3, width: 4, height: 2, angle: 0.3 });
  });

  test('pointInTransform respects rotation', () => {
    const t: Transform = { cx: 5, cy: 5, width: 6, height: 2, angle: Math.PI / 2 };
    expect(pointInTransform({ x: 5, y: 8 }, t)).toBe(true);
    expect(pointInTransform({ x: 2, y: 5 }, t)).toBe(false);
    expect(pointInTransform({ x: 5, y: 5 }, t)).toBe(true);
  });

  test('corner scale preserves aspect ratio and anchors the opposite corner', () => {
    const start: Transform = { cx: 5, cy: 5, width: 4, height: 2, angle: 0 };
    const next = scaleTransform(start, 'se', { x: 9, y: 9 });
    expect(next.width).toBeCloseTo(8, 6);
    expect(next.height).toBeCloseTo(4, 6);
    expect(next.cx).toBeCloseTo(7, 6);
    expect(next.cy).toBeCloseTo(6, 6);
    // North-west corner stays put.
    expect(transformCorners(next)[0]).toEqual(transformCorners(start)[0]);
  });

  test('Shift-free corner scale changes axes independently', () => {
    const start: Transform = { cx: 5, cy: 5, width: 4, height: 2, angle: 0 };
    const next = scaleTransform(start, 'se', { x: 9, y: 9 }, { proportional: false });
    expect(next.width).toBeCloseTo(6, 6);
    expect(next.height).toBeCloseTo(5, 6);
    expect(next.cx).toBeCloseTo(6, 6);
    expect(next.cy).toBeCloseTo(6.5, 6);
    expect(transformCorners(next)[0]).toEqual(transformCorners(start)[0]);
  });

  test('edge handles resize only one axis', () => {
    const start: Transform = { cx: 5, cy: 5, width: 4, height: 2, angle: 0 };
    const east = scaleTransform(start, 'e', { x: 10, y: 99 });
    expect(east.width).toBeCloseTo(7, 6);
    expect(east.height).toBeCloseTo(2, 6);
    expect(east.cx).toBeCloseTo(6.5, 6);
    expect(east.cy).toBeCloseTo(5, 6);
    const north = scaleTransform(start, 'n', { x: 42, y: 3 });
    expect(north.width).toBeCloseTo(4, 6);
    expect(north.height).toBeCloseTo(3, 6);
    expect(north.cx).toBeCloseTo(5, 6);
    expect(north.cy).toBeCloseTo(4.5, 6);
  });

  test('scaling a rotated box keeps the opposite corner fixed and enforces the minimum size', () => {
    const start: Transform = { cx: 12, cy: 9, width: 8, height: 4, angle: 0.7 };
    const cornersBefore = transformCorners(start);
    const anchorBefore = cornersBefore[0];
    const corner = cornersBefore[2];
    const pointer = {
      x: start.cx + (corner.x - start.cx) * 1.5,
      y: start.cy + (corner.y - start.cy) * 1.5,
    };
    const next = scaleTransform(start, 'se', pointer);
    const anchorAfter = transformCorners(next)[0];
    expect(anchorAfter.x).toBeCloseTo(anchorBefore.x, 6);
    expect(anchorAfter.y).toBeCloseTo(anchorBefore.y, 6);
    expect(next.angle).toBeCloseTo(start.angle, 6);
    expect(next.width).toBeGreaterThan(start.width);
    expect(next.height / next.width).toBeCloseTo(start.height / start.width, 6);

    const tiny = scaleTransform(start, 'se', { x: anchorBefore.x, y: anchorBefore.y });
    // Proportional shrink keeps the 2:1 ratio and stops when the short side hits 1px.
    expect(tiny.width).toBeCloseTo(2, 6);
    expect(tiny.height).toBeCloseTo(1, 6);
  });
});

describe('nearest-neighbor pixel operations', () => {
  test('flipPixels mirrors horizontal and vertical axes', () => {
    const src: PixelBuffer = { width: 2, height: 2, data: new Uint8ClampedArray(16) };
    setPx(src, 0, 0, RED);
    setPx(src, 1, 0, BLUE);
    setPx(src, 0, 1, [0, 255, 0, 255]);
    setPx(src, 1, 1, CLEAR);

    const h = flipPixels(src, 'horizontal');
    expect(px(h, 0, 0)).toEqual(BLUE);
    expect(px(h, 1, 0)).toEqual(RED);
    expect(px(h, 0, 1)).toEqual(CLEAR);
    expect(px(h, 1, 1)).toEqual([0, 255, 0, 255]);

    const v = flipPixels(src, 'vertical');
    expect(px(v, 0, 0)).toEqual([0, 255, 0, 255]);
    expect(px(v, 0, 1)).toEqual(RED);
    expect(px(v, 1, 1)).toEqual(BLUE);
  });

  test('rotate90Pixels swaps dimensions and maps pixels in both directions', () => {
    // One row [R, B] viewed as a 2x1 image.
    const row: PixelBuffer = { width: 2, height: 1, data: new Uint8ClampedArray(8) };
    setPx(row, 0, 0, RED);
    setPx(row, 1, 0, BLUE);

    const cw = rotate90Pixels(row, true);
    expect(cw.width).toBe(1);
    expect(cw.height).toBe(2);
    expect(px(cw, 0, 0)).toEqual(RED);
    expect(px(cw, 0, 1)).toEqual(BLUE);

    const ccw = rotate90Pixels(row, false);
    expect(ccw.width).toBe(1);
    expect(ccw.height).toBe(2);
    expect(px(ccw, 0, 0)).toEqual(BLUE);
    expect(px(ccw, 0, 1)).toEqual(RED);

    // Four cw rotations return to the original.
    let roundTrip = rotate90Pixels(cw, true);
    roundTrip = rotate90Pixels(roundTrip, true);
    roundTrip = rotate90Pixels(roundTrip, true);
    expect(roundTrip.width).toBe(2);
    expect(roundTrip.height).toBe(1);
    expect(px(roundTrip, 0, 0)).toEqual(RED);
    expect(px(roundTrip, 1, 0)).toEqual(BLUE);
  });

  test('compositeTransformedPixels scales with hard pixel edges', () => {
    const src = pixelBuffer(2, 1, RED);
    const dest = pixelBuffer(8, 4, CLEAR);
    // 2x1 source stretched 4x to 8x4 filling the destination.
    compositeTransformedPixels(dest, src, { cx: 4, cy: 2, width: 8, height: 4, angle: 0 });
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 8; x++) {
        expect(px(dest, x, y)).toEqual(RED);
      }
    }
  });

  test('compositeTransformedPixels maps translucency and skips transparent source pixels', () => {
    const src: PixelBuffer = { width: 2, height: 1, data: new Uint8ClampedArray(8) };
    setPx(src, 0, 0, [255, 0, 0, 255]);
    setPx(src, 1, 0, CLEAR);
    const dest = pixelBuffer(4, 2, BLUE);
    compositeTransformedPixels(dest, src, { cx: 2, cy: 1, width: 4, height: 2, angle: 0 });
    for (let y = 0; y < 2; y++) {
      expect(px(dest, 0, y)).toEqual(RED);
      expect(px(dest, 1, y)).toEqual(RED);
      // Transparent source half leaves the destination untouched.
      expect(px(dest, 2, y)).toEqual(BLUE);
      expect(px(dest, 3, y)).toEqual(BLUE);
    }

    const halfSrc = pixelBuffer(1, 1, [255, 0, 0, 128]);
    const halfDest = pixelBuffer(1, 1, BLUE);
    compositeTransformedPixels(halfDest, halfSrc, { cx: 0.5, cy: 0.5, width: 1, height: 1, angle: 0 });
    const blended = px(halfDest, 0, 0);
    expect(blended[0]).toBeGreaterThan(100);
    expect(blended[2]).toBeGreaterThan(100);
    expect(blended[3]).toBe(255);
  });

  test('compositeTransformedPixels rotates 90° clockwise with a half-open pixel footprint', () => {
    // 4x2 source: left half red, right half blue.
    const src: PixelBuffer = { width: 4, height: 2, data: new Uint8ClampedArray(32) };
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 2; x++) {
        setPx(src, x, y, RED);
        setPx(src, x + 2, y, BLUE);
      }
    }
    const dest = pixelBuffer(8, 8, CLEAR);
    // Rotating clockwise puts the red (left) half on top and blue on the bottom.
    compositeTransformedPixels(dest, src, { cx: 4, cy: 4, width: 2, height: 4, angle: Math.PI / 2 });
    let found = 0;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const p = px(dest, x, y);
        if (p[3] === 0) continue;
        found++;
        if (y < 4) expect(p).toEqual(RED);
        else expect(p).toEqual(BLUE);
      }
    }
    expect(found).toBe(8);
  });
});
