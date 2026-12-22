import { SnapshotHistory } from './history';
import {
  CANVAS_LIMITS,
  MAX_ZOOM,
  MIN_ZOOM,
  clamp,
  constrainEnd,
  fileStem,
  fitImageWithin,
  floodFill,
  hexToRgba,
  isCanvasBlank,
  layoutTextBlock,
  normalizeHex,
  normalizeRect,
  normalizeTextOptions,
  resizePlacement,
  rgbToHex,
  splitTextLines,
  textFontCss,
  textHasInk,
  textLineHeight,
  validateCanvasSize,
  type Anchor,
  type Background,
  type Point,
  type Rect,
  type ShapeStyle,
  type TextOptions,
  type ToolId,
} from './paint';
import {
  MIN_TRANSFORM_SIZE,
  compositeTransformedPixels,
  flipPixels,
  moveTransform,
  normalizeAngle,
  pointInTransform,
  rotate90Pixels,
  selectionToTransform,
  transformBounds,
  type PixelBuffer,
  type Transform,
} from './transform';

export type ToastTone = 'info' | 'success' | 'error';

export type SelectionInfo = Transform & { lifted: boolean };

export type LayerInfo = {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  active: boolean;
  revision: number;
  thumb: string | null;
};

export type EngineState = {
  width: number;
  height: number;
  background: Background;
  docName: string;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  zoom: number;
  panX: number;
  panY: number;
  cursor: { x: number; y: number } | null;
  hasSelection: boolean;
  pngBytes: number | null;
  layers: LayerInfo[];
  activeLayerId: string;
  selection: SelectionInfo | null;
};

export type EngineOptions = {
  tool: ToolId;
  color: string;
  secondaryColor?: string;
  size: number;
  shapeStyle: ShapeStyle;
  fillTolerance: number;
  initial: { width: number; height: number; background: Background; name: string; fitMaxZoom?: number };
  text?: TextOptions;
  onChange: (state: EngineState) => void;
  onToast: (message: string, tone?: ToastTone) => void;
  onColorPick: (hex: string) => void;
  onSecondaryColorPick?: (hex: string) => void;
  /** Fired when a click with the Text tool opens a new inline editor at a document point. */
  onTextStart?: (point: Point) => void;
  /** Fired when the engine ends the text draft (commit, cancel, or document change). */
  onTextEnd?: () => void;
};

type LayerSnapshot = {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  image: ImageData;
};

type Snapshot = {
  id: number;
  width: number;
  height: number;
  background: Background;
  activeLayerId: string;
  layers: LayerSnapshot[];
};

type Layer = {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  revision: number;
  thumbRevision: number;
  thumb: string | null;
};

let layerIdCounter = 0;

function nextLayerId(): string {
  layerIdCounter += 1;
  return `layer-${Date.now().toString(36)}-${layerIdCounter}`;
}

type Mode =
  | { kind: 'idle' }
  | {
      kind: 'pan';
      pointerId: number;
      startVX: number;
      startVY: number;
      startPanX: number;
      startPanY: number;
    }
  | {
      kind: 'freehand';
      pointerId: number;
      lastPoint: Point;
      lastMid: Point;
      moved: boolean;
    }
  | {
      kind: 'shape';
      pointerId: number;
      tool: 'line' | 'rect' | 'ellipse';
      start: Point;
      end: Point;
      shift: boolean;
    }
  | { kind: 'marquee'; pointerId: number; start: Point; end: Point }
  | {
      kind: 'move-selection';
      pointerId: number;
      startDoc: Point;
      startCenter: Point;
      moved: boolean;
    };

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

const HISTORY_BUDGET_BYTES = 80 * 1024 * 1024;
const TAU = Math.PI * 2;

async function decodeImage(blob: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // Some formats (notably SVG in some engines) only decode through <img>.
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not decode image'));
      img.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function pointInRect(point: Point, rect: Rect): boolean {
  return (
    point.x >= rect.x &&
    point.y >= rect.y &&
    point.x <= rect.x + rect.w &&
    point.y <= rect.y + rect.h
  );
}

function samePixels(a: ImageData, b: ImageData): boolean {
  if (a.width !== b.width || a.height !== b.height || a.data.length !== b.data.length) {
    return false;
  }
  const a32 = new Uint32Array(a.data.buffer, a.data.byteOffset, a.data.length >>> 2);
  const b32 = new Uint32Array(b.data.buffer, b.data.byteOffset, b.data.length >>> 2);
  for (let i = 0; i < a32.length; i++) {
    if (a32[i] !== b32[i]) return false;
  }
  return true;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode PNG'));
    }, 'image/png');
  });
}

/**
 * All canvas rendering and interaction lives here. Solid components only talk to
 * this class through its small public API and receive snapshots via `onChange`.
 */
export class PaintEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly opts: EngineOptions;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly history: SnapshotHistory<Snapshot>;
  private readonly reducedMotion: boolean;

  private layers: Layer[] = [];
  private activeLayerId = '';
  private nextLayerNumber = 1;
  private width = 800;
  private height = 600;
  private background: Background = 'white';
  private docName = 'Untitled';

  private tool: ToolId;
  private color: string;
  private secondaryColor: string;
  private activeColor: string;
  private size: number;
  private shapeStyle: ShapeStyle;
  private fillTolerance: number;
  private textOptions: TextOptions;

  private textDraft: { x: number; y: number; text: string } | null = null;
  private textPreview: { key: string; canvas: HTMLCanvasElement } | null = null;

  private nextSnapshotId = 1;
  private currentSnapshotId = 0;
  private cleanSnapshotId = 0;
  private pngBytes: number | null = null;
  private pngTimer: ReturnType<typeof setTimeout> | null = null;
  private pngToken = 0;
  private loadToken = 0;

  private vw = 0;
  private vh = 0;
  private dpr = 1;
  private hasLayout = false;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private fitMode = true;
  private fitMaxZoom = 1;

  private spaceHeld = false;
  private mode: Mode = { kind: 'idle' };
  private pointerView: Point | null = null;
  private pointerDoc: Point | null = null;
  private pointerInsidePaper = false;
  private cursor: { x: number; y: number } | null = null;

  // Selection state. `selRect` is the marquee; once lifted, `transform` describes the
  // floating pixels and the on-canvas transform box.
  private selRect: Rect | null = null;
  private floating: HTMLCanvasElement | null = null;
  private captureBase: ImageData | null = null;
  private transform: Transform | null = null;
  private transformDirty = false;
  private duplicateFloating = false;

  private antsRaf: number | null = null;
  private antsPhase = 0;
  private renderRaf: number | null = null;
  private checker: CanvasPattern | null = null;

  private resizeObserver: ResizeObserver | null = null;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, opts: EngineOptions) {
    this.canvas = canvas;
    this.opts = opts;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    this.ctx = ctx;

    this.tool = opts.tool;
    this.color = normalizeHex(opts.color) ?? '#000000';
    this.secondaryColor = normalizeHex(opts.secondaryColor ?? '') ?? '#ffffff';
    this.activeColor = this.color;
    this.size = opts.size;
    this.shapeStyle = opts.shapeStyle;
    this.fillTolerance = opts.fillTolerance;
    this.textOptions = normalizeTextOptions(opts.text);
    this.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.history = new SnapshotHistory<Snapshot>(
      HISTORY_BUDGET_BYTES,
      (snapshot) =>
        snapshot.layers.reduce((total, layer) => total + layer.image.data.byteLength, 0)
    );

    const initial = opts.initial;
    this.createDocument(
      clamp(Math.round(initial.width), CANVAS_LIMITS.min, CANVAS_LIMITS.max),
      clamp(Math.round(initial.height), CANVAS_LIMITS.min, CANVAS_LIMITS.max),
      initial.background,
      initial.name
    );
    this.fitMaxZoom = initial.fitMaxZoom ?? 1;

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerCancel);
    this.canvas.addEventListener('pointerleave', this.onPointerLeave);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onWindowBlur);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resizeWorkspace());
      this.resizeObserver.observe(this.canvas);
    }

    this.resizeWorkspace();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.pngToken += 1;
    this.loadToken += 1;
    if (this.pngTimer) clearTimeout(this.pngTimer);
    if (this.renderRaf !== null) cancelAnimationFrame(this.renderRaf);
    if (this.antsRaf !== null) cancelAnimationFrame(this.antsRaf);
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onWindowBlur);
  }

  // ---------------------------------------------------------------------------
  // Public options & state
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Layer helpers
  // ---------------------------------------------------------------------------

  private get activeIndex(): number {
    const index = this.layers.findIndex((layer) => layer.id === this.activeLayerId);
    return index >= 0 ? index : Math.max(0, this.layers.length - 1);
  }

  private get activeLayer(): Layer {
    const layer = this.layers[this.activeIndex];
    if (!layer) throw new Error('No layers in document');
    return layer;
  }

  private get base(): HTMLCanvasElement {
    return this.activeLayer.canvas;
  }

  private get baseCtx(): CanvasRenderingContext2D {
    return this.activeLayer.ctx;
  }

  private isPaperLayer(layer: Layer): boolean {
    return this.background === 'white' && this.layers[0]?.id === layer.id;
  }

  private makeLayer(
    width: number,
    height: number,
    options: { name?: string; fill?: string | null; id?: string } = {}
  ): Layer {
    const id = options.id ?? nextLayerId();
    const name = options.name ?? this.nextLayerName();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas is not available');
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    if (options.fill) {
      ctx.fillStyle = options.fill;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.clearRect(0, 0, width, height);
    }
    ctx.restore();
    return { id, name, visible: true, opacity: 1, canvas, ctx, revision: 0, thumbRevision: -1, thumb: null };
  }

  private nextLayerName(): string {
    const names = new Set(this.layers.map((layer) => layer.name.toLowerCase()));
    let n = Math.max(1, this.nextLayerNumber);
    while (names.has(`layer ${n}`)) n += 1;
    this.nextLayerNumber = n + 1;
    return `Layer ${n}`;
  }

  private uniqueLayerName(base: string): string {
    const names = new Set(this.layers.map((layer) => layer.name.toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    let n = 2;
    while (names.has(`${base} ${n}`.toLowerCase())) n += 1;
    return `${base} ${n}`;
  }

  private layerById(id: string | undefined): Layer | null {
    if (id) {
      const found = this.layers.find((layer) => layer.id === id);
      if (found) return found;
    }
    return this.activeLayer ?? null;
  }

  private layerThumb(layer: Layer): string | null {
    if (layer.thumbRevision === layer.revision) return layer.thumb;
    if (typeof document === 'undefined') return null;
    const scale = Math.min(56 / Math.max(1, this.width), 42 / Math.max(1, this.height), 1);
    const tw = Math.max(1, Math.round(this.width * scale));
    const th = Math.max(1, Math.round(this.height * scale));
    const t = document.createElement('canvas');
    t.width = tw;
    t.height = th;
    const tctx = t.getContext('2d');
    if (tctx) {
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(layer.canvas, 0, 0, tw, th);
    }
    let url: string | null = null;
    try {
      url = typeof t.toDataURL === 'function' ? t.toDataURL('image/png') : null;
    } catch {
      url = null;
    }
    layer.thumb = url;
    layer.thumbRevision = layer.revision;
    return url;
  }

  private layerInfos(): LayerInfo[] {
    return this.layers.map((layer) => ({
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      opacity: layer.opacity,
      active: layer.id === this.activeLayerId,
      revision: layer.revision,
      thumb: this.layerThumb(layer),
    }));
  }

  private markLayersChanged() {
    for (const layer of this.layers) layer.revision += 1;
  }

  private commitOpenEditing(): boolean {
    if (this.mode.kind !== 'idle') return false;
    if (this.textDraft) this.commitText();
    if (this.floating) this.finalizeSelection();
    else if (this.selRect) this.resetSelectionState();
    return true;
  }


  setOptions(next: {
    tool: ToolId;
    color: string;
    secondaryColor?: string;
    size: number;
    shapeStyle: ShapeStyle;
    fillTolerance: number;
    text?: TextOptions;
  }) {
    const toolChanged = next.tool !== this.tool;
    if (toolChanged && this.textDraft) {
      // Leaving the Text tool keeps whatever was typed as a normal undoable edit.
      this.commitText();
    }
    if (toolChanged && next.tool !== 'select' && this.hasSelection()) {
      this.finalizeSelection();
    }
    this.tool = next.tool;
    this.color = normalizeHex(next.color) ?? this.color;
    if (next.secondaryColor !== undefined) {
      this.secondaryColor = normalizeHex(next.secondaryColor) ?? this.secondaryColor;
    }
    this.activeColor = this.color;
    this.size = clamp(next.size, 1, 96);
    this.shapeStyle = next.shapeStyle;
    this.fillTolerance = clamp(next.fillTolerance, 0, 255);
    if (next.text) this.textOptions = normalizeTextOptions(next.text);
    this.updateCursorCss();
    this.requestRender();
  }

  setSpaceHeld(held: boolean) {
    if (this.spaceHeld === held) return;
    this.spaceHeld = held;
    this.updateCursorCss();
    this.requestRender();
  }

  fit() {
    this.fitToView(8);
    this.requestRender();
    this.emit();
  }

  actualSize() {
    this.zoom = 1;
    this.panX = Math.round((this.vw - this.width) / 2);
    this.panY = Math.round((this.vh - this.height) / 2);
    this.fitMode = false;
    this.requestRender();
    this.emit();
  }

  zoomStep(direction: 1 | -1) {
    const factor = direction > 0 ? 1.25 : 0.8;
    this.zoomAt(this.zoom * factor, this.vw / 2, this.vh / 2);
  }

  // ---------------------------------------------------------------------------
  // Documents
  // ---------------------------------------------------------------------------

  private createDocument(width: number, height: number, background: Background, name: string) {
    if (this.textDraft) this.cancelText();
    this.width = width;
    this.height = height;
    this.background = background;
    this.docName = name;
    this.nextLayerNumber = 1;
    const backgroundLayer = this.makeLayer(width, height, {
      name: 'Background',
      fill: background === 'white' ? '#ffffff' : null,
    });
    this.layers = [backgroundLayer];
    this.activeLayerId = backgroundLayer.id;
    this.loadToken += 1;
    this.mode = { kind: 'idle' };
    this.resetSelectionState();
    this.checker = null;
    const snapshot = this.takeSnapshot();
    this.history.reset(snapshot);
    this.currentSnapshotId = snapshot.id;
    this.cleanSnapshotId = snapshot.id;
    this.fitMode = true;
    this.fitMaxZoom = 1;
    if (this.hasLayout) this.fitToView(this.fitMaxZoom);
    this.schedulePngSize();
    this.updateCursorCss();
    this.requestRender();
    this.emit();
  }

  newDocument(width: number, height: number, background: Background, name = 'Untitled') {
    const error = validateCanvasSize(width, height);
    if (error) throw new Error(error);
    this.createDocument(width, height, background, name);
  }

  async loadImage(
    blob: Blob,
    fallbackName = 'Imported image'
  ): Promise<{ width: number; height: number; scaled: boolean }> {
    const token = ++this.loadToken;
    const decoded = await decodeImage(blob);
    try {
      if (
        !Number.isFinite(decoded.width) ||
        !Number.isFinite(decoded.height) ||
        decoded.width < 1 ||
        decoded.height < 1
      ) {
        throw new Error('Image has no dimensions');
      }
      const fit = fitImageWithin(decoded.width, decoded.height);
      if (!fit.width || !fit.height) throw new Error('Image has no dimensions');
      // A newer import, new document or destroy superseded this decode while it was pending.
      if (token !== this.loadToken || this.destroyed) return fit;
      if (this.textDraft) this.cancelText();
      this.width = fit.width;
      this.height = fit.height;
      const imported = this.makeLayer(fit.width, fit.height, { name: 'Background' });
      imported.ctx.imageSmoothingEnabled = true;
      imported.ctx.imageSmoothingQuality = 'high';
      imported.ctx.drawImage(decoded.source, 0, 0, fit.width, fit.height);

      let hasTransparency = false;
      const pixels = imported.ctx.getImageData(0, 0, fit.width, fit.height).data;
      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] !== 255) {
          hasTransparency = true;
          break;
        }
      }

      this.layers = [imported];
      this.activeLayerId = imported.id;
      this.nextLayerNumber = 1;
      this.background = hasTransparency ? 'transparent' : 'white';
      this.docName = fileStem(fallbackName);
      this.mode = { kind: 'idle' };
      this.resetSelectionState();
      this.checker = null;

      const snapshot = this.takeSnapshot();
      this.history.reset(snapshot);
      this.currentSnapshotId = snapshot.id;
      this.cleanSnapshotId = snapshot.id;
      this.fitMode = true;
      this.fitMaxZoom = 1;
      if (this.hasLayout) this.fitToView(this.fitMaxZoom);
      this.schedulePngSize();
      this.updateCursorCss();
      this.requestRender();
      this.emit();
      return fit;
    } finally {
      decoded.release();
    }
  }

  resizeCanvas(width: number, height: number, anchor: Anchor) {
    const error = validateCanvasSize(width, height);
    if (error) throw new Error(error);
    if (this.mode.kind !== 'idle') return;
    if (this.textDraft) this.cancelText();
    if (this.floating) this.cancelSelection();
    else if (this.selRect) this.resetSelectionState();

    const placement = resizePlacement(this.width, this.height, width, height, anchor);
    const resized = this.layers.map((layer, index) => {
      const next = this.makeLayer(width, height, { id: layer.id, name: layer.name });
      next.visible = layer.visible;
      next.opacity = layer.opacity;
      next.ctx.imageSmoothingEnabled = false;
      if (index === 0 && this.background === 'white') {
        next.ctx.fillStyle = '#ffffff';
        next.ctx.fillRect(0, 0, width, height);
      }
      next.ctx.drawImage(
        layer.canvas,
        placement.sx,
        placement.sy,
        placement.sw,
        placement.sh,
        placement.dx,
        placement.dy,
        placement.sw,
        placement.sh
      );
      return next;
    });
    this.layers = resized;
    this.width = width;
    this.height = height;
    this.checker = null;
    this.pushHistory();
    this.fitMode = true;
    this.fitMaxZoom = 1;
    if (this.hasLayout) this.fitToView(this.fitMaxZoom);
    this.updateCursorCss();
    this.requestRender();
    this.emit();
  }

  clearCanvas(): boolean {
    if (this.mode.kind !== 'idle') return false;
    if (this.textDraft) this.cancelText();
    if (this.floating) this.cancelSelection();
    else if (this.selRect) this.resetSelectionState();

    const layer = this.activeLayer;
    const image = layer.ctx.getImageData(0, 0, this.width, this.height);
    const paper = this.isPaperLayer(layer);
    if (isCanvasBlank(image.data, paper ? this.background : 'transparent')) return false;

    layer.ctx.save();
    layer.ctx.globalCompositeOperation = 'source-over';
    if (paper) {
      layer.ctx.fillStyle = '#ffffff';
      layer.ctx.fillRect(0, 0, this.width, this.height);
    } else {
      layer.ctx.clearRect(0, 0, this.width, this.height);
    }
    layer.ctx.restore();
    this.pushHistory();
    this.updateCursorCss();
    this.requestRender();
    this.emit();
    return true;
  }

  undo() {
    if (this.mode.kind !== 'idle') return;
    if (this.textDraft) this.cancelText();
    if (this.floating) {
      this.finalizeSelection();
    } else if (this.selRect) {
      this.resetSelectionState();
    }
    const snapshot = this.history.undo();
    if (!snapshot) return;
    const dimsChanged = snapshot.width !== this.width || snapshot.height !== this.height;
    this.applySnapshot(snapshot);
    this.currentSnapshotId = snapshot.id;
    if (dimsChanged) {
      this.fitMode = true;
      this.fitMaxZoom = 1;
      if (this.hasLayout) this.fitToView(this.fitMaxZoom);
    }
    this.schedulePngSize();
    this.updateCursorCss();
    this.requestRender();
    this.emit();
  }

  redo() {
    if (this.mode.kind !== 'idle') return;
    if (this.textDraft) this.cancelText();
    if (this.floating) {
      this.cancelSelection();
    } else if (this.selRect) {
      this.resetSelectionState();
    }
    const snapshot = this.history.redo();
    if (!snapshot) return;
    const dimsChanged = snapshot.width !== this.width || snapshot.height !== this.height;
    this.applySnapshot(snapshot);
    this.currentSnapshotId = snapshot.id;
    if (dimsChanged) {
      this.fitMode = true;
      this.fitMaxZoom = 1;
      if (this.hasLayout) this.fitToView(this.fitMaxZoom);
    }
    this.schedulePngSize();
    this.updateCursorCss();
    this.requestRender();
    this.emit();
  }

  async exportBlob(): Promise<Blob> {
    return canvasToBlob(this.flattenToCanvas());
  }

  /**
   * Copies the active selection (or the entire flattened canvas) as a PNG blob.
   */
  async copyBlob(
    selectionOnly: boolean
  ): Promise<{ blob: Blob; width: number; height: number; scope: 'selection' | 'canvas' } | null> {
    const visual = this.visualSelection();
    if (selectionOnly && visual) {
      if (this.floating && this.transform) {
        const t = this.transform;
        const w = Math.max(1, Math.round(t.width));
        const h = Math.max(1, Math.round(t.height));
        const out = document.createElement('canvas');
        out.width = w;
        out.height = h;
        const ctx = out.getContext('2d');
        if (ctx) {
          const source = this.readPixels(this.floating);
          const destImage = ctx.getImageData(0, 0, w, h);
          compositeTransformedPixels(
            { width: w, height: h, data: destImage.data },
            source,
            { cx: w / 2, cy: h / 2, width: t.width, height: t.height, angle: t.angle }
          );
          ctx.putImageData(destImage, 0, 0);
        }
        return { blob: await canvasToBlob(out), width: w, height: h, scope: 'selection' };
      }
      const x = clamp(Math.round(visual.x), 0, this.width - 1);
      const y = clamp(Math.round(visual.y), 0, this.height - 1);
      const w = clamp(Math.round(visual.w), 1, this.width - x);
      const h = clamp(Math.round(visual.h), 1, this.height - y);
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      out.getContext('2d')?.drawImage(this.activeLayer.canvas, x, y, w, h, 0, 0, w, h);
      return { blob: await canvasToBlob(out), width: w, height: h, scope: 'selection' };
    }
    const out = this.flattenToCanvas();
    return { blob: await canvasToBlob(out), width: out.width, height: out.height, scope: 'canvas' };
  }

  private flattenToCanvas(): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = this.width;
    out.height = this.height;
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    if (this.background === 'white') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, this.width, this.height);
    }
    this.drawLayers(ctx, 0, 0, this.width, this.height);
    if (this.floating && this.transform) {
      this.compositeFloating(ctx, this.width, this.height);
    }
    return out;
  }

  private drawLayers(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number
  ) {
    for (const layer of this.layers) {
      if (!layer.visible || layer.opacity <= 0) continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      ctx.drawImage(layer.canvas, x, y, w, h);
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // Layers
  // ---------------------------------------------------------------------------

  addLayer(): boolean {
    if (!this.commitOpenEditing()) return false;
    const layer = this.makeLayer(this.width, this.height);
    this.layers.splice(this.activeIndex + 1, 0, layer);
    this.activeLayerId = layer.id;
    this.resetSelectionState();
    this.pushHistory();
    this.updateCursorCss();
    this.requestRender();
    this.emit();
    return true;
  }

  duplicateLayer(id?: string): boolean {
    if (!this.commitOpenEditing()) return false;
    const source = this.layerById(id);
    if (!source) return false;
    const copy = this.makeLayer(this.width, this.height, {
      name: this.uniqueLayerName(`${source.name} copy`),
    });
    copy.visible = source.visible;
    copy.opacity = source.opacity;
    copy.ctx.drawImage(source.canvas, 0, 0);
    const index = this.layers.indexOf(source);
    this.layers.splice(index + 1, 0, copy);
    this.activeLayerId = copy.id;
    this.resetSelectionState();
    this.pushHistory();
    this.requestRender();
    this.emit();
    return true;
  }

  deleteLayer(id?: string): boolean {
    if (!this.commitOpenEditing()) return false;
    if (this.layers.length <= 1) return false;
    const target = this.layerById(id);
    if (!target) return false;
    const index = this.layers.indexOf(target);
    this.layers.splice(index, 1);
    if (target.id === this.activeLayerId || !this.layers.some((l) => l.id === this.activeLayerId)) {
      const next = this.layers[Math.min(index, this.layers.length - 1)];
      this.activeLayerId = next.id;
    }
    this.resetSelectionState();
    this.pushHistory();
    this.requestRender();
    this.emit();
    return true;
  }

  setActiveLayer(id: string): boolean {
    if (id === this.activeLayerId) return false;
    if (!this.layers.some((layer) => layer.id === id)) return false;
    if (!this.commitOpenEditing()) return false;
    this.activeLayerId = id;
    this.resetSelectionState();
    this.updateCursorCss();
    this.requestRender();
    this.emit();
    return true;
  }

  renameLayer(id: string, name: string): boolean {
    if (!this.commitOpenEditing()) return false;
    const layer = this.layers.find((entry) => entry.id === id);
    if (!layer) return false;
    const next = name.trim().slice(0, 48);
    if (!next || next === layer.name) return false;
    layer.name = next;
    this.pushHistory();
    this.emit();
    return true;
  }

  setLayerVisible(id: string, visible: boolean): boolean {
    if (!this.commitOpenEditing()) return false;
    const layer = this.layers.find((entry) => entry.id === id);
    if (!layer || layer.visible === visible) return false;
    layer.visible = visible;
    this.pushHistory();
    this.requestRender();
    this.emit();
    return true;
  }

  setLayerOpacity(id: string, opacity: number, options: { live?: boolean } = {}): boolean {
    const layer = this.layers.find((entry) => entry.id === id);
    if (!layer) return false;
    const next = clamp(opacity, 0, 1);
    if (this.mode.kind !== 'idle') return false;
    if (layer.opacity === next) {
      if (options.live) return false;
      const pushed = this.pushHistory();
      if (pushed) this.emit();
      return pushed;
    }
    layer.opacity = next;
    if (!options.live) this.pushHistory();
    this.requestRender();
    this.emit();
    return true;
  }

  moveLayer(id: string, direction: 'up' | 'down'): boolean {
    if (!this.commitOpenEditing()) return false;
    const layer = this.layers.find((entry) => entry.id === id);
    if (!layer) return false;
    const index = this.layers.indexOf(layer);
    const target = direction === 'up' ? index + 1 : index - 1;
    if (target < 0 || target >= this.layers.length) return false;
    this.layers.splice(index, 1);
    this.layers.splice(target, 0, layer);
    this.resetSelectionState();
    this.pushHistory();
    this.requestRender();
    this.emit();
    return true;
  }

  mergeLayerDown(id?: string): boolean {
    if (!this.commitOpenEditing()) return false;
    const upper = this.layerById(id);
    if (!upper) return false;
    const index = this.layers.indexOf(upper);
    if (index <= 0) return false;
    const lower = this.layers[index - 1];
    lower.ctx.save();
    lower.ctx.globalAlpha = upper.opacity;
    lower.ctx.imageSmoothingEnabled = false;
    lower.ctx.drawImage(upper.canvas, 0, 0);
    lower.ctx.restore();
    this.layers.splice(index, 1);
    this.activeLayerId = lower.id;
    this.resetSelectionState();
    this.pushHistory();
    this.requestRender();
    this.emit();
    return true;
  }

  // ---------------------------------------------------------------------------
  // Selection
  // ---------------------------------------------------------------------------

  hasSelection(): boolean {
    return this.visualSelection() !== null;
  }

  /** Current transform box for the overlay (marquee or lifted transform). */
  selectionInfo(): SelectionInfo | null {
    if (this.transform) return { ...this.transform, lifted: true };
    if (!this.selRect || this.selRect.w < 1 || this.selRect.h < 1) return null;
    const t = selectionToTransform(this.selRect);
    return { ...t, lifted: false };
  }

  private visualSelection(): Rect | null {
    if (this.transform) {
      const b = transformBounds(this.transform);
      if (b.w < 0.001 || b.h < 0.001) return null;
      return b;
    }
    if (!this.selRect) return null;
    if (this.selRect.w < 1 || this.selRect.h < 1) return null;
    return {
      x: Math.round(this.selRect.x),
      y: Math.round(this.selRect.y),
      w: Math.round(this.selRect.w),
      h: Math.round(this.selRect.h),
    };
  }

  private selectionContains(point: Point): boolean {
    if (this.transform) return pointInTransform(point, this.transform);
    const visual = this.visualSelection();
    return Boolean(visual && pointInRect(point, visual));
  }

  selectAll() {
    if (this.mode.kind !== 'idle') return;
    if (this.floating) this.finalizeSelection();
    else if (this.selRect) this.resetSelectionState();
    this.selRect = { x: 0, y: 0, w: this.width, h: this.height };
    this.transform = null;
    this.transformDirty = false;
    this.startAnts();
    this.updateCursorCss();
    this.requestRender();
    this.emit();
  }

  /** Applies (stamps) a floating selection or transform, or simply clears a marquee. */
  applySelection() {
    if (this.mode.kind !== 'idle') return;
    if (this.hasSelection()) this.finalizeSelection();
  }

  cancelSelection() {
    if (this.mode.kind !== 'idle') return;
    if (this.floating && this.captureBase) {
      // Put the cut pixels back exactly where they were.
      this.baseCtx.putImageData(this.captureBase, 0, 0);
      this.resetSelectionState();
      this.updateCursorCss();
      this.requestRender();
      this.emit();
    } else if (this.selRect || this.transform || this.floating) {
      this.resetSelectionState();
      this.updateCursorCss();
      this.requestRender();
      this.emit();
    }
  }

  // ---------------------------------------------------------------------------
  // Direct transform handles + whole-image operations
  // ---------------------------------------------------------------------------

  /** Lifts the marquee pixels onto the transform layer; safe to call repeatedly. */
  beginSelectionTransform(options: { duplicate?: boolean } = {}): boolean {
    if (this.mode.kind !== 'idle') return false;
    if (this.textDraft) this.commitText();
    if (this.transform) return true;
    if (!this.selRect) return false;
    return this.cutSelectionToFloating(options.duplicate === true) && this.transform !== null;
  }

  previewSelectionTransform(patch: Partial<Transform>): boolean {
    if (this.mode.kind !== 'idle' || !this.transform) return false;
    const current = this.transform;
    const next: Transform = {
      cx: patch.cx ?? current.cx,
      cy: patch.cy ?? current.cy,
      width: Math.max(MIN_TRANSFORM_SIZE, patch.width ?? current.width),
      height: Math.max(MIN_TRANSFORM_SIZE, patch.height ?? current.height),
      angle: patch.angle !== undefined ? normalizeAngle(patch.angle) : current.angle,
    };
    if (
      next.cx === current.cx &&
      next.cy === current.cy &&
      next.width === current.width &&
      next.height === current.height &&
      next.angle === current.angle
    ) {
      return true;
    }
    this.transform = next;
    this.transformDirty = true;
    this.requestRender();
    this.emit();
    return true;
  }

  /** Moves the selection/transform by a document-space delta (nudge, move). */
  nudgeSelection(dx: number, dy: number): boolean {
    if (this.mode.kind !== 'idle') return false;
    if (!this.hasSelection()) return false;
    if (!this.transform && !this.beginSelectionTransform()) return false;
    return this.previewSelectionTransform(moveTransform(this.transform!, dx, dy));
  }

  /** Starts a free transform around the whole active layer (or current selection). */
  startFreeTransform(): boolean {
    if (this.mode.kind !== 'idle') return false;
    if (this.textDraft) this.commitText();
    if (this.tool !== 'select') {
      this.tool = 'select';
    }
    if (!this.selRect && !this.transform) {
      this.selRect = { x: 0, y: 0, w: this.width, h: this.height };
    }
    return this.beginSelectionTransform();
  }

  // ---------------------------------------------------------------------------
  // Text tool
  // ---------------------------------------------------------------------------

  hasTextDraft(): boolean {
    return this.textDraft !== null;
  }

  /** Updates the live text preview while the inline editor is open. */
  previewText(text: string) {
    if (!this.textDraft || this.textDraft.text === text) return;
    this.textDraft.text = text;
    this.requestRender();
  }

  /**
   * Rasterizes the active text draft onto the canvas as a single undoable edit.
   * Blank or whitespace-only entries are discarded without touching history.
   */
  commitText(text?: string): boolean {
    const draft = this.textDraft;
    if (!draft) return false;
    if (text !== undefined) draft.text = text;
    this.textDraft = null;
    this.textPreview = null;
    this.opts.onTextEnd?.();
    let changed = false;
    if (textHasInk(draft.text)) {
      const ctx = this.baseCtx;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      this.paintText(ctx, draft.text, draft.x, draft.y);
      ctx.restore();
      changed = this.pushHistory();
    }
    this.updateCursorCss();
    this.requestRender();
    this.emit();
    return changed;
  }

  /** Discards the active text draft without changing the canvas. */
  cancelText(): boolean {
    if (!this.textDraft) return false;
    this.textDraft = null;
    this.textPreview = null;
    this.opts.onTextEnd?.();
    this.updateCursorCss();
    this.requestRender();
    this.emit();
    return true;
  }

  private beginTextAt(doc: Point) {
    if (this.textDraft) this.commitText();
    this.textDraft = {
      x: clamp(Math.round(doc.x), 0, this.width),
      y: clamp(Math.round(doc.y), 0, this.height),
      text: '',
    };
    this.textPreview = null;
    this.opts.onTextStart?.({ x: this.textDraft.x, y: this.textDraft.y });
    this.updateCursorCss();
    this.requestRender();
  }

  /** Draws each line of `text` onto a document-resolution context. */
  private paintText(
    ctx: CanvasRenderingContext2D,
    text: string,
    originX: number,
    originY: number
  ) {
    const options = this.textOptions;
    const lines = splitTextLines(text);
    const lineHeight = textLineHeight(options.size);
    const halfLeading = (lineHeight - options.size) / 2;
    ctx.fillStyle = this.color;
    ctx.font = textFontCss(options);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].length === 0) continue;
      ctx.fillText(lines[i], originX, originY + i * lineHeight + halfLeading);
    }
  }

  /**
   * Renders the in-progress text at document resolution first, then blits it
   * through the workspace transform, so the preview matches the committed pixels.
   */
  private renderTextPreview(
    ctx: CanvasRenderingContext2D,
    originX: number,
    originY: number
  ) {
    const draft = this.textDraft;
    if (!draft) return;
    const options = this.textOptions;
    const key = `${draft.text}\u0000${this.color}\u0000${options.font}|${options.size}|${options.bold}|${options.italic}`;
    if (!this.textPreview || this.textPreview.key !== key) {
      const fontCss = textFontCss(options);
      const measure = this.baseCtx;
      measure.save();
      measure.font = fontCss;
      const layout = layoutTextBlock(draft.text, options.size, (line) => {
        const metrics = measure.measureText(line);
        return metrics ? metrics.width : 0;
      });
      measure.restore();
      const pad = 2;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(layout.width) + pad * 2);
      canvas.height = Math.max(1, Math.ceil(layout.height) + pad * 2);
      const pctx = canvas.getContext('2d');
      if (pctx) this.paintText(pctx, draft.text, pad, pad);
      this.textPreview = { key, canvas };
    }
    const preview = this.textPreview;
    if (!preview) return;
    const pad = 2;
    ctx.save();
    ctx.imageSmoothingEnabled = this.zoom < 1;
    ctx.imageSmoothingQuality = this.zoom < 1 ? 'high' : 'low';
    ctx.drawImage(
      preview.canvas,
      originX + (draft.x - pad) * this.zoom,
      originY + (draft.y - pad) * this.zoom,
      preview.canvas.width * this.zoom,
      preview.canvas.height * this.zoom
    );
    ctx.restore();
  }

  deleteSelection(): boolean {
    if (this.mode.kind !== 'idle') return false;
    const visual = this.visualSelection();
    if (!visual) return false;

    if (this.floating) {
      const changed = !this.duplicateFloating;
      // A normal lift already cut pixels from the layer; dropping the floating copy deletes them.
      // An Alt-duplicate leaves the original untouched.
      this.resetSelectionState();
      if (changed) this.pushHistory();
    } else {
      const x = clamp(Math.round(visual.x), 0, this.width - 1);
      const y = clamp(Math.round(visual.y), 0, this.height - 1);
      const w = clamp(Math.round(visual.w), 1, this.width - x);
      const h = clamp(Math.round(visual.h), 1, this.height - y);
      this.fillRegion(x, y, w, h);
      this.resetSelectionState();
      this.pushHistory();
    }
    this.updateCursorCss();
    this.requestRender();
    this.emit();
    return true;
  }

  private fillRegion(x: number, y: number, w: number, h: number) {
    const layer = this.activeLayer;
    const ctx = layer.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    if (this.isPaperLayer(layer)) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, w, h);
    } else {
      ctx.clearRect(x, y, w, h);
    }
    ctx.restore();
  }

  private readPixels(canvas: HTMLCanvasElement): PixelBuffer {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data: image.data };
  }

  private writePixels(
    ctx: CanvasRenderingContext2D,
    buffer: PixelBuffer,
    dx = 0,
    dy = 0
  ) {
    const image = ctx.createImageData
      ? ctx.createImageData(buffer.width, buffer.height)
      : ctx.getImageData(dx, dy, buffer.width, buffer.height);
    image.data.set(buffer.data);
    ctx.putImageData(image, dx, dy);
  }

  private compositeFloating(ctx: CanvasRenderingContext2D, width: number, height: number) {
    if (!this.floating || !this.transform) return;
    const source = this.readPixels(this.floating);
    const destImage = ctx.getImageData(0, 0, width, height);
    const dest: PixelBuffer = { width, height, data: destImage.data };
    compositeTransformedPixels(dest, source, this.transform);
    ctx.putImageData(destImage, 0, 0);
  }

  private stampFloating() {
    if (!this.floating || !this.transform) return;
    this.compositeFloating(this.baseCtx, this.width, this.height);
  }

  private cutSelectionToFloating(duplicate = false): boolean {
    if (!this.selRect) return false;
    const rect = this.selRect;
    const clipped: Rect = {
      x: clamp(Math.round(rect.x), 0, this.width),
      y: clamp(Math.round(rect.y), 0, this.height),
      w: clamp(Math.round(rect.w), 0, this.width),
      h: clamp(Math.round(rect.h), 0, this.height),
    };
    clipped.w = Math.min(clipped.w, this.width - clipped.x);
    clipped.h = Math.min(clipped.h, this.height - clipped.y);
    if (clipped.w < 1 || clipped.h < 1) return false;
    const float = document.createElement('canvas');
    float.width = clipped.w;
    float.height = clipped.h;
    float
      .getContext('2d')
      ?.drawImage(this.base, clipped.x, clipped.y, clipped.w, clipped.h, 0, 0, clipped.w, clipped.h);
    if (duplicate) {
      this.captureBase = null;
      this.duplicateFloating = true;
    } else {
      this.captureBase = this.baseCtx.getImageData(0, 0, this.width, this.height);
      this.duplicateFloating = false;
      this.fillRegion(clipped.x, clipped.y, clipped.w, clipped.h);
    }
    this.floating = float;
    this.selRect = { x: clipped.x, y: clipped.y, w: clipped.w, h: clipped.h };
    this.transform = selectionToTransform(clipped);
    this.transformDirty = false;
    this.requestRender();
    this.emit();
    return true;
  }

  private finalizeSelection() {
    if (!this.floating || !this.transform) {
      this.resetSelectionState();
      this.updateCursorCss();
      this.requestRender();
      this.emit();
      return;
    }
    if (this.transformDirty) {
      this.stampFloating();
      this.resetSelectionState();
      this.pushHistory();
    } else {
      // Nothing moved/scaled/rotated: restore the lifted pixels, or discard a duplicate copy.
      if (this.captureBase) this.baseCtx.putImageData(this.captureBase, 0, 0);
      this.resetSelectionState();
    }
    this.updateCursorCss();
    this.requestRender();
    this.emit();
  }

  private resetSelectionState() {
    this.selRect = null;
    this.floating = null;
    this.captureBase = null;
    this.transform = null;
    this.transformDirty = false;
    this.duplicateFloating = false;
    this.stopAnts();
  }

  private setMarquee(rect: Rect) {
    this.resetSelectionState();
    const x = clamp(Math.round(rect.x), 0, this.width);
    const y = clamp(Math.round(rect.y), 0, this.height);
    const w = clamp(Math.round(rect.w), 0, this.width - x);
    const h = clamp(Math.round(rect.h), 0, this.height - y);
    if (w < 1 || h < 1) return;
    this.selRect = { x, y, w, h };
    this.startAnts();
  }

  /** Stamps any live transform, clears selection and returns the document-space bounds affected. */
  private consumeSelectionBounds(): Rect | null {
    let bounds: Rect | null = null;
    if (this.transform && this.floating) {
      const b = transformBounds(this.transform);
      bounds = {
        x: clamp(Math.floor(b.x), 0, this.width),
        y: clamp(Math.floor(b.y), 0, this.height),
        w: 0,
        h: 0,
      };
      bounds.w = clamp(Math.ceil(b.x + b.w), 0, this.width) - bounds.x;
      bounds.h = clamp(Math.ceil(b.y + b.h), 0, this.height) - bounds.y;
      if (this.transformDirty) this.stampFloating();
      else if (this.captureBase) this.baseCtx.putImageData(this.captureBase, 0, 0);
    } else if (this.selRect) {
      const x = clamp(Math.round(this.selRect.x), 0, this.width);
      const y = clamp(Math.round(this.selRect.y), 0, this.height);
      bounds = {
        x,
        y,
        w: clamp(Math.round(this.selRect.w), 0, this.width - x),
        h: clamp(Math.round(this.selRect.h), 0, this.height - y),
      };
    }
    this.resetSelectionState();
    if (!bounds || bounds.w < 1 || bounds.h < 1) return null;
    return bounds;
  }

  // ---------------------------------------------------------------------------
  // Whole-image / selection image operations
  // ---------------------------------------------------------------------------

  private replaceAllLayers(
    transformLayer: (layer: Layer) => { width: number; height: number; buffer?: PixelBuffer; canvas?: HTMLCanvasElement },
    nextWidth: number,
    nextHeight: number
  ) {
    const nextLayers: Layer[] = [];
    for (const layer of this.layers) {
      const result = transformLayer(layer);
      const next = this.makeLayer(result.width, result.height, { id: layer.id, name: layer.name });
      next.visible = layer.visible;
      next.opacity = layer.opacity;
      if (result.canvas) {
        next.ctx.drawImage(result.canvas, 0, 0);
      } else if (result.buffer) {
        this.writePixels(next.ctx, result.buffer);
      }
      nextLayers.push(next);
    }
    this.layers = nextLayers;
    this.width = nextWidth;
    this.height = nextHeight;
    this.checker = null;
  }

  flip(axis: 'horizontal' | 'vertical'): boolean {
    if (this.mode.kind !== 'idle') return false;
    if (this.textDraft) this.commitText();
    const selected = this.hasSelection();
    if (selected) {
      const rect = this.consumeSelectionBounds();
      if (!rect) return false;
      const block = this.activeLayer.ctx.getImageData(rect.x, rect.y, rect.w, rect.h);
      const source: PixelBuffer = { width: rect.w, height: rect.h, data: block.data };
      const flipped = flipPixels(source, axis);
      this.fillRegion(rect.x, rect.y, rect.w, rect.h);
      this.writePixels(this.activeLayer.ctx, flipped, rect.x, rect.y);
      this.setMarquee({ x: rect.x, y: rect.y, w: rect.w, h: rect.h });
      this.pushHistory();
      this.updateCursorCss();
      this.requestRender();
      this.emit();
      return true;
    }
    if (this.floating) {
      // Defensive fallback: no marquee state but floating pixels exist.
      this.consumeSelectionBounds();
    }
    const buffers = this.layers.map((layer) => ({ layer, pixels: this.readPixels(layer.canvas) }));
    this.replaceAllLayers(
      (layer) => {
        const entry = buffers.find((b) => b.layer.id === layer.id);
        const source = entry?.pixels ?? { width: this.width, height: this.height, data: new Uint8ClampedArray(this.width * this.height * 4) };
        return { width: this.width, height: this.height, buffer: flipPixels(source, axis) };
      },
      this.width,
      this.height
    );
    this.pushHistory();
    this.requestRender();
    this.emit();
    return true;
  }

  rotate90(direction: 'cw' | 'ccw'): boolean {
    if (this.mode.kind !== 'idle') return false;
    if (this.textDraft) this.commitText();
    const clockwise = direction === 'cw';
    const selected = this.hasSelection();
    if (selected) {
      const rect = this.consumeSelectionBounds();
      if (!rect) return false;
      const block = this.activeLayer.ctx.getImageData(rect.x, rect.y, rect.w, rect.h);
      const source: PixelBuffer = { width: rect.w, height: rect.h, data: block.data };
      const rotated = rotate90Pixels(source, clockwise);
      this.fillRegion(rect.x, rect.y, rect.w, rect.h);
      const nx = Math.round(rect.x + rect.w / 2 - rotated.width / 2);
      const ny = Math.round(rect.y + rect.h / 2 - rotated.height / 2);
      const clipped: Rect = {
        x: Math.max(0, nx),
        y: Math.max(0, ny),
        w: 0,
        h: 0,
      };
      // Draw the rotated block, clipping to the canvas, then select its visible bounds.
      const drawX = Math.max(0, nx);
      const drawY = Math.max(0, ny);
      const cropLeft = drawX - nx;
      const cropTop = drawY - ny;
      const visibleW = Math.min(rotated.width - cropLeft, this.width - drawX);
      const visibleH = Math.min(rotated.height - cropTop, this.height - drawY);
      if (visibleW > 0 && visibleH > 0) {
        const cropped = new Uint8ClampedArray(visibleW * visibleH * 4);
        for (let y = 0; y < visibleH; y++) {
          const srcStart = ((y + cropTop) * rotated.width + cropLeft) * 4;
          cropped.set(rotated.data.subarray(srcStart, srcStart + visibleW * 4), y * visibleW * 4);
        }
        this.writePixels(this.activeLayer.ctx, { width: visibleW, height: visibleH, data: cropped }, drawX, drawY);
        clipped.w = visibleW;
        clipped.h = visibleH;
      } else {
        clipped.x = clamp(nx, 0, this.width);
        clipped.y = clamp(ny, 0, this.height);
      }
      this.setMarquee(clipped);
      this.pushHistory();
      this.updateCursorCss();
      this.requestRender();
      this.emit();
      return true;
    }
    const buffers = this.layers.map((layer) => ({ layer, pixels: this.readPixels(layer.canvas) }));
    const nextWidth = this.height;
    const nextHeight = this.width;
    this.replaceAllLayers(
      (layer) => {
        const entry = buffers.find((b) => b.layer.id === layer.id);
        const source = entry?.pixels ?? { width: this.width, height: this.height, data: new Uint8ClampedArray(this.width * this.height * 4) };
        return { width: nextWidth, height: nextHeight, buffer: rotate90Pixels(source, clockwise) };
      },
      nextWidth,
      nextHeight
    );
    this.pushHistory();
    this.fitMode = true;
    this.fitMaxZoom = 1;
    if (this.hasLayout) this.fitToView(this.fitMaxZoom);
    this.updateCursorCss();
    this.requestRender();
    this.emit();
    return true;
  }

  cropToSelection(): boolean {
    if (this.mode.kind !== 'idle') return false;
    if (this.textDraft) this.commitText();
    if (!this.hasSelection() && !this.selRect && !this.transform) return false;
    const rect = this.consumeSelectionBounds();
    if (!rect) return false;
    const buffers = this.layers.map((layer) => ({ layer, pixels: this.readPixels(layer.canvas) }));
    const nextLayers: Layer[] = [];
    for (const layer of this.layers) {
      const source = buffers.find((b) => b.layer.id === layer.id)!.pixels;
      const cropped = new Uint8ClampedArray(rect.w * rect.h * 4);
      for (let y = 0; y < rect.h; y++) {
        const srcStart = ((rect.y + y) * source.width + rect.x) * 4;
        cropped.set(source.data.subarray(srcStart, srcStart + rect.w * 4), y * rect.w * 4);
      }
      const next = this.makeLayer(rect.w, rect.h, { id: layer.id, name: layer.name });
      next.visible = layer.visible;
      next.opacity = layer.opacity;
      this.writePixels(next.ctx, { width: rect.w, height: rect.h, data: cropped });
      nextLayers.push(next);
    }
    this.layers = nextLayers;
    this.width = rect.w;
    this.height = rect.h;
    this.checker = null;
    this.resetSelectionState();
    this.pushHistory();
    this.fitMode = true;
    this.fitMaxZoom = 1;
    if (this.hasLayout) this.fitToView(this.fitMaxZoom);
    this.updateCursorCss();
    this.requestRender();
    this.emit();
    return true;
  }

  // ---------------------------------------------------------------------------
  // History helpers
  // ---------------------------------------------------------------------------

  private takeSnapshot(): Snapshot {
    return {
      id: this.nextSnapshotId++,
      width: this.width,
      height: this.height,
      background: this.background,
      activeLayerId: this.activeLayerId,
      layers: this.layers.map((layer) => ({
        id: layer.id,
        name: layer.name,
        visible: layer.visible,
        opacity: layer.opacity,
        image: layer.ctx.getImageData(0, 0, this.width, this.height),
      })),
    };
  }

  private snapshotsEqual(a: Snapshot, b: Snapshot): boolean {
    if (
      a.width !== b.width ||
      a.height !== b.height ||
      a.background !== b.background ||
      a.layers.length !== b.layers.length
    ) {
      return false;
    }
    for (let i = 0; i < a.layers.length; i++) {
      const al = a.layers[i];
      const bl = b.layers[i];
      if (
        al.id !== bl.id ||
        al.name !== bl.name ||
        al.visible !== bl.visible ||
        al.opacity !== bl.opacity ||
        !samePixels(al.image, bl.image)
      ) {
        return false;
      }
    }
    return true;
  }

  private pushHistory(): boolean {
    const snapshot = this.takeSnapshot();
    const previous = this.history.current();
    if (this.snapshotsEqual(previous, snapshot)) {
      return false;
    }
    this.history.push(snapshot);
    this.currentSnapshotId = snapshot.id;
    this.markLayersChanged();
    this.schedulePngSize();
    return true;
  }

  private applySnapshot(snapshot: Snapshot) {
    this.resetSelectionState();
    this.background = snapshot.background;
    const dimsChanged = this.width !== snapshot.width || this.height !== snapshot.height;
    this.width = snapshot.width;
    this.height = snapshot.height;
    if (dimsChanged) this.checker = null;
    this.layers = snapshot.layers.map((ls) => {
      const layer = this.makeLayer(snapshot.width, snapshot.height, {
        id: ls.id,
        name: ls.name,
      });
      layer.visible = ls.visible;
      layer.opacity = ls.opacity;
      layer.ctx.putImageData(ls.image, 0, 0);
      return layer;
    });
    this.activeLayerId = snapshot.layers.some((layer) => layer.id === snapshot.activeLayerId)
      ? snapshot.activeLayerId
      : (this.layers[this.layers.length - 1]?.id ?? '');
    this.markLayersChanged();
  }

  // ---------------------------------------------------------------------------
  // Workspace layout, zoom and pan
  // ---------------------------------------------------------------------------

  resizeWorkspace() {
    if (this.destroyed) return;
    const rect = this.canvas.getBoundingClientRect();
    const vw = Math.max(1, Math.round(rect.width));
    const vh = Math.max(1, Math.round(rect.height));
    const oldVw = this.vw;
    const oldVh = this.vh;
    const hadLayout = this.hasLayout;

    this.dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    this.vw = vw;
    this.vh = vh;
    const backingW = Math.round(vw * this.dpr);
    const backingH = Math.round(vh * this.dpr);
    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }

    if (!hadLayout) {
      this.hasLayout = true;
      this.fitToView(this.fitMaxZoom);
    } else if (this.fitMode) {
      this.fitToView(this.fitMaxZoom);
    } else {
      this.panX = Math.round(this.panX + (vw - oldVw) / 2);
      this.panY = Math.round(this.panY + (vh - oldVh) / 2);
    }
    this.requestRender();
    this.emit();
  }

  private fitToView(maxZoom: number) {
    this.fitMode = true;
    this.fitMaxZoom = maxZoom;
    if (!this.hasLayout) return;
    const pad = clamp(Math.min(this.vw, this.vh) * 0.075, 22, 56);
    const availW = Math.max(1, this.vw - pad * 2);
    const availH = Math.max(1, this.vh - pad * 2);
    const scale = Math.min(availW / this.width, availH / this.height, maxZoom);
    this.zoom = clamp(scale, MIN_ZOOM, MAX_ZOOM);
    this.panX = Math.round((this.vw - this.width * this.zoom) / 2);
    this.panY = Math.round((this.vh - this.height * this.zoom) / 2);
  }

  private zoomAt(nextZoom: number, anchorX: number, anchorY: number) {
    const target = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    if (Math.abs(target - this.zoom) < 0.0001) return;
    const docX = (anchorX - this.panX) / this.zoom;
    const docY = (anchorY - this.panY) / this.zoom;
    this.zoom = target;
    this.panX = Math.round(anchorX - docX * target);
    this.panY = Math.round(anchorY - docY * target);
    this.fitMode = false;
    this.requestRender();
    this.emit();
  }

  // ---------------------------------------------------------------------------
  // Pointer + wheel handling
  // ---------------------------------------------------------------------------

  private viewPos(event: { clientX: number; clientY: number }): Point {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private toDoc(view: Point): Point {
    return { x: (view.x - this.panX) / this.zoom, y: (view.y - this.panY) / this.zoom };
  }

  private clampToDoc(point: Point): Point {
    return { x: clamp(point.x, 0, this.width), y: clamp(point.y, 0, this.height) };
  }

  private isInsideDoc(point: Point): boolean {
    return point.x >= 0 && point.y >= 0 && point.x <= this.width && point.y <= this.height;
  }

  private updateCursorFromDoc(doc: Point, inside: boolean): boolean {
    const next =
      inside && this.isInsideDoc(doc)
        ? {
            x: clamp(Math.floor(doc.x), 0, this.width - 1),
            y: clamp(Math.floor(doc.y), 0, this.height - 1),
          }
        : null;
    const changed =
      (next === null) !== (this.cursor === null) ||
      (next !== null && this.cursor !== null && (next.x !== this.cursor.x || next.y !== this.cursor.y));
    this.cursor = next;
    this.pointerInsidePaper = inside && this.isInsideDoc(doc);
    this.pointerDoc = doc;
    return changed;
  }

  private updateCursorCss() {
    let cursor = 'default';
    const mode = this.mode.kind;
    const paintTool = this.tool === 'pencil' || this.tool === 'brush' || this.tool === 'eraser';

    if (mode === 'pan') {
      cursor = 'grabbing';
    } else if (mode === 'move-selection') {
      cursor = 'move';
    } else if (this.spaceHeld) {
      cursor = 'grab';
    } else if (mode === 'idle' && paintTool && this.pointerInsidePaper) {
      cursor = 'none';
    } else if (this.tool === 'hand') {
      cursor = 'grab';
    } else if (this.tool === 'select') {
      cursor =
        this.hasSelection() && this.pointerInsidePaper && this.pointerDoc && this.selectionContains(this.pointerDoc)
          ? 'move'
          : 'default';
    } else if (this.tool === 'text') {
      cursor = this.pointerInsidePaper ? 'text' : 'default';
    } else if (this.tool === 'eyedropper' || this.tool === 'fill') {
      cursor = 'crosshair';
    } else if (this.tool === 'line' || this.tool === 'rect' || this.tool === 'ellipse') {
      cursor = this.pointerInsidePaper ? 'crosshair' : 'default';
    }
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }

  private onContextMenu = (event: Event) => {
    event.preventDefault();
  };

  private onWindowBlur = () => {
    if (this.spaceHeld) {
      this.spaceHeld = false;
      this.updateCursorCss();
      this.requestRender();
    }
    // A drag can lose its pointerup when focus leaves the window; don't leave the engine stuck.
    if (this.mode.kind !== 'idle') this.abortMode();
  };

  private onPointerDown = (event: PointerEvent) => {
    if (this.mode.kind !== 'idle') return;
    if (event.button !== 0 && event.button !== 1 && event.button !== 2) return;
    const secondary = event.button === 2;

    this.canvas.focus({ preventScroll: true });
    const view = this.viewPos(event);
    const doc = this.toDoc(view);
    const inside = this.isInsideDoc(doc);
    this.updateCursorFromDoc(doc, inside);

    // Pan: middle mouse, Space + drag, or the Pan tool.
    if (event.button === 1 || this.spaceHeld || (this.tool === 'hand' && (event.button === 0 || event.button === 2))) {
      event.preventDefault();
      this.capturePointer(event.pointerId);
      this.mode = {
        kind: 'pan',
        pointerId: event.pointerId,
        startVX: view.x,
        startVY: view.y,
        startPanX: this.panX,
        startPanY: this.panY,
      };
      this.fitMode = false;
      this.updateCursorCss();
      this.requestRender();
      return;
    }

    if (this.tool === 'select') {
      if (event.button !== 0) return;
      this.handleSelectDown(event, doc, inside);
      return;
    }
    if (event.button !== 0 && event.button !== 2) return;

    if (!inside) return;
    event.preventDefault();
    this.activeColor = secondary ? this.secondaryColor : this.color;

    // Alt-click is a quick eyedropper from any paint tool (right button picks the secondary color).
    if (event.altKey) {
      this.pickColorAt(doc, secondary);
      return;
    }

    if (this.tool === 'eyedropper') {
      this.pickColorAt(doc, secondary);
      return;
    }

    if (this.tool === 'fill') {
      this.applyFillAt(doc, this.activeColor);
      return;
    }

    if (this.tool === 'text') {
      if (secondary) return;
      this.activeColor = this.color;
      this.beginTextAt(doc);
      return;
    }

    const point = this.clampToDoc(doc);

    if (this.tool === 'pencil' || this.tool === 'brush' || this.tool === 'eraser') {
      this.capturePointer(event.pointerId);
      this.mode = {
        kind: 'freehand',
        pointerId: event.pointerId,
        lastPoint: point,
        lastMid: point,
        moved: false,
      };
      this.prepareStroke(this.tool === 'eraser');
      this.drawDot(point);
      this.updateCursorCss();
      this.requestRender();
      return;
    }

    if (this.tool === 'line' || this.tool === 'rect' || this.tool === 'ellipse') {
      this.capturePointer(event.pointerId);
      this.mode = {
        kind: 'shape',
        pointerId: event.pointerId,
        tool: this.tool,
        start: point,
        end: point,
        shift: event.shiftKey,
      };
      this.updateCursorCss();
      this.requestRender();
    }
  };

  private handleSelectDown(event: PointerEvent, doc: Point, inside: boolean) {
    const point = this.clampToDoc(doc);

    if (this.hasSelection() && inside && this.selectionContains(doc)) {
      event.preventDefault();
      this.capturePointer(event.pointerId);
      if (!this.floating) this.cutSelectionToFloating(event.altKey);
      if (!this.transform) return;
      this.mode = {
        kind: 'move-selection',
        pointerId: event.pointerId,
        startDoc: point,
        startCenter: { x: this.transform.cx, y: this.transform.cy },
        moved: false,
      };
      this.updateCursorCss();
      this.requestRender();
      this.emit();
      return;
    }

    // A click outside the active selection commits it first (and then starts a new marquee).
    if (this.selRect || this.transform || this.floating) {
      if (this.floating) this.finalizeSelection();
      else this.resetSelectionState();
    }

    if (!inside) {
      this.updateCursorCss();
      this.requestRender();
      this.emit();
      return;
    }

    event.preventDefault();
    this.capturePointer(event.pointerId);
    this.mode = { kind: 'marquee', pointerId: event.pointerId, start: point, end: point };
    this.selRect = { x: point.x, y: point.y, w: 0, h: 0 };
    this.floating = null;
    this.captureBase = null;
    this.transform = null;
    this.transformDirty = false;
    this.duplicateFloating = false;
    this.startAnts();
    this.updateCursorCss();
    this.requestRender();
  }

  private capturePointer(pointerId: number) {
    try {
      this.canvas.setPointerCapture(pointerId);
    } catch {
      // Some synthetic pointers cannot be captured; drag still works inside the canvas.
    }
  }

  private releasePointer(pointerId: number) {
    try {
      if (this.canvas.hasPointerCapture(pointerId)) this.canvas.releasePointerCapture(pointerId);
    } catch {
      // Ignore.
    }
  }

  private onPointerMove = (event: PointerEvent) => {
    const view = this.viewPos(event);
    const doc = this.toDoc(view);
    const inside = this.isInsideDoc(doc);
    this.pointerView = view;
    const cursorChanged = this.updateCursorFromDoc(doc, inside);
    const mode = this.mode;

    if (mode.kind === 'idle') {
      this.updateCursorCss();
      this.requestRender();
      if (cursorChanged) this.emit();
      return;
    }

    if (mode.pointerId !== event.pointerId) return;

    switch (mode.kind) {
      case 'pan': {
        this.panX = Math.round(mode.startPanX + (view.x - mode.startVX));
        this.panY = Math.round(mode.startPanY + (view.y - mode.startVY));
        this.requestRender();
        this.emit();
        break;
      }
      case 'freehand': {
        const point = this.clampToDoc(doc);
        this.strokeSegment(point);
        mode.lastPoint = point;
        mode.moved = true;
        this.requestRender();
        this.emit();
        break;
      }
      case 'shape': {
        const point = this.clampToDoc(doc);
        mode.end = constrainEnd(mode.tool, mode.start, point, event.shiftKey);
        mode.shift = event.shiftKey;
        this.requestRender();
        this.emit();
        break;
      }
      case 'marquee': {
        mode.end = this.clampToDoc(doc);
        this.selRect = normalizeRect(mode.start, mode.end);
        this.requestRender();
        this.emit();
        break;
      }
      case 'move-selection': {
        const point = this.clampToDoc(doc);
        const dx = Math.round(point.x - mode.startDoc.x);
        const dy = Math.round(point.y - mode.startDoc.y);
        if (this.transform) {
          this.transform = { ...this.transform, cx: mode.startCenter.x + dx, cy: mode.startCenter.y + dy };
          if (dx !== 0 || dy !== 0) {
            mode.moved = true;
            this.transformDirty = true;
          }
        }
        this.requestRender();
        this.emit();
        break;
      }
    }
  };

  private onPointerUp = (event: PointerEvent) => {
    const mode = this.mode;
    if (mode.kind === 'idle' || mode.pointerId !== event.pointerId) return;
    const finishActive = () => {
      this.activeColor = this.color;
    };

    this.releasePointer(event.pointerId);
    const view = this.viewPos(event);
    const doc = this.toDoc(view);
    const inside = this.isInsideDoc(doc);
    this.pointerView = view;
    this.updateCursorFromDoc(doc, inside);

    switch (mode.kind) {
      case 'pan': {
        this.mode = { kind: 'idle' };
        this.updateCursorCss();
        this.requestRender();
        this.emit();
        break;
      }
      case 'freehand': {
        const point = this.clampToDoc(doc);
        this.finishStroke(point);
        this.baseCtx.restore();
        this.baseCtx.globalCompositeOperation = 'source-over';
        this.mode = { kind: 'idle' };
        this.pushHistory();
        this.updateCursorCss();
        this.requestRender();
        this.emit();
        break;
      }
      case 'shape': {
        const point = this.clampToDoc(doc);
        mode.end = constrainEnd(mode.tool, mode.start, point, event.shiftKey);
        const drew = this.commitShape(mode.tool, mode.start, mode.end);
        this.mode = { kind: 'idle' };
        this.updateCursorCss();
        if (drew) {
          this.pushHistory();
          this.emit();
        } else {
          this.emit();
        }
        this.requestRender();
        break;
      }
      case 'marquee': {
        const rect = normalizeRect(mode.start, mode.end);
        const rounded: Rect = {
          x: clamp(Math.round(rect.x), 0, this.width),
          y: clamp(Math.round(rect.y), 0, this.height),
          w: Math.max(0, Math.round(rect.w)),
          h: Math.max(0, Math.round(rect.h)),
        };
        rounded.w = Math.min(rounded.w, this.width - rounded.x);
        rounded.h = Math.min(rounded.h, this.height - rounded.y);
        this.mode = { kind: 'idle' };
        if (rounded.w >= 2 && rounded.h >= 2) {
          this.selRect = rounded;
          this.startAnts();
        } else {
          this.resetSelectionState();
        }
        this.updateCursorCss();
        this.requestRender();
        this.emit();
        break;
      }
      case 'move-selection': {
        this.mode = { kind: 'idle' };
        this.updateCursorCss();
        this.requestRender();
        this.emit();
        break;
      }
    }
    finishActive();
  };

  private onPointerCancel = (event: PointerEvent) => {
    const mode = this.mode;
    if (mode.kind === 'idle' || mode.pointerId !== event.pointerId) return;
    // pointercancel events can carry bogus coordinates, so abort from the stored mode state.
    this.abortMode();
  };

  private abortMode() {
    const mode = this.mode;
    if (mode.kind === 'idle') return;
    this.releasePointer(mode.pointerId);
    switch (mode.kind) {
      case 'pan':
        break;
      case 'freehand': {
        // Keep the stroke up to the last known pointer position, never the cancel coordinates.
        this.finishStroke(mode.lastPoint);
        this.baseCtx.restore();
        this.baseCtx.globalCompositeOperation = 'source-over';
        this.pushHistory();
        break;
      }
      case 'shape':
        // Discard the uncommitted preview.
        break;
      case 'marquee':
        this.resetSelectionState();
        break;
      case 'move-selection':
        if (this.captureBase) this.baseCtx.putImageData(this.captureBase, 0, 0);
        this.resetSelectionState();
        break;
    }
    this.mode = { kind: 'idle' };
    this.activeColor = this.color;
    this.updateCursorCss();
    this.requestRender();
    this.emit();
  }

  private onPointerLeave = () => {
    if (this.mode.kind !== 'idle') return;
    this.pointerView = null;
    this.pointerInsidePaper = false;
    this.pointerDoc = null;
    const changed = this.cursor !== null;
    this.cursor = null;
    this.updateCursorCss();
    this.requestRender();
    if (changed) this.emit();
  };

  private onWheel = (event: WheelEvent) => {
    event.preventDefault();
    let dx = event.deltaX;
    let dy = event.deltaY;
    if (event.deltaMode === 1) {
      dx *= 16;
      dy *= 16;
    } else if (event.deltaMode === 2) {
      dx *= this.vh;
      dy *= this.vh;
    }

    if (event.ctrlKey || event.metaKey) {
      const factor = Math.exp(-dy * (event.ctrlKey ? 0.0025 : 0.002));
      this.zoomAt(this.zoom * factor, event.clientX - this.canvas.getBoundingClientRect().left, event.clientY - this.canvas.getBoundingClientRect().top);
      return;
    }

    if (event.shiftKey && dx === 0) {
      dx = dy;
      dy = 0;
    }
    this.panX = Math.round(this.panX - dx);
    this.panY = Math.round(this.panY - dy);
    this.fitMode = false;
    this.requestRender();
    this.emit();
  };

  // ---------------------------------------------------------------------------
  // Painting
  // ---------------------------------------------------------------------------

  private prepareStroke(eraser: boolean) {
    const ctx = this.baseCtx;
    ctx.save();
    const eraseToTransparent =
      eraser && !(this.isPaperLayer(this.activeLayer) && this.background === 'white');
    ctx.globalCompositeOperation = eraseToTransparent ? 'destination-out' : 'source-over';
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, this.size);
    const paint = eraser
      ? this.background === 'white' && this.isPaperLayer(this.activeLayer)
        ? '#ffffff'
        : '#000000'
      : this.activeColor;
    ctx.strokeStyle = paint;
    ctx.fillStyle = paint;
  }

  private drawDot(point: Point) {
    const ctx = this.baseCtx;
    ctx.beginPath();
    ctx.arc(point.x, point.y, Math.max(0.5, Math.max(1, this.size) / 2), 0, TAU);
    ctx.fill();
  }

  private strokeSegment(point: Point) {
    const mode = this.mode;
    if (mode.kind !== 'freehand') return;
    const last = mode.lastPoint;
    const mid = { x: (last.x + point.x) / 2, y: (last.y + point.y) / 2 };
    const ctx = this.baseCtx;
    ctx.beginPath();
    ctx.moveTo(mode.lastMid.x, mode.lastMid.y);
    ctx.quadraticCurveTo(last.x, last.y, mid.x, mid.y);
    ctx.stroke();
    mode.lastPoint = point;
    mode.lastMid = mid;
  }

  private finishStroke(point: Point) {
    const mode = this.mode;
    if (mode.kind !== 'freehand') return;
    const ctx = this.baseCtx;
    ctx.beginPath();
    ctx.moveTo(mode.lastMid.x, mode.lastMid.y);
    ctx.quadraticCurveTo(mode.lastPoint.x, mode.lastPoint.y, point.x, point.y);
    ctx.stroke();
    mode.lastPoint = point;
    mode.lastMid = point;
  }

  private drawShape(
    ctx: CanvasRenderingContext2D,
    tool: 'line' | 'rect' | 'ellipse',
    start: Point,
    end: Point
  ) {
    const lineWidth = Math.max(1, this.size);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.strokeStyle = this.activeColor;
    ctx.fillStyle = this.activeColor;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();

    if (tool === 'line') {
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    } else if (tool === 'rect') {
      const rect = normalizeRect(start, end);
      if (this.shapeStyle === 'filled') {
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      } else {
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      }
    } else {
      const rect = normalizeRect(start, end);
      ctx.ellipse(
        rect.x + rect.w / 2,
        rect.y + rect.h / 2,
        Math.max(0.01, rect.w / 2),
        Math.max(0.01, rect.h / 2),
        0,
        0,
        TAU
      );
      if (this.shapeStyle === 'filled') ctx.fill();
      else ctx.stroke();
    }
    ctx.restore();
  }

  private commitShape(tool: 'line' | 'rect' | 'ellipse', start: Point, end: Point): boolean {
    const rect = normalizeRect(start, end);
    if (tool === 'line') {
      if (Math.hypot(end.x - start.x, end.y - start.y) < 0.75) return false;
    } else if (rect.w < 0.75 || rect.h < 0.75) {
      return false;
    }
    this.drawShape(this.baseCtx, tool, start, end);
    return true;
  }

  private applyFillAt(doc: Point, color = this.color) {
    const x = clamp(Math.floor(doc.x), 0, this.width - 1);
    const y = clamp(Math.floor(doc.y), 0, this.height - 1);
    const image = this.baseCtx.getImageData(0, 0, this.width, this.height);
    const changed = floodFill(
      image.data,
      this.width,
      this.height,
      x,
      y,
      hexToRgba(color),
      this.fillTolerance
    );
    if (!changed) {
      this.opts.onToast('That area is already filled with this color.', 'info');
      return;
    }
    this.baseCtx.putImageData(image, 0, 0);
    this.pushHistory();
    this.requestRender();
    this.emit();
  }

  private pickColorAt(doc: Point, secondary = false) {
    const x = clamp(Math.floor(doc.x), 0, this.width - 1);
    const y = clamp(Math.floor(doc.y), 0, this.height - 1);
    const flat = this.flattenToCanvas();
    const flatCtx = flat.getContext('2d');
    if (!flatCtx) return;
    const pixel = flatCtx.getImageData(x, y, 1, 1).data;
    if (pixel[3] < 8) {
      this.opts.onToast('That spot is transparent — try a painted pixel.', 'info');
      return;
    }
    const alpha = pixel[3] / 255;
    const hex = rgbToHex(
      pixel[0] * alpha + 255 * (1 - alpha),
      pixel[1] * alpha + 255 * (1 - alpha),
      pixel[2] * alpha + 255 * (1 - alpha)
    );
    if (secondary) this.opts.onSecondaryColorPick?.(hex);
    else this.opts.onColorPick(hex);
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  private requestRender() {
    if (this.renderRaf !== null || this.destroyed) return;
    this.renderRaf = requestAnimationFrame(() => {
      this.renderRaf = null;
      this.render();
    });
  }

  private getChecker(): CanvasPattern | null {
    if (this.checker) return this.checker;
    const tile = document.createElement('canvas');
    tile.width = 16;
    tile.height = 16;
    const ctx = tile.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#f5f5f5';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(0, 0, 8, 8);
    ctx.fillRect(8, 8, 8, 8);
    this.checker = this.ctx.createPattern(tile, 'repeat');
    return this.checker;
  }

  private render() {
    if (this.destroyed || !this.hasLayout) return;
    const ctx = this.ctx;
    const dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.vw, this.vh);

    const x = this.panX;
    const y = this.panY;
    const w = this.width * this.zoom;
    const h = this.height * this.zoom;

    // Paper with a soft Windows 11-style drop shadow.
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    if (this.background === 'transparent') {
      const pattern = this.getChecker();
      if (pattern) {
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    }

    ctx.imageSmoothingEnabled = this.zoom < 1;
    ctx.imageSmoothingQuality = this.zoom < 1 ? 'high' : 'low';
    this.drawLayers(ctx, x, y, w, h);

    if (this.floating && this.transform) {
      const t = this.transform;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(x + t.cx * this.zoom, y + t.cy * this.zoom);
      if (t.angle !== 0) ctx.rotate(t.angle);
      ctx.drawImage(this.floating, (-t.width * this.zoom) / 2, (-t.height * this.zoom) / 2, t.width * this.zoom, t.height * this.zoom);
      ctx.restore();
    }

    // Live shape preview.
    if (this.mode.kind === 'shape') {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(this.zoom, this.zoom);
      this.drawShape(ctx, this.mode.tool, this.mode.start, this.mode.end);
      ctx.restore();
    }

    // Live text preview.
    if (this.textDraft) {
      this.renderTextPreview(ctx, x, y);
    }

    ctx.restore();

    // Crisp hairline border around the paper.
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1));
    ctx.restore();

    // Circular brush cursor.
    const paintTool = this.tool === 'pencil' || this.tool === 'brush' || this.tool === 'eraser';
    if (
      paintTool &&
      this.mode.kind === 'idle' &&
      !this.spaceHeld &&
      this.pointerInsidePaper &&
      this.pointerView &&
      this.pointerDoc
    ) {
      const radius = Math.max(2.5, (Math.max(1, this.size) * this.zoom) / 2);
      const cx = x + this.pointerDoc.x * this.zoom;
      const cy = y + this.pointerDoc.y * this.zoom;
      const isEraser = this.tool === 'eraser';
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      const rgba = hexToRgba(this.color);
      ctx.fillStyle = isEraser
        ? 'rgba(255, 255, 255, 0.55)'
        : `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, 0.22)`;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(29, 27, 24, 0.82)';
      if (isEraser) ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // Marching ants + PNG size + state emission
  // ---------------------------------------------------------------------------

  private startAnts() {
    if (this.antsRaf !== null || this.reducedMotion || this.destroyed) return;
    const tick = () => {
      if (this.destroyed || !this.visualSelection()) {
        this.antsRaf = null;
        return;
      }
      this.antsPhase = (this.antsPhase + 0.3) % 10;
      this.requestRender();
      this.antsRaf = requestAnimationFrame(tick);
    };
    this.antsRaf = requestAnimationFrame(tick);
  }

  private stopAnts() {
    if (this.antsRaf !== null) {
      cancelAnimationFrame(this.antsRaf);
      this.antsRaf = null;
    }
  }

  private schedulePngSize() {
    if (this.pngTimer) clearTimeout(this.pngTimer);
    const token = ++this.pngToken;
    this.pngTimer = setTimeout(() => {
      this.pngTimer = null;
      if (this.destroyed) return;
      this.flattenToCanvas().toBlob((blob) => {
        if (this.destroyed || token !== this.pngToken) return;
        this.pngBytes = blob ? blob.size : null;
        this.emit();
      }, 'image/png');
    }, 70);
  }

  private emit() {
    if (this.destroyed) return;
    this.opts.onChange({
      width: this.width,
      height: this.height,
      background: this.background,
      docName: this.docName,
      dirty: this.currentSnapshotId !== this.cleanSnapshotId,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      zoom: this.zoom,
      panX: this.panX,
      panY: this.panY,
      cursor: this.cursor,
      hasSelection: this.hasSelection(),
      pngBytes: this.pngBytes,
      layers: this.layerInfos(),
      activeLayerId: this.activeLayerId,
      selection: this.selectionInfo(),
    });
  }
}
