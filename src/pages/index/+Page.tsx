import { CanvasDialog } from '@/components/canvas-dialog';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Icon } from '@/components/icon';
import { ShortcutsDialog } from '@/components/shortcuts-dialog';
import { ToolPanel } from '@/components/tool-panel';
import { PaintRibbon } from '@/components/paint-ribbon';
import { LayersPanel } from '@/components/layers-panel';
import { TransformOverlay } from '@/components/transform-overlay';
import { PaintEngine, type EngineState, type ToastTone } from '@/lib/engine';
import {
  copyPngToClipboard,
  documentTitleFor,
  fileNameFromPath,
  imageFileFromClipboard,
  isImageFile,
  isMacPlatform,
  isTauriRuntime,
  pickImageWithTauri,
  readImageFromClipboard,
  savePngBlob,
  setNativeWindowTitle,
} from '@/lib/io';
import {
  DEFAULT_TEXT_OPTIONS,
  formatBytes,
  normalizeHex,
  normalizeTextOptions,
  safeFileName,
  textFontStack,
  textOverlayPlacement,
  type Anchor,
  type Background,
  type ShapeStyle,
  type TextOptions,
  type ToolId,
} from '@/lib/paint';
import { loadPrefs, savePrefs } from '@/lib/prefs';
import { DEFAULT_COLOR, DEFAULT_FILL_TOLERANCE, DEFAULT_SIZES, TOOL_BY_ID, toolSupportsSize } from '@/lib/tools';
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from 'solid-js';

type DialogKind = 'new' | 'resize' | 'shortcuts' | null;
type Theme = 'light' | 'dark';
type MenuItem = { label?: string; acc?: string; run?: () => void; disabled?: () => boolean; sep?: boolean };
type MenuDef = { id: string; label: string; items: MenuItem[] };
const DEFAULT_SECONDARY_COLOR = '#ffffff';

type ToastState = { id: number; message: string; tone: ToastTone };

type ConfirmRequest = {
  title: string;
  message: string;
  confirmLabel: string;
  action: () => void;
};

type ReplaceCopy = { title: string; message: string; confirmLabel: string };

type TextSession = { id: number; x: number; y: number };

const INITIAL_STATE: EngineState = {
  width: 800,
  height: 600,
  background: 'white',
  docName: 'Untitled',
  dirty: false,
  canUndo: false,
  canRedo: false,
  zoom: 1,
  panX: 0,
  panY: 0,
  cursor: null,
  hasSelection: false,
  pngBytes: null,
  layers: [],
  activeLayerId: '',
  selection: null,
};

const TOOL_KEYS: Record<string, ToolId> = {
  v: 'select',
  h: 'hand',
  p: 'pencil',
  b: 'brush',
  e: 'eraser',
  l: 'line',
  r: 'rect',
  o: 'ellipse',
  g: 'fill',
  i: 'eyedropper',
  t: 'text',
};

const REPLACE_COPY: Record<'open' | 'paste' | 'drop', ReplaceCopy> = {
  open: {
    title: 'Replace this canvas?',
    message:
      'Opening an image starts a fresh canvas and replaces your current artwork. Export it first if you want to keep it.',
    confirmLabel: 'Choose image',
  },
  paste: {
    title: 'Paste as a new canvas?',
    message:
      'Pasting an image starts a fresh canvas and replaces your current artwork. Export it first if you want to keep it.',
    confirmLabel: 'Paste image',
  },
  drop: {
    title: 'Open this image as a new canvas?',
    message:
      'Dropping an image starts a fresh canvas and replaces your current artwork. Export it first if you want to keep it.',
    confirmLabel: 'Open image',
  },
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('[data-text-editor]')) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Controls that handle Space/Enter themselves. The global canvas shortcuts must not
 * swallow their native activation (buttons, links, form fields, ARIA widgets).
 */
function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'button, a[href], input, select, textarea, summary, [contenteditable=""], [contenteditable="true"], [role="button"], [role="radio"], [role="tab"], [role="slider"], [role="switch"], [role="checkbox"], [role="link"], [role="menuitem"]'
    )
  );
}

function runEditableMenuAction(action: string, target: Element | null) {
  if (action === 'select-all') {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      target.select();
      return;
    }
  }
  // Native menu items are custom, so route text-field editing shortcuts explicitly.
  const command = action === 'select-all' ? 'selectAll' : action;
  try {
    document.execCommand(command);
  } catch {
    // Editing commands are best-effort when the webview disallows them.
  }
}

function hasDraggedFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  return types ? Array.from(types).includes('Files') : false;
}

export default function Page() {
  let canvasRef!: HTMLCanvasElement;
  let fileInputRef!: HTMLInputElement;
  let textAreaRef: HTMLTextAreaElement | undefined;
  let textMirrorRef: HTMLSpanElement | undefined;
  let menubarRef: HTMLDivElement | undefined;
  let textSessionId = 0;
  let finishingText = false;
  let engine: PaintEngine | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let dragDepth = 0;
  let toastId = 0;
  let disposed = false;
  let unlistenMenu: (() => void) | undefined;

  const [state, setState] = createSignal<EngineState>(INITIAL_STATE);
  const [tool, setTool] = createSignal<ToolId>('brush');
  const [sizes, setSizes] = createSignal<Record<ToolId, number>>({ ...DEFAULT_SIZES });
  const [color, setColor] = createSignal(DEFAULT_COLOR);
  const [secondaryColor, setSecondaryColor] = createSignal(DEFAULT_SECONDARY_COLOR);
  const [recent, setRecent] = createSignal<string[]>([]);
  const [theme, setTheme] = createSignal<Theme>('light');
  const [shapeStyle, setShapeStyle] = createSignal<ShapeStyle>('outline');
  const [fillTolerance, setFillTolerance] = createSignal(DEFAULT_FILL_TOLERANCE);
  const [textStyle, setTextStyle] = createSignal<TextOptions>({ ...DEFAULT_TEXT_OPTIONS });
  // The Text tool's size lives in the shared per-tool sizes map, alongside font weight and slant.
  const textOptions = createMemo<TextOptions>(() => {
    const base = textStyle();
    const size = sizes().text;
    return base.size === size ? base : { ...base, size };
  });
  const [textSession, setTextSession] = createSignal<TextSession | null>(null);
  const [textValue, setTextValue] = createSignal('');
  const [isMac, setIsMac] = createSignal(false);

  const [dialog, setDialog] = createSignal<DialogKind>(null);
  const [menuOpen, setMenuOpen] = createSignal<string | null>(null);
  const [layersOpen, setLayersOpen] = createSignal(true);
  const [confirmRequest, setConfirmRequest] = createSignal<ConfirmRequest | null>(null);
  const [toast, setToast] = createSignal<ToastState | null>(null);
  const [dropping, setDropping] = createSignal(false);

  const modKey = () => (isMac() ? '⌘' : 'Ctrl');
  const combo = (key: string) => (isMac() ? `⌘${key}` : `Ctrl+${key}`);
  const currentSize = () => sizes()[tool()];
  const dialogMode = () =>
    dialog() === 'new' || dialog() === 'resize' ? (dialog() as 'new' | 'resize') : null;

  function showToast(message: string, tone: ToastTone = 'info') {
    if (toastTimer) clearTimeout(toastTimer);
    toastId += 1;
    setToast({ id: toastId, message, tone });
    toastTimer = setTimeout(() => setToast(null), 3000);
  }

  function persistPrefs(next: {
    color?: string;
    secondary?: string;
    recent?: string[];
    theme?: Theme;
    layersOpen?: boolean;
  }) {
    savePrefs({
      color: next.color ?? color(),
      secondary: next.secondary ?? secondaryColor(),
      recent: next.recent ?? recent(),
      theme: next.theme ?? theme(),
      layersOpen: next.layersOpen ?? layersOpen(),
    });
  }

  function rememberColor(hex: string): string[] {
    const nextRecent = [hex, ...recent().filter((entry) => entry !== hex)].slice(0, 6);
    setRecent(nextRecent);
    return nextRecent;
  }

  function applyColor(hex: string, options: { recent?: boolean } = {}) {
    const normalized = normalizeHex(hex);
    if (!normalized) return false;
    setColor(normalized);
    const addRecent = options.recent !== false;
    const nextRecent = addRecent ? rememberColor(normalized) : recent();
    persistPrefs({ color: normalized, recent: nextRecent });
    return true;
  }

  function applySecondaryColor(hex: string, options: { recent?: boolean } = {}) {
    const normalized = normalizeHex(hex);
    if (!normalized) return false;
    setSecondaryColor(normalized);
    const addRecent = options.recent !== false;
    const nextRecent = addRecent ? rememberColor(normalized) : recent();
    persistPrefs({ secondary: normalized, recent: nextRecent });
    return true;
  }

  function swapColors() {
    const nextPrimary = secondaryColor();
    const nextSecondary = color();
    setColor(nextPrimary);
    setSecondaryColor(nextSecondary);
    persistPrefs({ color: nextPrimary, secondary: nextSecondary });
  }

  function toggleTheme() {
    const next: Theme = theme() === 'dark' ? 'light' : 'dark';
    setTheme(next);
    persistPrefs({ theme: next });
    showToast(`${next === 'dark' ? 'Dark' : 'Light'} mode.`, 'info');
  }

  function toggleLayers() {
    const next = !layersOpen();
    setLayersOpen(next);
    persistPrefs({ layersOpen: next });
  }

  function adjustSizeBy(direction: 1 | -1) {
    if (!toolSupportsSize(tool())) return;
    const meta = TOOL_BY_ID[tool()];
    const step = Math.max(1, Math.round((meta.maxSize ?? 24) / 32));
    updateToolSize(currentSize() + direction * step);
  }

  function selectTool(next: ToolId) {
    if (next === tool()) return;
    engine?.setOptions({
      tool: next,
      color: color(),
      size: sizes()[next] || 1,
      shapeStyle: shapeStyle(),
      fillTolerance: fillTolerance(),
    });
    setTool(next);
  }

  function updateToolSize(value: number) {
    const meta = TOOL_BY_ID[tool()];
    const min = meta.minSize ?? 1;
    const max = meta.maxSize ?? 96;
    const clamped = Math.min(max, Math.max(min, Math.round(value)));
    setSizes((previous) => ({ ...previous, [tool()]: clamped }));
  }

  function updateTextOptions(patch: Partial<TextOptions>) {
    setTextStyle((previous) =>
      normalizeTextOptions({ ...previous, ...patch, size: sizes().text })
    );
  }

  function fitTextEditor() {
    const editor = textAreaRef;
    const mirror = textMirrorRef;
    if (!editor || !mirror) return;
    const rect = mirror.getBoundingClientRect();
    const computed = getComputedStyle(editor);
    const fontSize = parseFloat(computed.fontSize) || 16;
    const lineHeight = parseFloat(computed.lineHeight) || fontSize * 1.25;
    const width = Math.max(rect.width, fontSize * 0.5 + 2) + 1;
    const height = Math.max(rect.height, lineHeight);
    editor.style.width = `${Math.ceil(width)}px`;
    editor.style.height = `${Math.ceil(height)}px`;
  }

  function focusTextEditor(id: number) {
    queueMicrotask(() => {
      if (disposed || textSession()?.id !== id) return;
      const editor = textAreaRef;
      if (!editor) return;
      editor.focus({ preventScroll: true });
      fitTextEditor();
    });
  }

  function beginText(point: { x: number; y: number }) {
    const id = ++textSessionId;
    setTextValue('');
    setTextSession({ id, x: point.x, y: point.y });
    focusTextEditor(id);
  }

  function clearTextSession() {
    if (!textSession()) return;
    setTextSession(null);
    setTextValue('');
  }

  function finishText(mode: 'commit' | 'cancel', restoreFocus = false) {
    if (!textSession() || finishingText) return;
    finishingText = true;
    const value = textAreaRef?.value ?? textValue();
    clearTextSession();
    if (mode === 'commit' && value.trim().length > 0) {
      engine?.commitText(value);
    } else {
      engine?.cancelText();
    }
    if (restoreFocus) canvasRef?.focus({ preventScroll: true });
    finishingText = false;
  }

  function handleTextInput(event: InputEvent & { currentTarget: HTMLTextAreaElement }) {
    const value = event.currentTarget.value;
    setTextValue(value);
    engine?.previewText(value);
  }

  function handleTextKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finishText('cancel', true);
      return;
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.stopPropagation();
      finishText('commit', true);
      return;
    }
    // Typing belongs to the field: never let Space/Enter reach canvas shortcuts.
    if (event.key === 'Enter' || event.key === ' ' || event.code === 'Space') {
      event.stopPropagation();
    }
  }

  function undo() {
    engine?.undo();
  }

  function redo() {
    engine?.redo();
  }

  function zoomIn() {
    engine?.zoomStep(1);
  }

  function zoomOut() {
    engine?.zoomStep(-1);
  }

  function fitCanvas() {
    engine?.fit();
  }

  function actualSize() {
    engine?.actualSize();
  }

  function clearCanvas() {
    if (!engine) return;
    const cleared = engine.clearCanvas();
    if (cleared) showToast(`Canvas cleared — ${combo('Z')} to undo.`, 'success');
    else showToast('The canvas is already blank.', 'info');
  }

  function selectAll() {
    if (!engine) return;
    if (tool() !== 'select') selectTool('select');
    engine.selectAll();
  }

  function applySelection() {
    engine?.applySelection();
  }

  function cancelSelection() {
    engine?.cancelSelection();
  }

  function clearSelectedPixels(announceWhenEmpty = true) {
    if (!engine) return;
    if (engine.deleteSelection()) {
      showToast(`Selection cleared — ${combo('Z')} to undo.`, 'success');
    } else if (announceWhenEmpty) {
      showToast('Select an area first with the Select tool (V).', 'info');
    }
  }

  function rotateImage(direction: 'cw' | 'ccw') {
    if (!engine) return;
    engine.rotate90(direction);
  }

  function flipImage(axis: 'horizontal' | 'vertical') {
    if (!engine) return;
    engine.flip(axis);
  }

  function cropToSelection() {
    if (!engine) return;
    if (!engine.cropToSelection()) {
      showToast('Select an area first with the Select tool (V), then crop.', 'info');
    }
  }

  function freeTransform() {
    if (!engine) return;
    if (tool() !== 'select') selectTool('select');
    if (!engine.startFreeTransform()) {
      showToast('Nothing to transform on this layer.', 'info');
    }
  }

  function requestReplace(copy: ReplaceCopy, action: () => void) {
    if (!state().dirty) {
      action();
      return;
    }
    setConfirmRequest({ ...copy, action });
  }

  async function importImage(blob: Blob, name: string) {
    if (!engine) return;
    try {
      const result = await engine.loadImage(blob, name);
      const scaled = result.scaled ? ' (scaled down to fit the canvas limits)' : '';
      showToast(`Opened ${result.width} × ${result.height} px${scaled}.`, 'success');
    } catch {
      showToast("Couldn't open that image. Try PNG, JPG, WebP, GIF, or SVG.", 'error');
    }
  }

  async function openNativeImagePicker() {
    try {
      const picked = await pickImageWithTauri();
      if (!picked) return;
      await importImage(picked.blob, picked.name);
    } catch {
      showToast("Couldn't open that image. Try dragging it in instead.", 'error');
    }
  }

  function openFilePicker() {
    if (isTauriRuntime()) {
      requestReplace(REPLACE_COPY.open, () => void openNativeImagePicker());
      return;
    }
    requestReplace(REPLACE_COPY.open, () => fileInputRef?.click());
  }

  function handleFileInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void importImage(file, file.name);
  }

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    dragDepth = 0;
    setDropping(false);
    if (dialog() || confirmRequest()) return;
    const files = Array.from(event.dataTransfer?.files ?? []);
    const file = files.find((candidate) => isImageFile(candidate));
    if (!file) {
      if (files.length > 0) {
        showToast("That file isn't an image. Try PNG, JPG, WebP, GIF, or SVG.", 'error');
      }
      return;
    }
    requestReplace(REPLACE_COPY.drop, () => void importImage(file, file.name));
  }

  function handleDragEnter(event: DragEvent) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    setDropping(true);
  }

  function handleDragOver(event: DragEvent) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  }

  function handleDragLeave(event: DragEvent) {
    if (!hasDraggedFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) setDropping(false);
  }

  async function pasteFromClipboard() {
    if (!engine) return;
    try {
      const blob = await readImageFromClipboard();
      if (!blob) {
        showToast('No image found on the clipboard.', 'info');
        return;
      }
      requestReplace(REPLACE_COPY.paste, () => void importImage(blob, 'Pasted image'));
    } catch {
      showToast(`Clipboard access is blocked here. Press ${combo('V')} to paste an image.`, 'error');
    }
  }

  function handlePasteEvent(event: ClipboardEvent) {
    if (dialog() || confirmRequest() || isEditableTarget(event.target)) return;
    const file = imageFileFromClipboard(event.clipboardData);
    if (!file) return;
    event.preventDefault();
    requestReplace(REPLACE_COPY.paste, () => void importImage(file, 'Pasted image'));
  }

  async function copyImage() {
    if (!engine) return;
    try {
      const result = await engine.copyBlob(true);
      if (!result) {
        showToast('Nothing to copy.', 'info');
        return;
      }
      await copyPngToClipboard(result.blob);
      showToast(
        result.scope === 'selection'
          ? `Copied selection (${result.width} × ${result.height} px) as PNG.`
          : `Copied ${result.width} × ${result.height} px canvas as PNG.`,
        'success'
      );
    } catch {
      showToast('Clipboard is unavailable here. Use Export PNG to save the image instead.', 'error');
    }
  }

  async function cutSelection() {
    if (!engine) return;
    if (!engine.hasSelection()) {
      showToast('Select an area first with the Select tool (V).', 'info');
      return;
    }
    try {
      const result = await engine.copyBlob(true);
      if (!result) return;
      await copyPngToClipboard(result.blob);
      engine.deleteSelection();
      showToast(`Cut ${result.width} × ${result.height} px to the clipboard.`, 'success');
    } catch {
      showToast('Clipboard is unavailable here, so nothing was cut.', 'error');
    }
  }

  async function exportPng() {
    if (!engine) return;
    try {
      const blob = await engine.exportBlob();
      const filename = `${safeFileName(state().docName)}.png`;
      const result = await savePngBlob(blob, filename);
      if (!result.saved) {
        showToast('Export cancelled — nothing was saved.', 'info');
        return;
      }
      const savedName = result.path ? fileNameFromPath(result.path) : filename;
      if (result.method === 'tauri') {
        showToast(`Saved ${savedName} to disk.`, 'success');
      } else if (result.fallbackReason) {
        showToast(`Native save unavailable — downloaded ${savedName} instead.`, 'info');
      } else {
        showToast(`Downloaded ${savedName}.`, 'success');
      }
    } catch {
      showToast('Export failed. Please try again.', 'error');
    }
  }

  function applyNewCanvas(width: number, height: number, background: Background) {
    try {
      engine?.newDocument(width, height, background, 'Untitled');
      setDialog(null);
      showToast(`New ${width} × ${height} px canvas ready.`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not create that canvas.', 'error');
    }
  }

  function applyResize(width: number, height: number, anchor: Anchor) {
    try {
      engine?.resizeCanvas(width, height, anchor);
      setDialog(null);
      showToast(`Canvas resized to ${width} × ${height} px — ${combo('Z')} to undo.`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not resize the canvas.', 'error');
    }
  }

  function handleMenuPointerDown(event: PointerEvent) {
    if (!menuOpen()) return;
    const target = event.target as Node | null;
    if (menubarRef && target && !menubarRef.contains(target)) setMenuOpen(null);
  }

  function handleMenuKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !menuOpen()) return;
    event.preventDefault();
    event.stopPropagation();
    setMenuOpen(null);
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (dialog() || confirmRequest() || menuOpen()) return;
    if (isEditableTarget(event.target)) return;

    const mod = isMac() ? event.metaKey : event.ctrlKey;
    const key = event.key.toLowerCase();

    if (mod) {
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (key === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if (key === 'c' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        void copyImage();
        return;
      }
      if (key === 'x' && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        void cutSelection();
        return;
      }
      if (key === 'x' && event.shiftKey && !event.altKey) {
        event.preventDefault();
        cropToSelection();
        return;
      }
      if (key === 'v') {
        // Let the browser's native paste event deliver the image.
        return;
      }
      if (key === 'a') {
        event.preventDefault();
        selectAll();
        return;
      }
      if (key === 'd') {
        event.preventDefault();
        applySelection();
        return;
      }
      if (key === 's') {
        event.preventDefault();
        void exportPng();
        return;
      }
      if (key === 'o') {
        event.preventDefault();
        openFilePicker();
        return;
      }
      if (key === 'n') {
        event.preventDefault();
        setDialog('new');
        return;
      }
      if (key === '=' || key === '+') {
        event.preventDefault();
        zoomIn();
        return;
      }
      if (key === '-') {
        event.preventDefault();
        zoomOut();
        return;
      }
      if (key === '0') {
        event.preventDefault();
        fitCanvas();
        return;
      }
      if (key === '1') {
        event.preventDefault();
        actualSize();
        return;
      }
      return;
    }

    if (event.altKey) return;

    const interactive = isInteractiveTarget(event.target);

    if (
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) &&
      state().hasSelection &&
      !(event.target instanceof Element &&
        event.target.closest('.layers-panel, .menu-drop, .rotate-handle, input, textarea, select, [contenteditable="true"]'))
    ) {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
      engine?.nudgeSelection(dx, dy);
      return;
    }

    if (event.code === 'Space') {
      if (interactive) return;
      event.preventDefault();
      if (!event.repeat) engine?.setSpaceHeld(true);
      return;
    }

    if (key === 'enter') {
      if (interactive) return;
      if (engine?.hasSelection()) {
        event.preventDefault();
        applySelection();
      }
      return;
    }

    if (key === 'escape') {
      event.preventDefault();
      cancelSelection();
      return;
    }

    if (key === 'delete' || key === 'backspace') {
      event.preventDefault();
      clearSelectedPixels(true);
      return;
    }

    if (key === '?' || (event.shiftKey && event.code === 'Slash')) {
      event.preventDefault();
      setDialog('shortcuts');
      return;
    }

    if (!interactive && event.shiftKey && key === 'd') {
      event.preventDefault();
      toggleTheme();
      return;
    }

    if (event.shiftKey && key === 't') {
      event.preventDefault();
      freeTransform();
      return;
    }

    if (!event.shiftKey) {
      const nextTool = TOOL_KEYS[key];
      if (nextTool) {
        event.preventDefault();
        selectTool(nextTool);
        return;
      }
    }

    if (key === 'x') {
      event.preventDefault();
      swapColors();
      return;
    }
    if (event.key === '[' || event.key === ']') {
      event.preventDefault();
      adjustSizeBy(event.key === '[' ? -1 : 1);
      return;
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomIn();
      return;
    }
    if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomOut();
      return;
    }
  }

  function handleKeyUp(event: KeyboardEvent) {
    if (event.code === 'Space') {
      engine?.setSpaceHeld(false);
      if (
        !dialog() &&
        !confirmRequest() &&
        !isEditableTarget(event.target) &&
        !isInteractiveTarget(event.target)
      ) {
        event.preventDefault();
      }
    }
  }

  function handleWindowBlur() {
    engine?.setSpaceHeld(false);
  }

  function runMenuAction(id: string) {
    if (document.activeElement && isEditableTarget(document.activeElement)) {
      if (['undo', 'redo', 'cut', 'copy', 'select-all'].includes(id)) {
        runEditableMenuAction(id, document.activeElement);
        return;
      }
    }
    if (dialog() || confirmRequest()) return;
    switch (id) {
      case 'new':
        setDialog('new');
        break;
      case 'open':
        openFilePicker();
        break;
      case 'export':
        void exportPng();
        break;
      case 'undo':
        undo();
        break;
      case 'redo':
        redo();
        break;
      case 'cut':
        void cutSelection();
        break;
      case 'copy':
        void copyImage();
        break;
      case 'select-all':
        selectAll();
        break;
      case 'clear':
        clearCanvas();
        break;
      case 'zoom-in':
        zoomIn();
        break;
      case 'zoom-out':
        zoomOut();
        break;
      case 'actual-size':
        actualSize();
        break;
      case 'fit':
        fitCanvas();
        break;
    }
  }

  createEffect(() => {
    const options = {
      tool: tool(),
      color: color(),
      secondaryColor: secondaryColor(),
      size: currentSize(),
      shapeStyle: shapeStyle(),
      fillTolerance: fillTolerance(),
      text: textOptions(),
    };
    if (engine) engine.setOptions(options);
  });

  createEffect(() => {
    // Keep the inline editor box fitted as text, style, zoom, or pan changes.
    textValue();
    textOptions();
    const session = textSession();
    if (!session) return;
    state().zoom;
    state().panX;
    state().panY;
    fitTextEditor();
    queueMicrotask(fitTextEditor);
  });

  createEffect(() => {
    if (typeof document === 'undefined') return;
    const next = theme();
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
  });

  createEffect(() => {
    if (typeof document === 'undefined') return;
    const snapshot = state();
    const title = documentTitleFor(snapshot.docName, snapshot.dirty);
    document.title = title;
    void setNativeWindowTitle(title);
  });

  onMount(() => {
    // Vike's prerenderer may flush mount hooks without a DOM; only run setup in the browser.
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    setIsMac(isMacPlatform());
    const prefs = loadPrefs();
    if (prefs.color) setColor(prefs.color);
    if (prefs.secondary) setSecondaryColor(prefs.secondary);
    if (prefs.recent) setRecent(prefs.recent);
    if (typeof prefs.layersOpen === 'boolean') setLayersOpen(prefs.layersOpen);
    const prefersDark =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    setTheme(prefs.theme ?? (prefersDark ? 'dark' : 'light'));

    engine = new PaintEngine(canvasRef, {
      tool: tool(),
      color: color(),
      secondaryColor: secondaryColor(),
      size: currentSize() || 1,
      shapeStyle: shapeStyle(),
      fillTolerance: fillTolerance(),
      text: textOptions(),
      initial: { width: 800, height: 600, background: 'white', name: 'Untitled' },
      onChange: (next) => setState(next),
      onToast: (message, tone) => showToast(message, tone),
      onColorPick: (hex) => applyColor(hex),
      onSecondaryColorPick: (hex) => applySecondaryColor(hex),
      onTextStart: (point) => beginText(point),
      onTextEnd: () => clearTextSession(),
    });

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('paste', handlePasteEvent);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('pointerdown', handleMenuPointerDown, true);
    document.addEventListener('keydown', handleMenuKeyDown, true);

    if (isTauriRuntime()) {
      void import('@tauri-apps/api/event')
        .then(({ listen }) => listen<string>('paint://menu', (event) => runMenuAction(event.payload)))
        .then((unlisten) => {
          if (disposed) unlisten();
          else unlistenMenu = unlisten;
        })
        .catch(() => {
          // The native menu is optional; the in-page toolbar and shortcuts still work.
        });
    }
  });

  onCleanup(() => {
    disposed = true;
    unlistenMenu?.();
    unlistenMenu = undefined;
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('keyup', handleKeyUp);
    window.removeEventListener('paste', handlePasteEvent);
    window.removeEventListener('blur', handleWindowBlur);
    document.removeEventListener('pointerdown', handleMenuPointerDown, true);
    document.removeEventListener('keydown', handleMenuKeyDown, true);
    if (toastTimer) clearTimeout(toastTimer);
    engine?.destroy();
    engine = undefined;
  });

  const menus = (): MenuDef[] => [
    {
      id: 'file',
      label: 'File',
      items: [
        { label: 'New', acc: combo('N'), run: () => setDialog('new') },
        { label: 'Open…', acc: combo('O'), run: openFilePicker },
        { sep: true },
        { label: 'Export PNG…', acc: combo('S'), run: () => void exportPng() },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        { label: 'Undo', acc: combo('Z'), run: undo, disabled: () => !state().canUndo },
        { label: 'Redo', acc: `${modKey()}⇧Z`, run: redo, disabled: () => !state().canRedo },
        { sep: true },
        { label: 'Cut', acc: combo('X'), run: () => void cutSelection() },
        { label: 'Copy', acc: combo('C'), run: () => void copyImage() },
        { label: 'Paste', acc: combo('V'), run: () => void pasteFromClipboard() },
        { sep: true },
        { label: 'Select All', acc: combo('A'), run: selectAll },
        {
          label: 'Clear Selection',
          acc: 'Delete',
          run: () => clearSelectedPixels(false),
          disabled: () => !state().hasSelection,
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        { label: 'Zoom In', acc: combo('+'), run: zoomIn },
        { label: 'Zoom Out', acc: combo('−'), run: zoomOut },
        { label: 'Actual Size', acc: combo('1'), run: actualSize },
        { label: 'Fit to Window', acc: combo('0'), run: fitCanvas },
        { sep: true },
        { label: theme() === 'dark' ? 'Light Mode' : 'Dark Mode', acc: 'Shift+D', run: toggleTheme },
      ],
    },
    {
      id: 'image',
      label: 'Image',
      items: [
        { label: 'Resize Canvas…', run: () => setDialog('resize') },
        { label: 'Clear Active Layer', run: clearCanvas },
      ],
    },
    {
      id: 'colors',
      label: 'Colors',
      items: [
        { label: 'Swap Colors', acc: 'X', run: swapColors },
        {
          label: 'Reset to Black & White',
          run: () => {
            applyColor('#000000', { recent: false });
            applySecondaryColor('#ffffff', { recent: false });
          },
        },
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [{ label: 'Keyboard Shortcuts', acc: '?', run: () => setDialog('shortcuts') }],
    },
  ];

  return (
    <div
      class="app"
      classList={{ 'is-dropping': dropping() }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <header class="win-top">
        <div class="win-titlebar">
          <div class="brand">
            <span class="brand-mark" aria-hidden="true">
              <Icon name="brush" size={15} />
            </span>
            <h1 class="brand-text">
              <span class="brand-name">{state().docName}</span>
              <span class="brand-sub">- Paint for Mac</span>
            </h1>
            <span class="dirty-dot" classList={{ on: state().dirty }} aria-hidden="true" />
            <span class="sr-only">{state().dirty ? 'Unsaved changes' : 'No unsaved changes'}</span>
          </div>
          <span class="topbar-spacer" />
          <button
            type="button"
            class="win-icon-btn theme-toggle"
            aria-label={theme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={`Switch to ${theme() === 'dark' ? 'light' : 'dark'} mode (Shift+D)`}
            onClick={toggleTheme}
          >
            <Icon name={theme() === 'dark' ? 'sun' : 'moon'} size={17} />
          </button>
        </div>

        <div class="win-commandbar">
          <nav class="classic-menus" aria-label="Application menu">
            <For each={menus().filter((menu) => menu.id === 'file' || menu.id === 'edit' || menu.id === 'view')}>
              {(menu) => (
                <div class="menu-root">
                  <button
                    type="button"
                    class="menu-trigger"
                    classList={{ open: menuOpen() === menu.id }}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen() === menu.id}
                    onClick={() => setMenuOpen(menuOpen() === menu.id ? null : menu.id)}
                    onPointerEnter={() => {
                      if (menuOpen()) setMenuOpen(menu.id);
                    }}
                  >
                    {menu.label}
                  </button>
                  <Show when={menuOpen() === menu.id}>
                    <div class="menu-drop" role="menu" aria-label={`${menu.label} menu`}>
                      <For each={menu.items}>
                        {(item) =>
                          item.sep ? (
                            <div class="menu-sep" role="separator" />
                          ) : (
                            <button
                              type="button"
                              class="menu-item"
                              role="menuitem"
                              disabled={item.disabled?.()}
                              onClick={() => {
                                setMenuOpen(null);
                                item.run?.();
                              }}
                            >
                              <span>{item.label}</span>
                              <span class="menu-acc">{item.acc ?? ''}</span>
                            </button>
                          )
                        }
                      </For>
                    </div>
                  </Show>
                </div>
              )}
            </For>
          </nav>

          <span class="win-cmd-sep" aria-hidden="true" />

          <div class="win-quick" role="group" aria-label="Quick actions">
            <button
              type="button"
              class="win-icon-btn"
              aria-label={`Export PNG (${combo('S')})`}
              title={`Export PNG (${combo('S')})`}
              onClick={() => void exportPng()}
            >
              <Icon name="download" size={18} />
            </button>
            <button
              type="button"
              class="win-icon-btn"
              aria-label={`Undo (${combo('Z')})`}
              title={`Undo (${combo('Z')})`}
              disabled={!state().canUndo}
              onClick={undo}
            >
              <Icon name="undo" size={18} />
            </button>
            <button
              type="button"
              class="win-icon-btn"
              aria-label={`Redo (${combo('Shift+Z')})`}
              title={`Redo (${combo('Shift+Z')})`}
              disabled={!state().canRedo}
              onClick={redo}
            >
              <Icon name="redo" size={18} />
            </button>
          </div>

          <span class="topbar-spacer" />
        </div>

        <PaintRibbon
          tool={tool()}
          onSelectTool={selectTool}
          hasSelection={state().hasSelection}
          onCopy={() => void copyImage()}
          onCut={() => void cutSelection()}
          onPaste={() => void pasteFromClipboard()}
          onNew={() => setDialog('new')}
          onOpen={openFilePicker}
          onResize={() => setDialog('resize')}
          onClear={clearCanvas}
          color={color()}
          secondary={secondaryColor()}
          recent={recent()}
          onPick={(hex) => applyColor(hex)}
          onSecondaryPick={(hex) => applySecondaryColor(hex)}
          onSwap={swapColors}
          layersOpen={layersOpen()}
          layerCount={state().layers.length}
          onToggleLayers={toggleLayers}
          transforming={Boolean(state().selection?.lifted)}
          onRotateCcw={() => rotateImage('ccw')}
          onRotateCw={() => rotateImage('cw')}
          onFlipHorizontal={() => flipImage('horizontal')}
          onFlipVertical={() => flipImage('vertical')}
          onCrop={cropToSelection}
          onFreeTransform={freeTransform}
        />

        <div class="options-bar" aria-label="Tool options">
          <ToolPanel
            tool={tool()}
            color={color()}
            size={currentSize()}
            onSize={updateToolSize}
            shapeStyle={shapeStyle()}
            onShapeStyle={setShapeStyle}
            fillTolerance={fillTolerance()}
            onFillTolerance={setFillTolerance}
            textOptions={textOptions()}
            onTextOptions={updateTextOptions}
            modKey={modKey()}
            hasSelection={state().hasSelection}
            onSelectAll={selectAll}
            onClearSelection={() => clearSelectedPixels(false)}
            onRotateCcw={() => rotateImage('ccw')}
            onRotateCw={() => rotateImage('cw')}
            onFlipHorizontal={() => flipImage('horizontal')}
            onFlipVertical={() => flipImage('vertical')}
            onCrop={cropToSelection}
            onFreeTransform={freeTransform}
          />
        </div>
      </header>

      <div class="body">
        <main class="workspace" aria-label="Canvas workspace">
          <canvas
            ref={canvasRef}
            class="paint-canvas"
            role="img"
            tabindex="0"
            aria-label={`Drawing canvas, ${state().width} by ${state().height} pixels. Use the toolbar and keyboard shortcuts to paint; hold Space and drag to pan.`}
          />

          <TransformOverlay
            selection={state().selection}
            zoom={state().zoom}
            panX={state().panX}
            panY={state().panY}
            onBegin={(duplicate) => engine?.beginSelectionTransform({ duplicate }) ?? false}
            onPreview={(patch) => {
              engine?.previewSelectionTransform(patch);
            }}
            onApply={() => engine?.applySelection()}
            onCancel={() => engine?.cancelSelection()}
          />

          <Show when={textSession()} keyed>
            {(session) => {
              const placement = () =>
                textOverlayPlacement(
                  { x: session.x, y: session.y },
                  { zoom: state().zoom, panX: state().panX, panY: state().panY },
                  textOptions().size
                );
              return (
                <div
                  class="text-editor-layer"
                  data-text-editor="true"
                  style={{
                    left: `${placement().left}px`,
                    top: `${placement().top}px`,
                    'font-size': `${placement().fontSize}px`,
                    'line-height': `${placement().lineHeight}px`,
                    'font-family': textFontStack(textOptions().font),
                    'font-weight': textOptions().bold ? '700' : '400',
                    'font-style': textOptions().italic ? 'italic' : 'normal',
                  }}
                >
                  <textarea
                    ref={textAreaRef}
                    class="text-editor"
                    aria-label="Canvas text"
                    rows="1"
                    wrap="off"
                    spellcheck={false}
                    autocomplete="off"
                    autocapitalize="off"
                    onInput={handleTextInput}
                    onKeyDown={handleTextKeyDown}
                    onBlur={() => finishText('commit', false)}
                  />
                  <span ref={textMirrorRef} class="text-editor-mirror" aria-hidden="true">
                    {`${textValue()}\u200b`}
                  </span>
                </div>
              );
            }}
          </Show>

          <Show when={dropping()}>
            <div class="drop-overlay" aria-hidden="true">
              <div class="drop-card">
                <span class="drop-icon">
                  <Icon name="image" size={26} />
                </span>
                <strong>Drop to open as a new canvas</strong>
                <span>PNG, JPG, WebP, GIF or SVG</span>
              </div>
            </div>
          </Show>

          <Show when={toast()} keyed>
            {(item) => (
              <div
                class="toast"
                classList={{ error: item.tone === 'error', success: item.tone === 'success' }}
                role="status"
                aria-live="polite"
              >
                <Icon
                  name={item.tone === 'error' ? 'alert' : item.tone === 'success' ? 'check' : 'info'}
                  size={16}
                />
                <span>{item.message}</span>
              </div>
            )}
          </Show>
        </main>

        <Show when={layersOpen()}>
          <LayersPanel
            layers={state().layers}
            activeLayerId={state().activeLayerId}
            onSelect={(id) => engine?.setActiveLayer(id)}
            onToggleVisible={(id) => {
              const layer = state().layers.find((entry) => entry.id === id);
              if (layer) engine?.setLayerVisible(id, !layer.visible);
            }}
            onRename={(id, name) => engine?.renameLayer(id, name)}
            onOpacity={(id, value, live) => engine?.setLayerOpacity(id, value, { live })}
            onAdd={() => engine?.addLayer()}
            onDuplicate={() => engine?.duplicateLayer()}
            onDelete={() => {
              if (engine && !engine.deleteLayer()) showToast('Keep at least one layer.', 'info');
            }}
            onMergeDown={() => {
              if (engine && !engine.mergeLayerDown()) showToast('No layer below to merge into.', 'info');
            }}
            onMove={(id, direction) => engine?.moveLayer(id, direction)}
            onClose={toggleLayers}
          />
        </Show>
      </div>

      <footer class="win-statusbar">
        <div class="win-status-left">
          <span class="status-info">
            <Icon name="resize" size={13} />
            {state().width} × {state().height} px
          </span>
          <span class="status-info">
            {state().background === 'transparent' ? 'Transparent' : 'White'} background
          </span>
          <span class="status-info" title="Exact size of the flattened PNG export">
            Size: {formatBytes(state().pngBytes)}
          </span>
          <span class="status-info status-coords" classList={{ empty: !state().cursor }}>
            <Show when={state().cursor} keyed fallback={<span>X — Y —</span>}>
              {(cursor) => (
                <span>
                  X {cursor.x} Y {cursor.y}
                </span>
              )}
            </Show>
          </span>
        </div>

        <div class="win-status-right">
          <div class="win-zoom" role="group" aria-label="Zoom">
            <button
              type="button"
              class="win-icon-btn small"
              aria-label="Zoom out"
              title={`Zoom out (${combo('−')})`}
              disabled={state().zoom <= 0.0501}
              onClick={zoomOut}
            >
              <Icon name="zoom-out" size={15} />
            </button>
            <button
              type="button"
              class="win-zoom-value"
              aria-label={`Zoom to 100% (currently ${Math.round(state().zoom * 100)}%)`}
              title={`Zoom to 100% (${combo('1')})`}
              onClick={actualSize}
            >
              {Math.round(state().zoom * 100)}%
            </button>
            <button
              type="button"
              class="win-icon-btn small"
              aria-label="Zoom in"
              title={`Zoom in (${combo('+')})`}
              disabled={state().zoom >= 31.99}
              onClick={zoomIn}
            >
              <Icon name="zoom-in" size={15} />
            </button>
            <button
              type="button"
              class="win-icon-btn small"
              aria-label="Fit canvas to window"
              title={`Fit canvas to window (${combo('0')})`}
              onClick={fitCanvas}
            >
              <Icon name="fit" size={14} />
            </button>
          </div>
          <button
            type="button"
            class="win-shortcuts-btn"
            aria-label="Show keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={() => setDialog('shortcuts')}
          >
            <Icon name="keyboard" size={15} />
            <span>Shortcuts</span>
          </button>
        </div>
      </footer>

      <Show when={dialogMode()} keyed>
        {(mode) => (
          <CanvasDialog
            mode={mode}
            initialWidth={state().width}
            initialHeight={state().height}
            initialBackground={state().background}
            dirty={state().dirty}
            onClose={() => setDialog(null)}
            onNew={applyNewCanvas}
            onResize={applyResize}
          />
        )}
      </Show>

      <Show when={dialog() === 'shortcuts'}>
        <ShortcutsDialog onClose={() => setDialog(null)} />
      </Show>

      <Show when={confirmRequest()} keyed>
        {(request) => (
          <ConfirmDialog
            title={request.title}
            message={request.message}
            confirmLabel={request.confirmLabel}
            onCancel={() => setConfirmRequest(null)}
            onConfirm={() => {
              const action = request.action;
              setConfirmRequest(null);
              action();
            }}
          />
        )}
      </Show>

      <input
        ref={fileInputRef}
        class="hidden-file-input"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml"
        tabindex="-1"
        aria-hidden="true"
        onChange={handleFileInput}
      />
    </div>
  );
}
