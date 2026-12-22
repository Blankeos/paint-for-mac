import type { Point, Rect } from './paint';

export type Transform = {
  cx: number;
  cy: number;
  width: number;
  height: number;
  angle: number;
};

export type ScaleHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const SCALE_HANDLES: readonly ScaleHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
export const MIN_TRANSFORM_SIZE = 1;

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

export function radiansToDegrees(angle: number): number {
  return (angle * 180) / Math.PI;
}

export function snapAngle(angle: number, stepDegrees = 15): number {
  const step = (stepDegrees * Math.PI) / 180;
  return Math.round(angle / step) * step;
}

export function rotateVec(x: number, y: number, angle: number): Point {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: x * c - y * s, y: x * s + y * c };
}

function toWorld(t: Transform, localX: number, localY: number): Point {
  const p = rotateVec(localX, localY, t.angle);
  return { x: t.cx + p.x, y: t.cy + p.y };
}

export function transformCorners(t: Transform): [Point, Point, Point, Point] {
  const hw = t.width / 2;
  const hh = t.height / 2;
  return [toWorld(t, -hw, -hh), toWorld(t, hw, -hh), toWorld(t, hw, hh), toWorld(t, -hw, hh)];
}

export function transformBounds(t: Transform): Rect {
  const corners = transformCorners(t);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of corners) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function pointInTransform(point: Point, t: Transform): boolean {
  const local = rotateVec(point.x - t.cx, point.y - t.cy, -t.angle);
  return Math.abs(local.x) <= t.width / 2 && Math.abs(local.y) <= t.height / 2;
}

export function selectionToTransform(rect: Rect): Transform {
  return {
    cx: rect.x + rect.w / 2,
    cy: rect.y + rect.h / 2,
    width: Math.max(MIN_TRANSFORM_SIZE, rect.w),
    height: Math.max(MIN_TRANSFORM_SIZE, rect.h),
    angle: 0,
  };
}

export function moveTransform(start: Transform, dx: number, dy: number): Transform {
  return { ...start, cx: start.cx + dx, cy: start.cy + dy };
}

export function angleFromPointer(start: Transform, pointer: Point): number {
  // Rotation handle starts above top-center: most natural zero is straight up.
  return normalizeAngle(Math.atan2(pointer.y - start.cy, pointer.x - start.cx) + Math.PI / 2);
}

/**
 * Scales a transform from one of its eight handles. The opposite edge/corner stays fixed.
 * Corner handles preserve aspect ratio unless proportional is false; edge handles change one axis.
 */
export function scaleTransform(
  start: Transform,
  handle: ScaleHandle,
  pointer: Point,
  options: { proportional?: boolean; minSize?: number } = {}
): Transform {
  const minSize = options.minSize ?? MIN_TRANSFORM_SIZE;
  const proportional = options.proportional !== false;
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  const cos = Math.cos(start.angle);
  const sin = Math.sin(start.angle);

  const anchorLocalX = -sx * (start.width / 2);
  const anchorLocalY = -sy * (start.height / 2);
  const anchorX = start.cx + anchorLocalX * cos - anchorLocalY * sin;
  const anchorY = start.cy + anchorLocalX * sin + anchorLocalY * cos;

  const dx = pointer.x - anchorX;
  const dy = pointer.y - anchorY;
  const localX = dx * cos + dy * sin;
  const localY = -dx * sin + dy * cos;

  let width = sx !== 0 ? Math.max(minSize, localX * sx) : start.width;
  let height = sy !== 0 ? Math.max(minSize, localY * sy) : start.height;

  if (sx !== 0 && sy !== 0 && proportional) {
    const rawW = localX * sx;
    const rawH = localY * sy;
    const factor = Math.max(
      minSize / start.width,
      minSize / start.height,
      (rawW / start.width + rawH / start.height) / 2
    );
    width = start.width * factor;
    height = start.height * factor;
  }

  width = Math.max(minSize, width);
  height = Math.max(minSize, height);

  const centerLocalX = sx !== 0 ? sx * (width / 2) : 0;
  const centerLocalY = sy !== 0 ? sy * (height / 2) : 0;
  return {
    cx: anchorX + centerLocalX * cos - centerLocalY * sin,
    cy: anchorY + centerLocalX * sin + centerLocalY * cos,
    width,
    height,
    angle: start.angle,
  };
}

export type PixelBuffer = { width: number; height: number; data: Uint8ClampedArray };

export function flipPixels(src: PixelBuffer, axis: 'horizontal' | 'vertical'): PixelBuffer {
  const out = new Uint8ClampedArray(src.data.length);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const dx = axis === 'horizontal' ? src.width - 1 - x : x;
      const dy = axis === 'vertical' ? src.height - 1 - y : y;
      const si = (y * src.width + x) * 4;
      const di = (dy * src.width + dx) * 4;
      out[di] = src.data[si];
      out[di + 1] = src.data[si + 1];
      out[di + 2] = src.data[si + 2];
      out[di + 3] = src.data[si + 3];
    }
  }
  return { width: src.width, height: src.height, data: out };
}

/** Rotates pixels 90° clockwise (cw=true) or counterclockwise (ccw=false). */
export function rotate90Pixels(src: PixelBuffer, cw: boolean): PixelBuffer {
  const outW = src.height;
  const outH = src.width;
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const dx = cw ? src.height - 1 - y : y;
      const dy = cw ? x : src.width - 1 - x;
      const si = (y * src.width + x) * 4;
      const di = (dy * outW + dx) * 4;
      out[di] = src.data[si];
      out[di + 1] = src.data[si + 1];
      out[di + 2] = src.data[si + 2];
      out[di + 3] = src.data[si + 3];
    }
  }
  return { width: outW, height: outH, data: out };
}

/**
 * Composites `src` into `dest` using `transform` with nearest-neighbor sampling.
 * `dest` is in document coordinates; the transformed rectangle maps the full source
 * canvas onto the box centre/width/height/angle. Modifies dest.data in place.
 */
export function compositeTransformedPixels(
  dest: PixelBuffer,
  src: PixelBuffer,
  transform: Transform
): void {
  const bounds = transformBounds(transform);
  const x0 = Math.max(0, Math.floor(bounds.x));
  const y0 = Math.max(0, Math.floor(bounds.y));
  const x1 = Math.min(dest.width, Math.ceil(bounds.x + bounds.w));
  const y1 = Math.min(dest.height, Math.ceil(bounds.y + bounds.h));
  if (x1 <= x0 || y1 <= y0) return;

  const cos = Math.cos(-transform.angle);
  const sin = Math.sin(-transform.angle);
  const { width: sw, height: sh, data: srcData } = src;
  const dw = dest.width;
  const destData = dest.data;

  for (let y = y0; y < y1; y++) {
    const dy = y + 0.5 - transform.cy;
    for (let x = x0; x < x1; x++) {
      const dx = x + 0.5 - transform.cx;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const u = lx / transform.width + 0.5;
      const v = ly / transform.height + 0.5;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const sx = Math.min(sw - 1, Math.max(0, Math.floor(u * sw)));
      const sy = Math.min(sh - 1, Math.max(0, Math.floor(v * sh)));
      const si = (sy * sw + sx) * 4;
      const sa = srcData[si + 3] / 255;
      if (sa <= 0) continue;
      const di = (y * dw + x) * 4;
      if (sa >= 1) {
        destData[di] = srcData[si];
        destData[di + 1] = srcData[si + 1];
        destData[di + 2] = srcData[si + 2];
        destData[di + 3] = 255;
        continue;
      }
      const da = destData[di + 3] / 255;
      const outA = sa + da * (1 - sa);
      for (let c = 0; c < 3; c++) {
        destData[di + c] =
          (srcData[si + c] * sa + destData[di + c] * da * (1 - sa)) / (outA || 1);
      }
      destData[di + 3] = Math.round(outA * 255);
    }
  }
}
