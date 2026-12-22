import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { PaintEngine, type EngineState, type ToastTone } from './engine';
import {
  DEFAULT_TEXT_OPTIONS,
  textFontStack,
  textLineHeight,
  type Anchor,
  type Background,
  type Point,
  type ShapeStyle,
  type TextOptions,
  type ToolId,
} from './paint';

type Listener = (event: Record<string, unknown>) => void;

type PathCall = { op: string; args: number[] };
type PixelSource = { width: number; height: number; data: Uint8ClampedArray };

class FakeContext {
  fillStyle = '#000000';
  strokeStyle = '#000000';
  lineWidth = 1;
  lineCap = 'butt';
  lineJoin = 'miter';
  globalAlpha = 1;
  globalCompositeOperation = 'source-over';
  imageSmoothingEnabled = false;
  imageSmoothingQuality = 'low';
  shadowColor = '';
  shadowBlur = 0;
  shadowOffsetY = 0;
  lineDashOffset = 0;
  font = '10px sans-serif';
  textAlign = 'left';
  textBaseline = 'alphabetic';

  currentPath: PathCall[] = [];
  strokes: PathCall[][] = [];
  fills: PathCall[][] = [];
  texts: Array<{
    text: string;
    x: number;
    y: number;
    font: string;
    fillStyle: string;
    textAlign: string;
    textBaseline: string;
  }> = [];
  private saved: Array<Record<string, unknown>> = [];

  constructor(private readonly canvas: FakeCanvas) {}

  save() {
    this.saved.push({
      fillStyle: this.fillStyle,
      strokeStyle: this.strokeStyle,
      lineWidth: this.lineWidth,
      lineCap: this.lineCap,
      lineJoin: this.lineJoin,
      globalAlpha: this.globalAlpha,
      globalCompositeOperation: this.globalCompositeOperation,
      imageSmoothingEnabled: this.imageSmoothingEnabled,
      imageSmoothingQuality: this.imageSmoothingQuality,
      shadowColor: this.shadowColor,
      shadowBlur: this.shadowBlur,
      shadowOffsetY: this.shadowOffsetY,
      lineDashOffset: this.lineDashOffset,
      font: this.font,
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
    });
  }

  restore() {
    const state = this.saved.pop();
    if (state) Object.assign(this, state);
  }

  private color(): [number, number, number, number] | null {
    const match = /^#([0-9a-f]{6})$/i.exec(String(this.fillStyle).trim());
    if (!match) return null;
    const value = parseInt(match[1], 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255, 255];
  }

  private fontPx(): number {
    const match = /(\d+(?:\.\d+)?)px/.exec(this.font);
    return match ? Number(match[1]) : 10;
  }

  measureText(text: string) {
    return { width: String(text).length * this.fontPx() * 0.55 } as TextMetrics;
  }

  fillText(text: string, x: number, y: number, _maxWidth?: number) {
    this.texts.push({
      text: String(text),
      x,
      y,
      font: this.font,
      fillStyle: String(this.fillStyle),
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
    });
    // Approximate glyph coverage as solid blocks so pixel/history assertions can observe text.
    const color = this.color();
    if (!color) return;
    const size = this.fontPx();
    const advance = size * 0.55;
    let cursor = x;
    for (const char of String(text)) {
      if (char !== ' ' && char !== '\t') {
        this.writeRect(cursor, y, Math.max(1, advance * 0.75), Math.max(1, size * 0.8), color);
      }
      cursor += advance;
    }
  }

  fillRect(x: number, y: number, w: number, h: number) {
    const color = this.color();
    if (!color) return;
    this.writeRect(x, y, w, h, color);
  }

  clearRect(x: number, y: number, w: number, h: number) {
    this.writeRect(x, y, w, h, [0, 0, 0, 0]);
  }

  private writeRect(x: number, y: number, w: number, h: number, color: number[]) {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const pixels = this.canvas.pixels;
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(cw, Math.ceil(x + w));
    const y1 = Math.min(ch, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const i = (py * cw + px) * 4;
        pixels[i] = color[0];
        pixels[i + 1] = color[1];
        pixels[i + 2] = color[2];
        pixels[i + 3] = color[3];
      }
    }
  }

  private sourceOf(source: unknown): PixelSource | null {
    if (source instanceof FakeCanvas) {
      return { width: source.width, height: source.height, data: source.pixels };
    }
    if (source && typeof source === 'object') {
      const candidate = source as Partial<PixelSource> & { data?: unknown };
      if (
        typeof candidate.width === 'number' &&
        typeof candidate.height === 'number' &&
        candidate.data instanceof Uint8ClampedArray
      ) {
        return { width: candidate.width, height: candidate.height, data: candidate.data };
      }
    }
    return null;
  }

  drawImage(source: unknown, ...args: number[]) {
    const info = this.sourceOf(source);
    if (!info) return;
    let sx = 0;
    let sy = 0;
    let sw = info.width;
    let sh = info.height;
    let dx: number;
    let dy: number;
    let dw: number;
    let dh: number;
    if (args.length === 2) {
      [dx, dy] = args;
      dw = sw;
      dh = sh;
    } else if (args.length === 4) {
      [dx, dy, dw, dh] = args;
    } else if (args.length === 8) {
      [sx, sy, sw, sh, dx, dy, dw, dh] = args;
    } else {
      return;
    }
    if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;

    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const dest = this.canvas.pixels;
    const x0 = Math.max(0, Math.floor(dx));
    const y0 = Math.max(0, Math.floor(dy));
    const x1 = Math.min(cw, Math.ceil(dx + dw));
    const y1 = Math.min(ch, Math.ceil(dy + dh));
    for (let py = y0; py < y1; py++) {
      const srcY = Math.floor(sy + ((py + 0.5 - dy) / dh) * sh);
      if (srcY < sy || srcY >= sy + sh) continue;
      for (let px = x0; px < x1; px++) {
        const srcX = Math.floor(sx + ((px + 0.5 - dx) / dw) * sw);
        if (srcX < sx || srcX >= sx + sw) continue;
        const si = (srcY * info.width + srcX) * 4;
        const di = (py * cw + px) * 4;
        const sa = (info.data[si + 3] / 255) * this.globalAlpha;
        if (sa === 0) continue;
        if (this.globalCompositeOperation === 'destination-out') {
          dest[di + 3] = Math.round(dest[di + 3] * (1 - sa));
          if (dest[di + 3] === 0) {
            dest[di] = 0;
            dest[di + 1] = 0;
            dest[di + 2] = 0;
          }
          continue;
        }
        if (sa === 1) {
          dest[di] = info.data[si];
          dest[di + 1] = info.data[si + 1];
          dest[di + 2] = info.data[si + 2];
          dest[di + 3] = 255;
          continue;
        }
        const da = dest[di + 3] / 255;
        const outA = sa + da * (1 - sa);
        for (let c = 0; c < 3; c++) {
          dest[di + c] =
            (info.data[si + c] * sa + dest[di + c] * da * (1 - sa)) / (outA || 1);
        }
        dest[di + 3] = Math.round(outA * 255);
      }
    }
  }

  getImageData(sx: number, sy: number, sw: number, sh: number) {
    const data = new Uint8ClampedArray(sw * sh * 4);
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const pixels = this.canvas.pixels;
    for (let y = 0; y < sh; y++) {
      const py = sy + y;
      if (py < 0 || py >= ch) continue;
      for (let x = 0; x < sw; x++) {
        const px = sx + x;
        if (px < 0 || px >= cw) continue;
        const si = (py * cw + px) * 4;
        const di = (y * sw + x) * 4;
        data[di] = pixels[si];
        data[di + 1] = pixels[si + 1];
        data[di + 2] = pixels[si + 2];
        data[di + 3] = pixels[si + 3];
      }
    }
    return { data, width: sw, height: sh, colorSpace: 'srgb' } as unknown as ImageData;
  }

  putImageData(image: ImageData, dx: number, dy: number) {
    const source = image as unknown as PixelSource;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const dest = this.canvas.pixels;
    for (let y = 0; y < source.height; y++) {
      const py = dy + y;
      if (py < 0 || py >= ch) continue;
      for (let x = 0; x < source.width; x++) {
        const px = dx + x;
        if (px < 0 || px >= cw) continue;
        const si = (y * source.width + x) * 4;
        const di = (py * cw + px) * 4;
        dest[di] = source.data[si];
        dest[di + 1] = source.data[si + 1];
        dest[di + 2] = source.data[si + 2];
        dest[di + 3] = source.data[si + 3];
      }
    }
  }

  beginPath() {
    this.currentPath = [];
  }
  moveTo(x: number, y: number) {
    this.currentPath.push({ op: 'moveTo', args: [x, y] });
  }
  lineTo(x: number, y: number) {
    this.currentPath.push({ op: 'lineTo', args: [x, y] });
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
    this.currentPath.push({ op: 'quadraticCurveTo', args: [cx, cy, x, y] });
  }
  arc(...args: number[]) {
    this.currentPath.push({ op: 'arc', args });
  }
  ellipse(...args: number[]) {
    this.currentPath.push({ op: 'ellipse', args });
  }
  rect(...args: number[]) {
    this.currentPath.push({ op: 'rect', args });
  }
  stroke() {
    this.strokes.push(this.currentPath.slice());
  }
  fill() {
    this.fills.push(this.currentPath.slice());
  }
  strokeRect(...args: number[]) {
    this.strokes.push([{ op: 'strokeRect', args }]);
  }
  clip() {}
  setTransform() {}
  translate() {}
  scale() {}
  rotate() {}
  setLineDash() {}
  createPattern() {
    return {};
  }
}

class FakeCanvas {
  private _width = 300;
  private _height = 150;
  private _pixels = new Uint8ClampedArray(300 * 150 * 4);
  readonly style: Record<string, string> = { cursor: '' };
  readonly listeners = new Map<string, Set<Listener>>();
  readonly captured = new Set<number>();
  readonly ctx: FakeContext = new FakeContext(this);
  rect = { left: 0, top: 0, width: 400, height: 250 };
  focused = false;

  constructor(width = 300, height = 150) {
    this.width = width;
    this.height = height;
  }

  get width() {
    return this._width;
  }
  set width(value: number) {
    this._width = value;
    this.allocate();
  }
  get height() {
    return this._height;
  }
  set height(value: number) {
    this._height = value;
    this.allocate();
  }
  get pixels() {
    return this._pixels;
  }
  private allocate() {
    this._pixels = new Uint8ClampedArray(Math.max(0, this._width * this._height * 4));
  }

  getContext(type: string) {
    if (type !== '2d') return null;
    return this.ctx as unknown as CanvasRenderingContext2D;
  }
  getBoundingClientRect() {
    return {
      left: this.rect.left,
      top: this.rect.top,
      width: this.rect.width,
      height: this.rect.height,
      right: this.rect.left + this.rect.width,
      bottom: this.rect.top + this.rect.height,
      x: this.rect.left,
      y: this.rect.top,
      toJSON() {},
    } as DOMRect;
  }
  focus() {
    this.focused = true;
  }
  addEventListener(type: string, listener: Listener) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }
  removeEventListener(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener);
  }
  dispatch(type: string, event: Record<string, unknown> = {}) {
    const payload: Record<string, unknown> = {
      preventDefault() {},
      stopPropagation() {},
      ...event,
    };
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(payload);
  }
  setPointerCapture(pointerId: number) {
    this.captured.add(pointerId);
  }
  releasePointerCapture(pointerId: number) {
    this.captured.delete(pointerId);
  }
  hasPointerCapture(pointerId: number) {
    return this.captured.has(pointerId);
  }
  toBlob(callback: (blob: Blob | null) => void, type = 'image/png') {
    callback(new Blob([new Uint8Array(this._pixels)], { type }));
  }
}

class FakeDocument {
  readonly created: FakeCanvas[] = [];
  createElement(tag: string) {
    if (tag !== 'canvas') throw new Error(`Unsupported element: ${tag}`);
    const canvas = new FakeCanvas();
    this.created.push(canvas);
    return canvas as unknown as HTMLCanvasElement;
  }
}

type FakeBitmap = { width: number; height: number; data: Uint8ClampedArray; close(): void };

function makeBitmap(width: number, height: number, rgba: [number, number, number, number]): FakeBitmap {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rgba[0];
    data[i * 4 + 1] = rgba[1];
    data[i * 4 + 2] = rgba[2];
    data[i * 4 + 3] = rgba[3];
  }
  return { width, height, data, close() {} };
}

let activeDoc = new FakeDocument();
let rafId = 0;
const rafQueue = new Map<number, FrameRequestCallback>();
const originalGlobals = new Map<string, PropertyDescriptor | undefined>();

function setGlobal(key: string, value: unknown) {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!originalGlobals.has(key)) {
    originalGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  g[key] = value;
}

beforeAll(() => {
  setGlobal('document', {
    createElement: (tag: string) => activeDoc.createElement(tag),
  });
  setGlobal('window', {
    devicePixelRatio: 1,
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
    addEventListener() {},
    removeEventListener() {},
  });
  setGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = ++rafId;
    rafQueue.set(id, callback);
    return id;
  });
  setGlobal('cancelAnimationFrame', (id: number) => {
    rafQueue.delete(id);
  });
  setGlobal('ResizeObserver', undefined);
  setGlobal('createImageBitmap', (source: { __bitmap?: FakeBitmap; __bitmapPromise?: Promise<FakeBitmap> }) => {
    if (source?.__bitmapPromise) return source.__bitmapPromise;
    if (source?.__bitmap) return Promise.resolve(source.__bitmap);
    return Promise.reject(new Error('Could not decode'));
  });
});

afterAll(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  for (const [key, descriptor] of originalGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete g[key];
  }
  originalGlobals.clear();
});

type EngineOptions = {
  tool: ToolId;
  color: string;
  size: number;
  shapeStyle: ShapeStyle;
  fillTolerance: number;
  text?: TextOptions;
};

type Harness = {
  engine: PaintEngine;
  canvas: FakeCanvas;
  doc: FakeDocument;
  state: () => EngineState;
  toasts: Array<{ message: string; tone?: ToastTone }>;
  picks: string[];
  options: EngineOptions;
  clientOf: (docX: number, docY: number) => { clientX: number; clientY: number };
  base: () => FakeCanvas;
  textStarts: Point[];
  textEnds: () => number;
};

function setup(overrides: Partial<EngineOptions> & {
  width?: number;
  height?: number;
  background?: Background;
  name?: string;
} = {}): Harness {
  activeDoc = new FakeDocument();
  const canvas = new FakeCanvas(400, 250);
  const doc = activeDoc;
  let latest: EngineState | null = null;
  const toasts: Array<{ message: string; tone?: ToastTone }> = [];
  const picks: string[] = [];
  const textStarts: Point[] = [];
  let textEndCount = 0;
  const options: EngineOptions = {
    tool: overrides.tool ?? 'rect',
    color: overrides.color ?? '#ff0000',
    size: overrides.size ?? 1,
    shapeStyle: overrides.shapeStyle ?? 'filled',
    fillTolerance: overrides.fillTolerance ?? 0,
    text: overrides.text ?? { ...DEFAULT_TEXT_OPTIONS },
  };
  const engine = new PaintEngine(canvas as unknown as HTMLCanvasElement, {
    ...options,
    initial: {
      width: overrides.width ?? 16,
      height: overrides.height ?? 16,
      background: overrides.background ?? 'white',
      name: overrides.name ?? 'Test',
    },
    onChange: (next) => {
      latest = next;
    },
    onToast: (message, tone) => {
      toasts.push({ message, tone });
    },
    onColorPick: (hex) => {
      picks.push(hex);
    },
    onTextStart: (point) => {
      textStarts.push(point);
    },
    onTextEnd: () => {
      textEndCount += 1;
    },
  });
  const state = () => {
    if (!latest) throw new Error('Engine has not emitted state');
    return latest;
  };
  const clientOf = (docX: number, docY: number) => {
    const current = state();
    return {
      clientX: canvas.rect.left + current.panX + docX * current.zoom,
      clientY: canvas.rect.top + current.panY + docY * current.zoom,
    };
  };
  return {
    engine,
    canvas,
    doc,
    state,
    toasts,
    picks,
    options,
    clientOf,
    base: () => (engine as unknown as { base: FakeCanvas }).base,
    textStarts,
    textEnds: () => textEndCount,
  };
}

function setTool(h: Harness, tool: ToolId, overrides: Partial<EngineOptions> = {}) {
  Object.assign(h.options, { tool, ...overrides });
  h.engine.setOptions({ ...h.options });
}

function pointer(
  canvas: FakeCanvas,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  client: { clientX: number; clientY: number },
  extra: Record<string, unknown> = {}
) {
  canvas.dispatch(type, {
    pointerId: 1,
    button: 0,
    clientX: client.clientX,
    clientY: client.clientY,
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    ...extra,
  });
}

function drag(
  h: Harness,
  from: { x: number; y: number },
  to: { x: number; y: number },
  end: 'pointerup' | 'pointercancel' = 'pointerup'
) {
  pointer(h.canvas, 'pointerdown', h.clientOf(from.x, from.y));
  pointer(h.canvas, 'pointermove', h.clientOf(to.x, to.y));
  pointer(h.canvas, end, h.clientOf(to.x, to.y));
}

function pixelAt(canvas: FakeCanvas, x: number, y: number): number[] {
  const i = (y * canvas.width + x) * 4;
  return [canvas.pixels[i], canvas.pixels[i + 1], canvas.pixels[i + 2], canvas.pixels[i + 3]];
}

function isWhite(pixel: number[]) {
  return pixel.length === 4 && pixel.every((channel) => channel === 255);
}

function isRed(pixel: number[]) {
  return pixel[0] === 255 && pixel[1] === 0 && pixel[2] === 0 && pixel[3] === 255;
}

describe('freehand strokes', () => {
  test('extends the stroke all the way to the pointerup point', () => {
    const h = setup({ tool: 'pencil', color: '#ff0000', size: 2 });
    pointer(h.canvas, 'pointerdown', h.clientOf(4, 4));
    pointer(h.canvas, 'pointerup', h.clientOf(10, 4));

    const strokes = h.base().ctx.strokes;
    expect(strokes.length).toBeGreaterThan(0);
    const last = strokes[strokes.length - 1];
    const curve = last[last.length - 1];
    expect(curve.op).toBe('quadraticCurveTo');
    expect(curve.args[2]).toBeCloseTo(10, 5);
    expect(curve.args[3]).toBeCloseTo(4, 5);
    expect(h.state().dirty).toBe(false); // fake context does not rasterize strokes
    h.engine.destroy();
  });

  test('continues from the last curve to the release point after moves', () => {
    const h = setup({ tool: 'pencil', color: '#ff0000', size: 2 });
    pointer(h.canvas, 'pointerdown', h.clientOf(4, 4));
    pointer(h.canvas, 'pointermove', h.clientOf(8, 4));
    pointer(h.canvas, 'pointerup', h.clientOf(12, 4));

    const strokes = h.base().ctx.strokes;
    const last = strokes[strokes.length - 1];
    expect(last[last.length - 1].op).toBe('quadraticCurveTo');
    expect(last[last.length - 1].args[2]).toBeCloseTo(12, 5);
    expect(last[last.length - 1].args[3]).toBeCloseTo(4, 5);
    h.engine.destroy();
  });

  test('pointercancel ends a freehand stroke at the last known point, not cancel coordinates', () => {
    const h = setup({ tool: 'pencil', color: '#ff0000', size: 2 });
    pointer(h.canvas, 'pointerdown', h.clientOf(4, 4));
    pointer(h.canvas, 'pointermove', h.clientOf(9, 4));
    pointer(h.canvas, 'pointercancel', { clientX: 9999, clientY: -9999 });

    const strokes = h.base().ctx.strokes;
    const last = strokes[strokes.length - 1];
    const curve = last[last.length - 1];
    expect(curve.op).toBe('quadraticCurveTo');
    expect(curve.args[2]).toBeCloseTo(9, 5);
    expect(curve.args[3]).toBeCloseTo(4, 5);

    // Interaction is over: a fresh drag is accepted.
    pointer(h.canvas, 'pointerdown', h.clientOf(2, 2));
    expect((h.engine as unknown as { mode: { kind: string } }).mode.kind).toBe('freehand');
    pointer(h.canvas, 'pointerup', h.clientOf(2, 2));
    h.engine.destroy();
  });
});

describe('cancelled pointer interactions', () => {
  test('pointercancel discards an uncommitted shape preview', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    pointer(h.canvas, 'pointerdown', h.clientOf(2, 2));
    pointer(h.canvas, 'pointermove', h.clientOf(12, 12));
    pointer(h.canvas, 'pointercancel', { clientX: 500, clientY: 400 });

    expect(isWhite(pixelAt(h.base(), 6, 6))).toBe(true);
    expect(h.state().canUndo).toBe(false);
    expect(h.state().dirty).toBe(false);
    expect((h.engine as unknown as { mode: { kind: string } }).mode.kind).toBe('idle');

    drag(h, { x: 2, y: 2 }, { x: 6, y: 6 });
    expect(isRed(pixelAt(h.base(), 4, 4))).toBe(true);
    expect(h.state().canUndo).toBe(true);
    expect(h.state().dirty).toBe(true);
    h.engine.destroy();
  });

  test('pointercancel during a selection move restores the pixels and clears the selection', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    drag(h, { x: 2, y: 2 }, { x: 5, y: 5 });
    expect(isRed(pixelAt(h.base(), 3, 3))).toBe(true);

    setTool(h, 'select');
    drag(h, { x: 1, y: 1 }, { x: 6, y: 6 });
    expect(h.state().hasSelection).toBe(true);

    pointer(h.canvas, 'pointerdown', h.clientOf(2, 2));
    pointer(h.canvas, 'pointermove', h.clientOf(9, 2));
    pointer(h.canvas, 'pointercancel', { clientX: 300, clientY: 200 });

    expect(h.state().hasSelection).toBe(false);
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(isRed(pixelAt(h.base(), 3, 3))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 9, 2))).toBe(true);

    // The cancelled move did not add a history entry: one undo removes the original square.
    h.engine.undo();
    expect(isWhite(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(h.state().dirty).toBe(false);
    expect(h.state().canUndo).toBe(false);
    h.engine.destroy();
  });
});

describe('history and document state', () => {
  test('no-op actions do not create history entries or dirty the document', () => {
    const eraser = setup({ tool: 'eraser', background: 'white' });
    pointer(eraser.canvas, 'pointerdown', eraser.clientOf(5, 5));
    pointer(eraser.canvas, 'pointerup', eraser.clientOf(5, 5));
    expect(eraser.state().canUndo).toBe(false);
    expect(eraser.state().dirty).toBe(false);
    eraser.engine.destroy();

    const deleteBlank = setup({ tool: 'select' });
    drag(deleteBlank, { x: 2, y: 2 }, { x: 6, y: 6 });
    expect(deleteBlank.state().hasSelection).toBe(true);
    expect(deleteBlank.engine.deleteSelection()).toBe(true);
    expect(deleteBlank.state().hasSelection).toBe(false);
    expect(deleteBlank.state().canUndo).toBe(false);
    expect(deleteBlank.state().dirty).toBe(false);
    expect(isWhite(pixelAt(deleteBlank.base(), 4, 4))).toBe(true);
    deleteBlank.engine.destroy();

    const moveBlank = setup({ tool: 'select' });
    drag(moveBlank, { x: 2, y: 2 }, { x: 6, y: 6 });
    drag(moveBlank, { x: 3, y: 3 }, { x: 9, y: 3 });
    expect(moveBlank.state().hasSelection).toBe(true);
    moveBlank.engine.applySelection();
    expect(moveBlank.state().hasSelection).toBe(false);
    expect(moveBlank.state().canUndo).toBe(false);
    expect(moveBlank.state().dirty).toBe(false);
    moveBlank.engine.destroy();
  });

  test('real edits still push history and dirty state round-trips through undo and redo', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    expect(h.state().dirty).toBe(false);
    expect(h.state().canUndo).toBe(false);

    drag(h, { x: 2, y: 2 }, { x: 6, y: 6 });
    expect(isRed(pixelAt(h.base(), 4, 4))).toBe(true);
    expect(h.state().dirty).toBe(true);
    expect(h.state().canUndo).toBe(true);
    expect(h.state().canRedo).toBe(false);

    h.engine.undo();
    expect(isWhite(pixelAt(h.base(), 4, 4))).toBe(true);
    expect(h.state().dirty).toBe(false);
    expect(h.state().canUndo).toBe(false);
    expect(h.state().canRedo).toBe(true);

    h.engine.redo();
    expect(isRed(pixelAt(h.base(), 4, 4))).toBe(true);
    expect(h.state().dirty).toBe(true);
    expect(h.state().canUndo).toBe(true);
    expect(h.state().canRedo).toBe(false);
    h.engine.destroy();
  });

  test('resize keeps anchor placement and undo/redo restores dimensions and pixels', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    drag(h, { x: 1, y: 1 }, { x: 3, y: 3 });
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);

    const anchor: Anchor = 'br';
    h.engine.resizeCanvas(24, 18, anchor);
    expect(h.state().width).toBe(24);
    expect(h.state().height).toBe(18);
    expect(isRed(pixelAt(h.base(), 10, 4))).toBe(true); // shifted by +8, +2
    expect(isWhite(pixelAt(h.base(), 2, 2))).toBe(true);

    h.engine.undo();
    expect(h.state().width).toBe(16);
    expect(h.state().height).toBe(16);
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);

    h.engine.redo();
    expect(h.state().width).toBe(24);
    expect(h.state().height).toBe(18);
    expect(isRed(pixelAt(h.base(), 10, 4))).toBe(true);
    expect(h.state().dirty).toBe(true);
    h.engine.destroy();
  });

  test('resize on a transparent background keeps new area transparent', () => {
    const h = setup({
      tool: 'rect',
      shapeStyle: 'filled',
      color: '#ff0000',
      background: 'transparent',
    });
    drag(h, { x: 2, y: 2 }, { x: 4, y: 4 });
    h.engine.resizeCanvas(24, 24, 'tl');
    expect(pixelAt(h.base(), 2, 2)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(h.base(), 20, 20)).toEqual([0, 0, 0, 0]);
    h.engine.undo();
    expect(h.state().width).toBe(16);
    expect(h.state().height).toBe(16);
    expect(h.state().background).toBe('transparent');
    expect(pixelAt(h.base(), 2, 2)).toEqual([255, 0, 0, 255]);
    h.engine.destroy();
  });

  test('moving a selection commits pixels, and cancelling restores them', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    drag(h, { x: 2, y: 2 }, { x: 4, y: 4 });
    setTool(h, 'select');

    drag(h, { x: 1, y: 1 }, { x: 5, y: 5 });
    pointer(h.canvas, 'pointerdown', h.clientOf(2, 2));
    pointer(h.canvas, 'pointermove', h.clientOf(7, 2));
    pointer(h.canvas, 'pointerup', h.clientOf(7, 2));
    h.engine.applySelection();
    expect(isRed(pixelAt(h.base(), 7, 2))).toBe(true);
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(false);
    expect(h.state().hasSelection).toBe(false);

    h.engine.undo();
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 7, 2))).toBe(true);

    drag(h, { x: 1, y: 1 }, { x: 5, y: 5 });
    pointer(h.canvas, 'pointerdown', h.clientOf(2, 2));
    pointer(h.canvas, 'pointermove', h.clientOf(8, 2));
    pointer(h.canvas, 'pointerup', h.clientOf(8, 2));
    h.engine.cancelSelection();
    expect(h.state().hasSelection).toBe(false);
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 8, 2))).toBe(true);
    h.engine.destroy();
  });
});

describe('workspace navigation', () => {
  function wheel(
    h: Harness,
    view: { x: number; y: number },
    deltaY: number,
    extra: Record<string, unknown> = {}
  ) {
    h.canvas.dispatch('wheel', {
      deltaX: 0,
      deltaY,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      clientX: h.canvas.rect.left + view.x,
      clientY: h.canvas.rect.top + view.y,
      ...extra,
    });
  }

  test('ctrl+wheel zoom keeps the document point under the cursor fixed and clamps', () => {
    const h = setup();
    const anchor = { x: 230, y: 150 };
    const before = h.state();
    const docBefore = {
      x: (anchor.x - before.panX) / before.zoom,
      y: (anchor.y - before.panY) / before.zoom,
    };

    wheel(h, anchor, -120, { ctrlKey: true });
    const zoomed = h.state();
    expect(zoomed.zoom).toBeGreaterThan(before.zoom);
    const docAfter = {
      x: (anchor.x - zoomed.panX) / zoomed.zoom,
      y: (anchor.y - zoomed.panY) / zoomed.zoom,
    };
    expect(Math.abs(docAfter.x - docBefore.x)).toBeLessThan(0.5);
    expect(Math.abs(docAfter.y - docBefore.y)).toBeLessThan(0.5);

    for (let i = 0; i < 40; i++) wheel(h, anchor, -120, { ctrlKey: true });
    expect(h.state().zoom).toBe(32);
    for (let i = 0; i < 80; i++) wheel(h, anchor, 120, { ctrlKey: true });
    expect(h.state().zoom).toBe(0.05);
    h.engine.destroy();
  });

  test('plain wheel pans without changing zoom', () => {
    const h = setup();
    const before = h.state();
    wheel(h, { x: 100, y: 100 }, 40, { deltaX: 10 });
    const after = h.state();
    expect(after.zoom).toBe(before.zoom);
    expect(after.panX).toBe(before.panX - 10);
    expect(after.panY).toBe(before.panY - 40);
    h.engine.destroy();
  });
});

describe('async image import', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((res) => {
      resolve = res;
    });
    return { promise, resolve };
  }

  test('a slower older import does not overwrite a newer one', async () => {
    const h = setup();
    const first = deferred<FakeBitmap>();
    const second = deferred<FakeBitmap>();
    const blobA = { __bitmapPromise: first.promise } as unknown as Blob;
    const blobB = { __bitmapPromise: second.promise } as unknown as Blob;

    const loadA = h.engine.loadImage(blobA, 'first.png');
    const loadB = h.engine.loadImage(blobB, 'second.png');

    second.resolve(makeBitmap(20, 20, [255, 0, 0, 255]));
    await loadB;
    expect(h.state().width).toBe(20);
    expect(h.state().docName).toBe('second');

    first.resolve(makeBitmap(32, 32, [0, 0, 255, 255]));
    await loadA;
    expect(h.state().width).toBe(20);
    expect(h.state().height).toBe(20);
    expect(h.state().docName).toBe('second');
    expect(isRed(pixelAt(h.base(), 10, 10))).toBe(true);
    h.engine.destroy();
  });

  test('an import that resolves after newDocument does not clobber the new canvas', async () => {
    const h = setup();
    const pending = deferred<FakeBitmap>();
    const blob = { __bitmapPromise: pending.promise } as unknown as Blob;

    const load = h.engine.loadImage(blob, 'slow.png');
    h.engine.newDocument(40, 30, 'white', 'Fresh');
    pending.resolve(makeBitmap(24, 24, [255, 0, 0, 255]));
    await load;

    expect(h.state().width).toBe(40);
    expect(h.state().height).toBe(30);
    expect(h.state().docName).toBe('Fresh');
    expect(isWhite(pixelAt(h.base(), 10, 10))).toBe(true);
    h.engine.destroy();
  });
});

describe('text tool', () => {
  function flushRender() {
    const pending = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, callback] of pending) callback(0);
  }

  function startText(h: Harness, docX: number, docY: number) {
    pointer(h.canvas, 'pointerdown', h.clientOf(docX, docY));
    pointer(h.canvas, 'pointerup', h.clientOf(docX, docY));
  }

  test('clicking with the text tool opens a draft at the document point', () => {
    const h = setup({ tool: 'text', width: 80, height: 60 });
    startText(h, 12, 9);
    expect(h.textStarts).toEqual([{ x: 12, y: 9 }]);
    expect(h.engine.hasTextDraft()).toBe(true);
    expect(h.base().ctx.texts.length).toBe(0); // nothing committed yet
    expect(h.state().canUndo).toBe(false);
    expect(h.state().dirty).toBe(false);
    h.engine.destroy();
  });

  test('commits one undoable edit in the current color and font', () => {
    const h = setup({ tool: 'text', color: '#ff0000', width: 80, height: 60 });
    startText(h, 4, 4);
    h.engine.previewText('Hello');
    expect(h.base().ctx.texts.length).toBe(0);
    expect(h.engine.commitText()).toBe(true);

    expect(h.engine.hasTextDraft()).toBe(false);
    expect(h.textEnds()).toBe(1);
    expect(h.state().canUndo).toBe(true);
    expect(h.state().dirty).toBe(true);
    const draws = h.base().ctx.texts;
    expect(draws.length).toBe(1);
    expect(draws[0].text).toBe('Hello');
    expect(draws[0].fillStyle).toBe('#ff0000');
    expect(draws[0].font).toBe(`400 32px ${textFontStack('sans')}`);
    expect(draws[0].textAlign).toBe('left');
    expect(draws[0].textBaseline).toBe('top');
    const lineHeight = textLineHeight(32);
    expect(draws[0].x).toBe(4);
    expect(draws[0].y).toBe(4 + (lineHeight - 32) / 2);
    expect(isRed(pixelAt(h.base(), 6, 8))).toBe(true);

    h.engine.undo();
    expect(isWhite(pixelAt(h.base(), 6, 8))).toBe(true);
    expect(h.state().dirty).toBe(false);
    expect(h.state().canUndo).toBe(false);
    h.engine.redo();
    expect(isRed(pixelAt(h.base(), 6, 8))).toBe(true);
    h.engine.destroy();
  });

  test('supports multiline text, explicit content on commit, and blank guards', () => {
    const h = setup({ tool: 'text', color: '#ff0000', width: 80, height: 140 });
    startText(h, 3, 2);
    h.engine.previewText('Top\nBottom');
    h.engine.commitText();
    let draws = h.base().ctx.texts;
    expect(draws.map((draw) => draw.text)).toEqual(['Top', 'Bottom']);
    expect(draws[1].x).toBe(draws[0].x);
    expect(draws[1].y - draws[0].y).toBe(textLineHeight(32));

    // commitText(text) can pass the final value straight from the editor.
    startText(h, 3, 70);
    expect(h.engine.commitText('Passed in')).toBe(true);
    draws = h.base().ctx.texts;
    expect(draws[draws.length - 1].text).toBe('Passed in');

    // Whitespace-only entries never touch history or the canvas.
    h.engine.undo();
    const before = h.base().ctx.texts.length;
    const endsBefore = h.textEnds();
    const undoBefore = h.state().canUndo;
    const dirtyBefore = h.state().dirty;
    startText(h, 3, 2);
    h.engine.previewText('   \n\t ');
    expect(h.engine.commitText()).toBe(false);
    expect(h.base().ctx.texts.length).toBe(before);
    expect(h.textEnds()).toBe(endsBefore + 1);
    expect(h.state().canUndo).toBe(undoBefore);
    expect(h.state().dirty).toBe(dirtyBefore);
    h.engine.destroy();
  });

  test('keeps transparency intact on transparent canvases', () => {
    const h = setup({ tool: 'text', color: '#ff0000', width: 80, height: 60, background: 'transparent' });
    startText(h, 4, 4);
    h.engine.previewText('A');
    expect(h.engine.commitText()).toBe(true);
    const lineHeight = textLineHeight(32);
    const ink = pixelAt(h.base(), 6, Math.round(4 + (lineHeight - 32) / 2) + 2);
    expect(ink).toEqual([255, 0, 0, 255]);
    expect(pixelAt(h.base(), 70, 50)).toEqual([0, 0, 0, 0]);
    h.engine.undo();
    expect(pixelAt(h.base(), 6, 10)).toEqual([0, 0, 0, 0]);
    h.engine.destroy();
  });

  test('applies font family, size, bold, and italic options', () => {
    const h = setup({
      tool: 'text',
      color: '#ff0000',
      width: 120,
      height: 80,
      text: { font: 'serif', size: 20, bold: true, italic: true },
    });
    startText(h, 2, 2);
    h.engine.commitText('Styled\nLine');
    const draws = h.base().ctx.texts;
    expect(draws.length).toBe(2);
    expect(draws[0].font).toBe(`italic 700 20px ${textFontStack('serif')}`);
    expect(draws[1].y - draws[0].y).toBe(textLineHeight(20));
    h.engine.destroy();
  });

  test('cancelText discards the draft without creating history', () => {
    const h = setup({ tool: 'text', width: 60, height: 40 });
    startText(h, 2, 2);
    h.engine.previewText('Never mind');
    expect(h.engine.cancelText()).toBe(true);
    expect(h.engine.cancelText()).toBe(false);
    expect(h.engine.hasTextDraft()).toBe(false);
    expect(h.textEnds()).toBe(1);
    expect(h.base().ctx.texts.length).toBe(0);
    expect(h.state().canUndo).toBe(false);
    expect(h.state().dirty).toBe(false);
    h.engine.destroy();
  });

  test('switching tools commits an active draft cleanly', () => {
    const h = setup({ tool: 'text', color: '#ff0000', width: 80, height: 60 });
    startText(h, 2, 2);
    h.engine.previewText('Kept');
    setTool(h, 'brush', { size: 4 });
    expect(h.engine.hasTextDraft()).toBe(false);
    expect(h.textEnds()).toBe(1);
    expect(h.base().ctx.texts.length).toBe(1);
    expect(h.state().canUndo).toBe(true);
    expect(h.state().dirty).toBe(true);
    // Returning to text and clicking starts a fresh draft.
    setTool(h, 'text');
    startText(h, 4, 4);
    expect(h.engine.hasTextDraft()).toBe(true);
    expect(h.base().ctx.texts.length).toBe(1);
    h.engine.destroy();
  });

  test('new document, resize, clear, and undo cancel an open draft', () => {
    const h = setup({ tool: 'text', width: 60, height: 40 });
    startText(h, 2, 2);
    h.engine.previewText('Draft');
    h.engine.newDocument(30, 30, 'white', 'Fresh');
    expect(h.engine.hasTextDraft()).toBe(false);
    expect(h.textEnds()).toBe(1);
    expect(h.state().canUndo).toBe(false);

    startText(h, 2, 2);
    h.engine.previewText('Draft');
    h.engine.resizeCanvas(40, 40, 'tl');
    expect(h.engine.hasTextDraft()).toBe(false);
    expect(h.textEnds()).toBe(2);
    expect(h.base().ctx.texts.length).toBe(0);

    startText(h, 2, 2);
    h.engine.previewText('Draft');
    expect(h.engine.clearCanvas()).toBe(false); // still blank
    expect(h.engine.hasTextDraft()).toBe(false);
    expect(h.textEnds()).toBe(3);

    startText(h, 2, 2);
    h.engine.previewText('Draft');
    h.engine.undo();
    expect(h.engine.hasTextDraft()).toBe(false);
    expect(h.textEnds()).toBe(4);
    h.engine.destroy();
  });

  test('maps clicks through zoom and pan and shows a live preview at the right spot', () => {
    const h = setup({ tool: 'text', color: '#ff0000', width: 60, height: 40 });
    // Zoom in around the view center, then pan with the wheel.
    h.canvas.dispatch('wheel', {
      deltaX: 0,
      deltaY: -120,
      deltaMode: 0,
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      clientX: 200,
      clientY: 125,
    });
    h.canvas.dispatch('wheel', {
      deltaX: 15,
      deltaY: 25,
      deltaMode: 0,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      clientX: 200,
      clientY: 125,
    });
    const viewState = h.state();
    expect(viewState.zoom).toBeGreaterThan(1);
    const client = h.clientOf(3, 4);
    pointer(h.canvas, 'pointerdown', client);
    expect(h.textStarts).toEqual([{ x: 3, y: 4 }]);
    h.engine.previewText('Hi');

    flushRender();
    const lineHeight = textLineHeight(32);
    const docX = 3 + 1;
    const docY = 4 + (lineHeight - 32) / 2 + 2;
    const viewX = Math.round(viewState.panX + docX * viewState.zoom);
    const viewY = Math.round(viewState.panY + docY * viewState.zoom);
    expect(isRed(pixelAt(h.canvas, viewX, viewY))).toBe(true);
    // Nothing leaked onto the base layer before commit.
    expect(pixelAt(h.base(), 4, 10)).toEqual([255, 255, 255, 255]);
    h.engine.destroy();
  });

  test('text tool cursor is an I-beam over the paper and pointer events leave no drag mode', () => {
    const h = setup({ tool: 'text', width: 60, height: 40 });
    pointer(h.canvas, 'pointermove', h.clientOf(10, 10));
    expect(h.canvas.style.cursor).toBe('text');
    pointer(h.canvas, 'pointermove', { clientX: 1, clientY: 1 });
    expect(h.canvas.style.cursor).toBe('default');
    startText(h, 10, 10);
    expect((h.engine as unknown as { mode: { kind: string } }).mode.kind).toBe('idle');
    // Space-drag panning still works from the text tool.
    h.engine.setSpaceHeld(true);
    pointer(h.canvas, 'pointerdown', h.clientOf(10, 10));
    expect((h.engine as unknown as { mode: { kind: string } }).mode.kind).toBe('pan');
    pointer(h.canvas, 'pointercancel', { clientX: 0, clientY: 0 });
    expect((h.engine as unknown as { mode: { kind: string } }).mode.kind).toBe('idle');
    expect(h.engine.hasTextDraft()).toBe(true);
    h.engine.destroy();
  });
});


describe('layers', () => {
  const flatten = (h: Harness) =>
    (h.engine as unknown as { flattenToCanvas(): FakeCanvas }).flattenToCanvas();

  test('a new document starts with one active Background layer', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 24 });
    const state = h.state();
    expect(state.layers).toHaveLength(1);
    expect(state.layers[0]).toMatchObject({ name: 'Background', visible: true, opacity: 1, active: true });
    expect(state.activeLayerId).toBe(state.layers[0].id);
    expect(state.canUndo).toBe(false);
    h.engine.destroy();
  });

  test('drawing affects the active layer and composites in order, visibility and opacity', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 24 });
    drag(h, { x: 2, y: 2 }, { x: 9, y: 9 });
    expect(isRed(pixelAt(h.base(), 4, 4))).toBe(true);

    expect(h.engine.addLayer()).toBe(true);
    let state = h.state();
    expect(state.layers).toHaveLength(2);
    expect(state.layers[1].active).toBe(true);
    expect(state.layers[1].name).toBe('Layer 1');
    const topId = state.layers[1].id;

    setTool(h, 'rect', { color: '#0000ff' });
    // Blue square partially overlaps the red one.
    drag(h, { x: 5, y: 2 }, { x: 11, y: 8 });
    expect(pixelAt(flatten(h), 6, 4)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(flatten(h), 3, 4)).toEqual([255, 0, 0, 255]);

    // Hiding the top layer reveals the red layer underneath.
    expect(h.engine.setLayerVisible(topId, false)).toBe(true);
    expect(pixelAt(flatten(h), 6, 4)).toEqual([255, 0, 0, 255]);
    expect(h.engine.setLayerVisible(topId, true)).toBe(true);
    expect(pixelAt(flatten(h), 6, 4)).toEqual([0, 0, 255, 255]);

    // Opacity blends the top layer over the bottom one.
    expect(h.engine.setLayerOpacity(topId, 0.5)).toBe(true);
    const blended = pixelAt(flatten(h), 6, 4);
    expect(blended[0]).toBeGreaterThan(100);
    expect(blended[0]).toBeLessThan(150);
    expect(blended[2]).toBeGreaterThan(100);
    expect(blended[2]).toBeLessThan(150);
    expect(blended[3]).toBe(255);

    // Live opacity previews without polluting history; the commit adds one undo step.
    const undoBefore = h.state().canUndo;
    expect(h.engine.setLayerOpacity(topId, 0, { live: true })).toBe(true);
    expect(pixelAt(flatten(h), 6, 4)).toEqual([255, 0, 0, 255]);
    expect(h.engine.setLayerOpacity(topId, 0)).toBe(true);
    expect(h.engine.undo()).toBeUndefined();
    expect(h.state().layers.find((l) => l.id === topId)?.opacity).toBeCloseTo(0.5, 5);
    expect(undoBefore).toBe(true);
    h.engine.destroy();
  });

  test('active layer selection is not a dirty edit; rename, reorder, duplicate and delete are undoable', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 24 });
    drag(h, { x: 2, y: 2 }, { x: 5, y: 5 });
    h.engine.addLayer();
    const [bottom, top] = h.state().layers;
    expect(h.engine.setActiveLayer(bottom.id)).toBe(true);
    expect(h.state().activeLayerId).toBe(bottom.id);
    // Selecting an active layer still does not add a history entry beyond the add-layer step.
    expect(h.state().canUndo).toBe(true);

    expect(h.engine.renameLayer(bottom.id, '  Sketch  ')).toBe(true);
    expect(h.state().layers.find((l) => l.id === bottom.id)?.name).toBe('Sketch');
    expect(h.engine.renameLayer(bottom.id, '   ')).toBe(false);

    expect(h.engine.duplicateLayer(bottom.id)).toBe(true);
    const duplicated = h.state().layers.find((l) => l.name === 'Sketch copy');
    expect(duplicated).toBeTruthy();
    expect(h.state().layers).toHaveLength(3);
    expect(pixelAt(flatten(h), 3, 3)).toEqual([255, 0, 0, 255]);

    // Move duplicated layer to top and back down.
    expect(h.engine.moveLayer(duplicated!.id, 'up')).toBe(true);
    expect(h.state().layers[h.state().layers.length - 1].id).toBe(duplicated!.id);
    expect(h.engine.moveLayer(duplicated!.id, 'down')).toBe(true);

    expect(h.engine.deleteLayer(duplicated!.id)).toBe(true);
    expect(h.state().layers).toHaveLength(2);
    expect(h.engine.undo()).toBeUndefined();
    expect(h.state().layers).toHaveLength(3);
    expect(h.state().layers.some((l) => l.name === 'Sketch copy')).toBe(true);
    expect(h.engine.redo()).toBeUndefined();
    expect(h.state().layers).toHaveLength(2);
    expect(h.engine.deleteLayer(top.id)).toBe(true);
    expect(h.engine.deleteLayer(bottom.id)).toBe(false); // last layer guard
    h.engine.destroy();
  });

  test('merge down composites the top layer at its opacity and leaves the bottom layer active', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 24 });
    drag(h, { x: 2, y: 2 }, { x: 8, y: 8 });
    h.engine.addLayer();
    const topId = h.state().layers[1].id;
    setTool(h, 'rect', { color: '#0000ff' });
    drag(h, { x: 4, y: 4 }, { x: 10, y: 10 });
    h.engine.setLayerOpacity(topId, 0.5);
    expect(h.engine.mergeLayerDown(topId)).toBe(true);
    const state = h.state();
    expect(state.layers).toHaveLength(1);
    expect(state.layers[0].active).toBe(true);
    expect(state.layers[0].opacity).toBe(1);
    const merged = pixelAt(flatten(h), 6, 6);
    expect(merged[0]).toBeGreaterThan(100);
    expect(merged[2]).toBeGreaterThan(100);
    expect(h.engine.mergeLayerDown()).toBe(false); // bottom layer can't merge down
    h.engine.destroy();
  });

  test('clear acts on the active layer only; erasing an upper layer reveals the layer below', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 24 });
    drag(h, { x: 2, y: 2 }, { x: 9, y: 9 });
    h.engine.addLayer();
    setTool(h, 'rect', { color: '#0000ff' });
    drag(h, { x: 4, y: 4 }, { x: 8, y: 8 });
    expect(h.engine.clearCanvas()).toBe(true);
    // Top layer cleared; bottom red remains visible.
    expect(pixelAt(flatten(h), 5, 5)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(h.base(), 5, 5)[3]).toBe(0);
    h.engine.undo();
    expect(pixelAt(flatten(h), 5, 5)).toEqual([0, 0, 255, 255]);

    // Erasing on an upper layer uses destination-out so lower layers show through.
    setTool(h, 'eraser', { size: 2 });
    pointer(h.canvas, 'pointerdown', h.clientOf(5.5, 5.5));
    expect(h.base().ctx.globalCompositeOperation).toBe('destination-out');
    pointer(h.canvas, 'pointerup', h.clientOf(5.5, 5.5));
    // On the bottom paper layer of a white canvas, the eraser paints white instead.
    h.engine.setActiveLayer(h.state().layers[0].id);
    setTool(h, 'eraser', { size: 2 });
    pointer(h.canvas, 'pointerdown', h.clientOf(5.5, 5.5));
    expect(h.base().ctx.globalCompositeOperation).toBe('source-over');
    pointer(h.canvas, 'pointerup', h.clientOf(5.5, 5.5));
    h.engine.destroy();
  });

  test('eyedropper reads the visible composite, and resize preserves every layer', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 24 });
    drag(h, { x: 1, y: 1 }, { x: 10, y: 10 });
    h.engine.addLayer();
    setTool(h, 'rect', { color: '#0000ff' });
    drag(h, { x: 4, y: 4 }, { x: 8, y: 8 });
    setTool(h, 'eyedropper');
    pointer(h.canvas, 'pointerdown', h.clientOf(6, 6));
    pointer(h.canvas, 'pointerup', h.clientOf(6, 6));
    expect(h.picks.at(-1)).toBe('#0000ff');
    pointer(h.canvas, 'pointerdown', h.clientOf(2, 2));
    pointer(h.canvas, 'pointerup', h.clientOf(2, 2));
    expect(h.picks.at(-1)).toBe('#ff0000');

    h.engine.resizeCanvas(32, 32, 'tl');
    expect(h.state().layers).toHaveLength(2);
    expect(h.state().width).toBe(32);
    expect(pixelAt(flatten(h), 6, 6)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(flatten(h), 2, 2)).toEqual([255, 0, 0, 255]);
    h.engine.undo();
    expect(h.state().width).toBe(24);
    expect(h.state().layers).toHaveLength(2);
    expect(pixelAt(flatten(h), 6, 6)).toEqual([0, 0, 255, 255]);
    h.engine.destroy();
  });

  test('new document and image import reset to a single Background layer', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 24 });
    drag(h, { x: 2, y: 2 }, { x: 5, y: 5 });
    h.engine.addLayer();
    expect(h.state().layers).toHaveLength(2);
    h.engine.newDocument(20, 16, 'transparent', 'Fresh');
    expect(h.state().layers).toHaveLength(1);
    expect(h.state().layers[0]).toMatchObject({ name: 'Background', active: true });
    expect(h.state().background).toBe('transparent');
    expect(pixelAt(h.base(), 1, 1)[3]).toBe(0);
    h.engine.destroy();
  });
});

describe('direct-manipulation transform handles', () => {
  function selectRegion(h: Harness, from: { x: number; y: number }, to: { x: number; y: number }) {
    setTool(h, 'select');
    drag(h, from, to);
  }

  function countColor(canvas: FakeCanvas, rgba: number[]): number {
    let count = 0;
    for (let i = 0; i < canvas.width * canvas.height; i++) {
      const o = i * 4;
      if (
        canvas.pixels[o] === rgba[0] &&
        canvas.pixels[o + 1] === rgba[1] &&
        canvas.pixels[o + 2] === rgba[2] &&
        canvas.pixels[o + 3] === rgba[3]
      ) {
        count++;
      }
    }
    return count;
  }

  test('a marquee exposes a centred selection box to the overlay', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    drag(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    expect(h.state().selection).toBeNull();
    selectRegion(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    expect(h.state().hasSelection).toBe(true);
    expect(h.state().selection).toEqual({
      cx: 4,
      cy: 3,
      width: 4,
      height: 2,
      angle: 0,
      lifted: false,
    });
    h.engine.destroy();
  });

  test('dragging inside a selection lifts it, previews live, and commits one undo step', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    drag(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    selectRegion(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    const undoBefore = h.state().canUndo;
    const redoBefore = h.state().canRedo;

    pointer(h.canvas, 'pointerdown', h.clientOf(3, 3));
    expect(h.state().selection?.lifted).toBe(true);
    pointer(h.canvas, 'pointermove', h.clientOf(8, 3));
    expect(h.state().selection).toMatchObject({ cx: 9, cy: 3, width: 4, height: 2, lifted: true });
    // Preview is not a history entry yet.
    expect(h.state().canUndo).toBe(undoBefore);
    expect(h.state().canRedo).toBe(redoBefore);
    pointer(h.canvas, 'pointerup', h.clientOf(8, 3));
    expect(h.state().selection?.lifted).toBe(true);
    expect(h.state().selection?.cx).toBe(9);

    h.engine.applySelection();
    expect(h.state().hasSelection).toBe(false);
    expect(h.state().selection).toBeNull();
    expect(isRed(pixelAt(h.base(), 7, 2))).toBe(true);
    expect(isRed(pixelAt(h.base(), 10, 3))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 2, 2))).toBe(true);

    h.engine.undo();
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 7, 2))).toBe(true);
    h.engine.redo();
    expect(isRed(pixelAt(h.base(), 7, 2))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 2, 2))).toBe(true);
    h.engine.destroy();
  });

  test('cancelling a transform restores the lifted pixels and leaves history untouched', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    drag(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    selectRegion(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    pointer(h.canvas, 'pointerdown', h.clientOf(3, 3));
    pointer(h.canvas, 'pointermove', h.clientOf(9, 5));
    pointer(h.canvas, 'pointerup', h.clientOf(9, 5));
    expect(h.state().canRedo).toBe(false);

    h.engine.cancelSelection();
    expect(h.state().hasSelection).toBe(false);
    expect(h.state().selection).toBeNull();
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(isRed(pixelAt(h.base(), 5, 3))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 8, 4))).toBe(true);
    expect(h.state().canRedo).toBe(false);

    // Applying an untouched lift also restores pixels without pushing a history entry.
    selectRegion(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    expect(h.engine.beginSelectionTransform()).toBe(true);
    expect(h.state().selection?.lifted).toBe(true);
    h.engine.applySelection();
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    h.engine.undo();
    expect(isWhite(pixelAt(h.base(), 2, 2))).toBe(true);
    h.engine.destroy();
  });

  test('arrow nudge lifts and moves the selection in document pixels', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    drag(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    selectRegion(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    expect(h.engine.nudgeSelection(1, 0)).toBe(true);
    expect(h.state().selection).toMatchObject({ cx: 5, cy: 3, lifted: true });
    expect(h.engine.nudgeSelection(0, 1)).toBe(true);
    expect(h.state().selection).toMatchObject({ cx: 5, cy: 4, lifted: true });
    h.engine.applySelection();
    expect(isRed(pixelAt(h.base(), 3, 3))).toBe(true);
    expect(isRed(pixelAt(h.base(), 6, 4))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 2, 2))).toBe(true);

    h.engine.undo();
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 6, 4))).toBe(true);
    h.engine.destroy();
  });

  test('scaling a selection previews and commits nearest-neighbor enlarged pixels', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    drag(h, { x: 2, y: 2 }, { x: 4, y: 4 });
    selectRegion(h, { x: 2, y: 2 }, { x: 4, y: 4 });
    expect(h.engine.beginSelectionTransform()).toBe(true);
    h.engine.previewSelectionTransform({ cx: 4.5, cy: 4.5, width: 5, height: 5 });
    expect(h.state().selection).toMatchObject({ cx: 4.5, cy: 4.5, width: 5, height: 5 });
    h.engine.applySelection();
    for (let y = 2; y <= 6; y++) {
      for (let x = 2; x <= 6; x++) {
        expect(isRed(pixelAt(h.base(), x, y))).toBe(true);
      }
    }
    expect(isWhite(pixelAt(h.base(), 7, 7))).toBe(true);

    h.engine.undo();
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 4, 4))).toBe(true);
    h.engine.destroy();
  });

  test('rotating a selection on a transparent background clips cleanly and keeps exactly one copy', () => {
    const h = setup({
      tool: 'rect',
      shapeStyle: 'filled',
      color: '#ff0000',
      background: 'transparent',
    });
    drag(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    selectRegion(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    expect(h.engine.beginSelectionTransform()).toBe(true);
    h.engine.previewSelectionTransform({ angle: Math.PI / 2 });
    expect(h.state().selection?.angle).toBeCloseTo(Math.PI / 2, 6);
    h.engine.applySelection();

    expect(countColor(h.base(), [255, 0, 0, 255])).toBe(8);
    for (let y = 1; y <= 4; y++) {
      for (let x = 3; x <= 4; x++) {
        expect(isRed(pixelAt(h.base(), x, y))).toBe(true);
      }
    }
    // Cleared source area is transparent, not white, and the rotated bounds are empty outside.
    expect(pixelAt(h.base(), 2, 2)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(h.base(), 5, 2)).toEqual([0, 0, 0, 0]);

    h.engine.undo();
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(pixelAt(h.base(), 3, 1)).toEqual([0, 0, 0, 0]);
    h.engine.destroy();
  });

  test('Alt-dragging a selection leaves the original pixels and stamps a duplicate', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000' });
    drag(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    selectRegion(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    pointer(h.canvas, 'pointerdown', h.clientOf(3, 3), { altKey: true });
    expect(h.state().selection?.lifted).toBe(true);
    pointer(h.canvas, 'pointermove', h.clientOf(8, 3), { altKey: true });
    pointer(h.canvas, 'pointerup', h.clientOf(8, 3), { altKey: true });
    h.engine.applySelection();

    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(isRed(pixelAt(h.base(), 5, 3))).toBe(true);
    expect(isRed(pixelAt(h.base(), 7, 2))).toBe(true);
    expect(isRed(pixelAt(h.base(), 10, 3))).toBe(true);

    h.engine.undo();
    expect(isRed(pixelAt(h.base(), 2, 2))).toBe(true);
    expect(isWhite(pixelAt(h.base(), 7, 2))).toBe(true);
    h.engine.destroy();
  });

  test('flipping or rotating a lifted-but-unmoved selection does not lose its pixels', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 16 });
    drag(h, { x: 2, y: 2 }, { x: 4, y: 4 });
    setTool(h, 'rect', { color: '#0000ff' });
    drag(h, { x: 4, y: 2 }, { x: 6, y: 4 });
    selectRegion(h, { x: 2, y: 2 }, { x: 6, y: 4 });
    expect(h.engine.beginSelectionTransform()).toBe(true);
    expect(h.state().selection?.lifted).toBe(true);

    expect(h.engine.flip('horizontal')).toBe(true);
    expect(pixelAt(h.base(), 2, 2)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(h.base(), 5, 2)).toEqual([255, 0, 0, 255]);
    expect(h.state().selection).toMatchObject({ cx: 4, cy: 3, width: 4, height: 2, lifted: false });
    h.engine.destroy();
  });
});

describe('whole-image and selection operations', () => {
  const flat = (h: Harness) =>
    (h.engine as unknown as { flattenToCanvas(): FakeCanvas }).flattenToCanvas();

  function selectRegion(h: Harness, from: { x: number; y: number }, to: { x: number; y: number }) {
    setTool(h, 'select');
    drag(h, from, to);
  }

  test('flip with a selection acts only on the active layer and keeps a marquee on the same area', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 16 });
    drag(h, { x: 2, y: 2 }, { x: 8, y: 4 }); // bottom red: x 2..7
    expect(h.engine.addLayer()).toBe(true);
    setTool(h, 'rect', { color: '#00ff00' });
    drag(h, { x: 2, y: 2 }, { x: 4, y: 4 }); // top green: x 2..3
    selectRegion(h, { x: 2, y: 2 }, { x: 8, y: 4 });

    expect(h.engine.flip('horizontal')).toBe(true);
    expect(pixelAt(flat(h), 2, 2)).toEqual([255, 0, 0, 255]); // revealed bottom red
    expect(pixelAt(flat(h), 7, 2)).toEqual([0, 255, 0, 255]); // moved top green
    expect(h.state().selection).toMatchObject({ cx: 5, cy: 3, width: 6, height: 2, lifted: false });
    expect(h.state().width).toBe(24);
    expect(h.state().height).toBe(16);

    h.engine.undo();
    expect(pixelAt(flat(h), 2, 2)).toEqual([0, 255, 0, 255]);
    expect(pixelAt(flat(h), 7, 2)).toEqual([255, 0, 0, 255]);
    h.engine.destroy();
  });

  test('flip without a selection mirrors every layer in place', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 16 });
    drag(h, { x: 2, y: 2 }, { x: 5, y: 4 }); // red x 2..4
    expect(h.engine.addLayer()).toBe(true);
    const topId = h.state().layers[1].id;
    setTool(h, 'rect', { color: '#0000ff' });
    drag(h, { x: 4, y: 2 }, { x: 7, y: 4 }); // blue x 4..6
    selectRegion(h, { x: 10, y: 10 }, { x: 10, y: 10 }); // zero-size drag clears any selection

    expect(h.engine.flip('horizontal')).toBe(true);
    expect(h.state().width).toBe(24);
    expect(h.state().height).toBe(16);
    expect(h.state().layers.map((l) => l.name)).toEqual(['Background', 'Layer 1']);
    expect(h.state().activeLayerId).toBe(topId);

    // Old x maps to new x = 23 - x.
    expect(pixelAt(flat(h), 21, 2)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(flat(h), 20, 2)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(flat(h), 17, 2)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(flat(h), 19, 2)).toEqual([0, 0, 255, 255]); // top blue covers bottom red
    expect(isWhite(pixelAt(flat(h), 2, 2))).toBe(true);

    h.engine.undo();
    expect(pixelAt(flat(h), 2, 2)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(flat(h), 4, 2)).toEqual([0, 0, 255, 255]);
    expect(h.state().layers).toHaveLength(2);
    h.engine.destroy();
  });

  test('rotate with a selection rotates only that block and moves the marquee', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 16 });
    drag(h, { x: 2, y: 2 }, { x: 6, y: 4 }); // red x 2..5, y 2..3
    setTool(h, 'rect', { color: '#00ff00' });
    drag(h, { x: 10, y: 10 }, { x: 12, y: 12 }); // untouched green
    selectRegion(h, { x: 2, y: 2 }, { x: 6, y: 4 });

    expect(h.engine.rotate90('cw')).toBe(true);
    expect(h.state().width).toBe(24);
    expect(h.state().height).toBe(16);
    // 4x2 at (2,2) rotates to 2x4 at (3,1).
    expect(h.state().selection).toMatchObject({ cx: 4, cy: 3, width: 2, height: 4, lifted: false });
    for (let y = 1; y <= 4; y++) {
      for (let x = 3; x <= 4; x++) {
        expect(isRed(pixelAt(flat(h), x, y))).toBe(true);
      }
    }
    expect(isWhite(pixelAt(flat(h), 2, 2))).toBe(true);
    expect(isWhite(pixelAt(flat(h), 5, 2))).toBe(true);
    expect(pixelAt(flat(h), 10, 10)).toEqual([0, 255, 0, 255]);

    h.engine.undo();
    expect(isRed(pixelAt(flat(h), 2, 2))).toBe(true);
    expect(isWhite(pixelAt(flat(h), 3, 1))).toBe(true);
    h.engine.destroy();
  });

  test('rotate without a selection rotates the canvas and every layer', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 16 });
    drag(h, { x: 2, y: 2 }, { x: 5, y: 4 }); // red x 2..4, y 2..3
    expect(h.engine.addLayer()).toBe(true);
    const topId = h.state().layers[1].id;
    setTool(h, 'rect', { color: '#0000ff' });
    drag(h, { x: 5, y: 2 }, { x: 8, y: 4 }); // blue x 5..7, y 2..3
    selectRegion(h, { x: 10, y: 10 }, { x: 10, y: 10 });

    expect(h.engine.rotate90('ccw')).toBe(true);
    expect(h.state().width).toBe(16);
    expect(h.state().height).toBe(24);
    expect(h.state().layers.map((l) => l.name)).toEqual(['Background', 'Layer 1']);
    expect(h.state().layers[1].id).toBe(topId);
    expect(h.state().activeLayerId).toBe(topId);

    // Counter-clockwise: old (x, y) on 24x16 -> new (y, 23 - x) on 16x24.
    expect(pixelAt(flat(h), 2, 21)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(flat(h), 3, 21)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(flat(h), 2, 17)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(flat(h), 3, 17)).toEqual([0, 0, 255, 255]);
    expect(isWhite(pixelAt(flat(h), 21, 2))).toBe(true);

    h.engine.undo();
    expect(h.state().width).toBe(24);
    expect(h.state().height).toBe(16);
    expect(pixelAt(flat(h), 2, 2)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(flat(h), 5, 2)).toEqual([0, 0, 255, 255]);
    expect(h.state().layers).toHaveLength(2);
    h.engine.destroy();
  });

  test('crop trims the canvas to the selection while preserving layers', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 16 });
    drag(h, { x: 2, y: 2 }, { x: 4, y: 4 }); // red x 2..3, y 2..3
    expect(h.engine.addLayer()).toBe(true);
    const topId = h.state().layers[1].id;
    setTool(h, 'rect', { color: '#0000ff' });
    drag(h, { x: 4, y: 2 }, { x: 6, y: 4 }); // blue x 4..5, y 2..3
    selectRegion(h, { x: 3, y: 3 }, { x: 9, y: 8 }); // w 6, h 5

    expect(h.engine.cropToSelection()).toBe(true);
    expect(h.state().width).toBe(6);
    expect(h.state().height).toBe(5);
    expect(h.state().layers.map((l) => l.name)).toEqual(['Background', 'Layer 1']);
    expect(h.state().activeLayerId).toBe(topId);
    expect(h.state().selection).toBeNull();
    expect(pixelAt(flat(h), 0, 0)).toEqual([255, 0, 0, 255]); // old (3,3) bottom red
    expect(pixelAt(flat(h), 1, 0)).toEqual([0, 0, 255, 255]); // old (4,3) top blue
    expect(pixelAt(flat(h), 2, 0)).toEqual([0, 0, 255, 255]);
    expect(isWhite(pixelAt(flat(h), 0, 1))).toBe(true);

    h.engine.undo();
    expect(h.state().width).toBe(24);
    expect(h.state().height).toBe(16);
    expect(pixelAt(flat(h), 2, 2)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(flat(h), 4, 3)).toEqual([0, 0, 255, 255]);
    h.engine.destroy();
  });

  test('crop after a pending move stamps the transform and crops to its bounds in one step', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 16 });
    drag(h, { x: 2, y: 2 }, { x: 4, y: 4 });
    selectRegion(h, { x: 2, y: 2 }, { x: 4, y: 4 });
    expect(h.engine.beginSelectionTransform()).toBe(true);
    h.engine.previewSelectionTransform({ cx: 9, cy: 7 });
    expect(h.engine.cropToSelection()).toBe(true);
    expect(h.state().width).toBe(2);
    expect(h.state().height).toBe(2);
    expect(h.state().selection).toBeNull();
    expect(isRed(pixelAt(h.base(), 0, 0))).toBe(true);
    expect(isRed(pixelAt(h.base(), 1, 1))).toBe(true);

    h.engine.undo();
    expect(h.state().width).toBe(24);
    expect(h.state().height).toBe(16);
    expect(isRed(pixelAt(flat(h), 2, 2))).toBe(true);
    expect(isWhite(pixelAt(flat(h), 8, 6))).toBe(true);
    h.engine.destroy();
  });

  test('free transform edits only the active layer and can be cancelled', () => {
    const h = setup({ tool: 'rect', shapeStyle: 'filled', color: '#ff0000', width: 24, height: 16 });
    drag(h, { x: 2, y: 2 }, { x: 4, y: 4 });
    expect(h.engine.addLayer()).toBe(true);
    setTool(h, 'rect', { color: '#0000ff' });
    drag(h, { x: 10, y: 10 }, { x: 12, y: 12 });

    expect(h.engine.startFreeTransform()).toBe(true);
    expect(h.state().selection).toMatchObject({ cx: 12, cy: 8, width: 24, height: 16, lifted: true });
    h.engine.previewSelectionTransform({ angle: Math.PI });
    h.engine.applySelection();

    // The top blue layer rotates 180° within the canvas; the bottom red layer stays put.
    expect(pixelAt(flat(h), 12, 4)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(flat(h), 13, 5)).toEqual([0, 0, 255, 255]);
    expect(isWhite(pixelAt(flat(h), 10, 10))).toBe(true);
    expect(pixelAt(flat(h), 2, 2)).toEqual([255, 0, 0, 255]);

    h.engine.undo();
    expect(pixelAt(flat(h), 10, 10)).toEqual([0, 0, 255, 255]);
    expect(isWhite(pixelAt(flat(h), 12, 4))).toBe(true);

    expect(h.engine.startFreeTransform()).toBe(true);
    h.engine.previewSelectionTransform({ angle: Math.PI / 2 });
    h.engine.cancelSelection();
    expect(h.state().hasSelection).toBe(false);
    expect(pixelAt(flat(h), 10, 10)).toEqual([0, 0, 255, 255]);
    h.engine.destroy();
  });
});
