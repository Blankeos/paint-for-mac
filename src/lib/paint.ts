export type ToolId =
  | 'select'
  | 'hand'
  | 'pencil'
  | 'brush'
  | 'eraser'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'fill'
  | 'eyedropper'
  | 'text';

export type Background = 'white' | 'transparent';
export type ShapeStyle = 'outline' | 'filled';
export type Anchor = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type RGBA = { r: number; g: number; b: number; a: number };

export const CANVAS_LIMITS = {
  min: 16,
  max: 3000,
  maxPixels: 6_000_000,
} as const;

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 32;

export const CANVAS_PRESETS = [
  { label: '800 × 600', note: 'Classic', width: 800, height: 600 },
  { label: '1024 × 768', note: 'XGA', width: 1024, height: 768 },
  { label: '1440 × 900', note: 'Wide', width: 1440, height: 900 },
  { label: '1080 × 1080', note: 'Square', width: 1080, height: 1080 },
  { label: '1920 × 1080', note: 'Full HD', width: 1920, height: 1080 },
] as const;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export type TextFont = 'sans' | 'serif' | 'mono';

export type TextOptions = {
  font: TextFont;
  size: number;
  bold: boolean;
  italic: boolean;
};

export const TEXT_SIZE = {
  min: 10,
  max: 120,
  default: 32,
} as const;

export const TEXT_FONTS: readonly { id: TextFont; label: string; stack: string }[] = [
  {
    id: 'sans',
    label: 'Sans',
    stack: "system-ui, -apple-system, BlinkMacSystemFont, 'Helvetica Neue', 'Segoe UI', sans-serif",
  },
  {
    id: 'serif',
    label: 'Serif',
    stack: "'Iowan Old Style', Georgia, 'Times New Roman', serif",
  },
  {
    id: 'mono',
    label: 'Mono',
    stack: "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace",
  },
];

export const DEFAULT_TEXT_OPTIONS: TextOptions = {
  font: 'sans',
  size: TEXT_SIZE.default,
  bold: false,
  italic: false,
};

export function isTextFont(value: unknown): value is TextFont {
  return value === 'sans' || value === 'serif' || value === 'mono';
}

export function clampTextSize(value: number): number {
  if (!Number.isFinite(value)) return TEXT_SIZE.default;
  return Math.round(clamp(value, TEXT_SIZE.min, TEXT_SIZE.max));
}

export function textFontStack(font: TextFont): string {
  return (TEXT_FONTS.find((entry) => entry.id === font) ?? TEXT_FONTS[0]).stack;
}

export function textFontLabel(font: TextFont): string {
  return (TEXT_FONTS.find((entry) => entry.id === font) ?? TEXT_FONTS[0]).label;
}

export function normalizeTextOptions(input?: Partial<TextOptions> | null): TextOptions {
  return {
    font: isTextFont(input?.font) ? input.font : DEFAULT_TEXT_OPTIONS.font,
    size:
      input && typeof input.size === 'number'
        ? clampTextSize(input.size)
        : DEFAULT_TEXT_OPTIONS.size,
    bold: Boolean(input?.bold),
    italic: Boolean(input?.italic),
  };
}

/** Canvas/CSS `font` shorthand for the chosen text options. */
export function textFontCss(options: TextOptions): string {
  const normalized = normalizeTextOptions(options);
  const style = normalized.italic ? 'italic ' : '';
  const weight = normalized.bold ? '700 ' : '400 ';
  return `${style}${weight}${normalized.size}px ${textFontStack(normalized.font)}`;
}

export function textLineHeight(size: number): number {
  const safe = clampTextSize(size);
  return Math.max(safe + 2, Math.round(safe * 1.25));
}

export function splitTextLines(text: string): string[] {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
}

export type TextBlockLayout = {
  lines: string[];
  lineHeight: number;
  width: number;
  height: number;
};

/** Lays out the lines of a text block using a caller-supplied line measurer. */
export function layoutTextBlock(
  text: string,
  size: number,
  measure: (line: string) => number
): TextBlockLayout {
  const lines = splitTextLines(text);
  const safeSize = clampTextSize(size);
  const lineHeight = textLineHeight(safeSize);
  let width = 0;
  for (const line of lines) {
    const measured = measure(line);
    if (Number.isFinite(measured) && measured > width) width = measured;
  }
  return { lines, lineHeight, width, height: lines.length * lineHeight };
}

/** True when the text block would leave at least one visible glyph. */
export function textHasInk(text: string): boolean {
  return splitTextLines(text).some((line) => line.trim().length > 0);
}

export type TextViewport = { zoom: number; panX: number; panY: number };

export type TextOverlayPlacement = {
  left: number;
  top: number;
  fontSize: number;
  lineHeight: number;
};

/** Where the inline editor sits over the canvas, in workspace pixels. */
export function textOverlayPlacement(
  anchor: Point,
  view: TextViewport,
  size: number
): TextOverlayPlacement {
  const safeSize = clampTextSize(size);
  const zoom = Number.isFinite(view.zoom) && view.zoom > 0 ? view.zoom : 1;
  return {
    left: view.panX + anchor.x * zoom,
    top: view.panY + anchor.y * zoom,
    fontSize: safeSize * zoom,
    lineHeight: textLineHeight(safeSize) * zoom,
  };
}

/** Accepts `#abc`, `abc`, `#aabbcc` or `aabbcc`; returns lowercase `#rrggbb` or null. */
export function normalizeHex(input: string): string | null {
  let value = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(value)) {
    value = value
      .split('')
      .map((char) => char + char)
      .join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return null;
  return `#${value.toLowerCase()}`;
}

export function hexToRgba(hex: string): RGBA {
  const normalized = normalizeHex(hex) ?? '#000000';
  return {
    r: parseInt(normalized.slice(1, 3), 16),
    g: parseInt(normalized.slice(3, 5), 16),
    b: parseInt(normalized.slice(5, 7), 16),
    a: 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (channel: number) =>
    clamp(Math.round(channel), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Relative luminance (WCAG) in the 0..1 range. */
export function luminance(hex: string): number {
  const { r, g, b } = hexToRgba(hex);
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function isLightColor(hex: string): boolean {
  return luminance(hex) > 0.55;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function validateCanvasSize(width: number, height: number): string | null {
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    return 'Enter a width and a height.';
  }
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    return 'Width and height must be whole numbers.';
  }
  if (width < CANVAS_LIMITS.min || height < CANVAS_LIMITS.min) {
    return `Minimum size is ${CANVAS_LIMITS.min} × ${CANVAS_LIMITS.min} px.`;
  }
  if (width > CANVAS_LIMITS.max || height > CANVAS_LIMITS.max) {
    return `Maximum side length is ${CANVAS_LIMITS.max.toLocaleString('en-US')} px.`;
  }
  if (width * height > CANVAS_LIMITS.maxPixels) {
    return `That is over ${(CANVAS_LIMITS.maxPixels / 1_000_000).toFixed(0)} megapixels. Try something a little smaller.`;
  }
  return null;
}

export function normalizeRect(a: Point, b: Point): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/** Applies Shift constraints for line (45° snap), rectangle (square) and ellipse (circle). */
export function constrainEnd(
  tool: 'line' | 'rect' | 'ellipse',
  start: Point,
  end: Point,
  shift: boolean
): Point {
  if (!shift) return { x: end.x, y: end.y };
  const dx = end.x - start.x;
  const dy = end.y - start.y;

  if (tool === 'line') {
    const length = Math.hypot(dx, dy);
    if (length === 0) return { x: end.x, y: end.y };
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    return {
      x: start.x + Math.cos(angle) * length,
      y: start.y + Math.sin(angle) * length,
    };
  }

  const size = Math.max(Math.abs(dx), Math.abs(dy));
  const signX = dx < 0 ? -1 : 1;
  const signY = dy < 0 ? -1 : 1;
  return { x: start.x + signX * size, y: start.y + signY * size };
}

export type ResizePlacement = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
};

/**
 * Works out which part of the source to keep and where it lands when the canvas is resized.
 * The anchor behaves like a 3×3 grid: artwork stays pinned to the chosen corner/edge/center.
 */
export function resizePlacement(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  anchor: Anchor
): ResizePlacement {
  const ax = anchor[1] === 'l' ? 0 : anchor[1] === 'r' ? 1 : 0.5;
  const ay = anchor[0] === 't' ? 0 : anchor[0] === 'b' ? 1 : 0.5;
  const sw = Math.min(srcW, dstW);
  const sh = Math.min(srcH, dstH);
  return {
    sx: Math.round(ax * (srcW - sw)),
    sy: Math.round(ay * (srcH - sh)),
    sw,
    sh,
    dx: Math.round(ax * (dstW - sw)),
    dy: Math.round(ay * (dstH - sh)),
  };
}

/** Scales an image down (never up) so it fits inside the canvas limits. */
export function fitImageWithin(
  width: number,
  height: number,
  maxDim: number = CANVAS_LIMITS.max,
  maxPixels: number = CANVAS_LIMITS.maxPixels
): { width: number; height: number; scaled: boolean } {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    !Number.isFinite(maxDim) ||
    !Number.isFinite(maxPixels) ||
    maxDim <= 0 ||
    maxPixels <= 0
  ) {
    return { width: 0, height: 0, scaled: false };
  }
  let scale = Math.min(1, maxDim / width, maxDim / height);
  if (width * height * scale * scale > maxPixels) {
    scale = Math.min(scale, Math.sqrt(maxPixels / (width * height)));
  }
  if (scale >= 1) return { width: Math.round(width), height: Math.round(height), scaled: false };
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
    scaled: true,
  };
}

/**
 * Iterative flood fill. Mutates `data` in place and returns true if anything changed.
 * A pixel joins the region when every channel is within `tolerance` of the start pixel.
 */
export function floodFill(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  startX: number,
  startY: number,
  fill: RGBA,
  tolerance: number = 32
): boolean {
  if (!Number.isFinite(startX) || !Number.isFinite(startY)) return false;
  const x0 = Math.floor(startX);
  const y0 = Math.floor(startY);
  if (x0 < 0 || y0 < 0 || x0 >= width || y0 >= height) return false;

  const startIndex = y0 * width + x0;
  const p = startIndex * 4;
  const sr = data[p];
  const sg = data[p + 1];
  const sb = data[p + 2];
  const sa = data[p + 3];

  if (sr === fill.r && sg === fill.g && sb === fill.b && sa === fill.a) return false;

  const tol = Number.isFinite(tolerance) ? Math.max(0, tolerance) : 0;
  const visited = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  let top = 0;

  const matches = (index: number) => {
    const i = index * 4;
    return (
      Math.abs(data[i] - sr) <= tol &&
      Math.abs(data[i + 1] - sg) <= tol &&
      Math.abs(data[i + 2] - sb) <= tol &&
      Math.abs(data[i + 3] - sa) <= tol
    );
  };

  const paint = (index: number) => {
    visited[index] = 1;
    const i = index * 4;
    data[i] = fill.r;
    data[i + 1] = fill.g;
    data[i + 2] = fill.b;
    data[i + 3] = fill.a;
    stack[top++] = index;
  };

  paint(startIndex);

  while (top > 0) {
    const index = stack[--top];
    const x = index % width;
    const y = (index / width) | 0;

    if (x > 0) {
      const n = index - 1;
      if (!visited[n] && matches(n)) paint(n);
    }
    if (x < width - 1) {
      const n = index + 1;
      if (!visited[n] && matches(n)) paint(n);
    }
    if (y > 0) {
      const n = index - width;
      if (!visited[n] && matches(n)) paint(n);
    }
    if (y < height - 1) {
      const n = index + width;
      if (!visited[n] && matches(n)) paint(n);
    }
  }

  return true;
}

/** True when every pixel is the document background (opaque white or fully transparent). */
export function isCanvasBlank(data: Uint8ClampedArray, background: Background): boolean {
  if (background === 'transparent') {
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 0) return false;
    }
    return true;
  }
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255 || data[i + 3] !== 255) {
      return false;
    }
  }
  return true;
}

export function fileStem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return stem.trim() || 'Untitled';
}

export function safeFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[-. ]+|[-. ]+$/g, '');
  return cleaned || 'untitled';
}
