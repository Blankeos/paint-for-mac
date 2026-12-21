import { setupDialog } from '@/components/dialog-a11y';
import { Icon } from '@/components/icon';
import {
  CANVAS_LIMITS,
  CANVAS_PRESETS,
  validateCanvasSize,
  type Anchor,
  type Background,
} from '@/lib/paint';
import { isMacPlatform } from '@/lib/io';
import { For, Show, createMemo, createSignal, onCleanup, onMount } from 'solid-js';

type CanvasDialogProps = {
  mode: 'resize' | 'new';
  initialWidth: number;
  initialHeight: number;
  initialBackground: Background;
  dirty: boolean;
  onClose: () => void;
  onResize: (width: number, height: number, anchor: Anchor) => void;
  onNew: (width: number, height: number, background: Background) => void;
};

const ANCHORS: { id: Anchor; label: string }[] = [
  { id: 'tl', label: 'Top left' },
  { id: 'tc', label: 'Top center' },
  { id: 'tr', label: 'Top right' },
  { id: 'ml', label: 'Middle left' },
  { id: 'mc', label: 'Center' },
  { id: 'mr', label: 'Middle right' },
  { id: 'bl', label: 'Bottom left' },
  { id: 'bc', label: 'Bottom center' },
  { id: 'br', label: 'Bottom right' },
];

function digitsOnly(value: string): string {
  return value.replace(/[^\d]/g, '').slice(0, 4);
}

export function CanvasDialog(props: CanvasDialogProps) {
  const isNew = props.mode === 'new';
  const [width, setWidth] = createSignal(String(isNew ? 800 : props.initialWidth));
  const [height, setHeight] = createSignal(String(isNew ? 600 : props.initialHeight));
  const [anchor, setAnchor] = createSignal<Anchor>('mc');
  const [background, setBackground] = createSignal<Background>(
    isNew ? 'white' : props.initialBackground
  );

  let backdropRef: HTMLDivElement | undefined;
  let dialogRef: HTMLDivElement | undefined;
  let widthRef: HTMLInputElement | undefined;
  let anchorGridRef: HTMLDivElement | undefined;
  let dispose: (() => void) | undefined;

  const parsedWidth = createMemo(() => (width().length ? Number(width()) : NaN));
  const parsedHeight = createMemo(() => (height().length ? Number(height()) : NaN));
  const error = createMemo(() => validateCanvasSize(parsedWidth(), parsedHeight()));
  const undoKeys = () => (isMacPlatform() ? '⌘Z' : 'Ctrl+Z');

  onMount(() => {
    if (!backdropRef || !dialogRef) return;
    dispose = setupDialog(backdropRef, dialogRef, {
      initialFocus: () => widthRef,
      selectInitial: true,
      onEscape: () => props.onClose(),
    });
  });

  onCleanup(() => dispose?.());

  function onAnchorKeyDown(event: KeyboardEvent) {
    const cols = 3;
    const rows = 3;
    const currentIndex = ANCHORS.findIndex((item) => item.id === anchor());
    if (currentIndex < 0) return;
    let row = Math.floor(currentIndex / cols);
    let col = currentIndex % cols;
    switch (event.key) {
      case 'ArrowLeft':
        col = (col + cols - 1) % cols;
        break;
      case 'ArrowRight':
        col = (col + 1) % cols;
        break;
      case 'ArrowUp':
        row = (row + rows - 1) % rows;
        break;
      case 'ArrowDown':
        row = (row + 1) % rows;
        break;
      case 'Home':
        row = 0;
        col = 0;
        break;
      case 'End':
        row = rows - 1;
        col = cols - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    const nextIndex = row * cols + col;
    setAnchor(ANCHORS[nextIndex].id);
    anchorGridRef?.querySelectorAll<HTMLButtonElement>('.anchor-cell')[nextIndex]?.focus();
  }

  function swap() {
    const nextWidth = height();
    setWidth(width());
    setHeight(nextWidth);
  }

  function applyPreset(presetWidth: number, presetHeight: number) {
    setWidth(String(presetWidth));
    setHeight(String(presetHeight));
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (error()) return;
    if (isNew) props.onNew(parsedWidth(), parsedHeight(), background());
    else props.onResize(parsedWidth(), parsedHeight(), anchor());
  }

  return (
    <div
      ref={backdropRef}
      class="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <div
        ref={dialogRef}
        class="dialog canvas-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="canvas-dialog-title"
      >
        <div class="dialog-head">
          <div>
            <p class="eyebrow">{isNew ? 'New document' : 'Canvas'}</p>
            <h2 id="canvas-dialog-title">{isNew ? 'Start a fresh canvas' : 'Resize canvas'}</h2>
          </div>
          <button
            type="button"
            class="icon-btn icon-btn-small"
            aria-label="Close dialog"
            onClick={props.onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <form onSubmit={submit} novalidate>
          <div class="size-fields">
            <label class="field">
              <span class="field-label">Width</span>
              <span class="input-wrap">
                <input
                  ref={widthRef}
                  class="text-input"
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  spellcheck={false}
                  value={width()}
                  aria-label="Canvas width in pixels"
                  aria-invalid={error() ? 'true' : 'false'}
                  onInput={(event) => setWidth(digitsOnly(event.currentTarget.value))}
                />
                <span class="input-unit">px</span>
              </span>
            </label>
            <button
              type="button"
              class="swap-btn"
              aria-label="Swap width and height"
              title="Swap width and height"
              onClick={swap}
            >
              <Icon name="swap" size={18} />
            </button>
            <label class="field">
              <span class="field-label">Height</span>
              <span class="input-wrap">
                <input
                  class="text-input"
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  spellcheck={false}
                  value={height()}
                  aria-label="Canvas height in pixels"
                  aria-invalid={error() ? 'true' : 'false'}
                  onInput={(event) => setHeight(digitsOnly(event.currentTarget.value))}
                />
                <span class="input-unit">px</span>
              </span>
            </label>
          </div>

          <div class="preset-block">
            <span class="field-label">Presets</span>
            <div class="preset-row" role="group" aria-label="Size presets">
              <For each={CANVAS_PRESETS}>
                {(preset) => {
                  const active = () =>
                    parsedWidth() === preset.width && parsedHeight() === preset.height;
                  return (
                    <button
                      type="button"
                      class="preset-chip"
                      classList={{ active: active() }}
                      aria-pressed={active()}
                      title={preset.note}
                      onClick={() => applyPreset(preset.width, preset.height)}
                    >
                      {preset.label}
                    </button>
                  );
                }}
              </For>
            </div>
          </div>

          <Show when={isNew}>
            <fieldset class="field-group">
              <legend class="field-label">Background</legend>
              <div class="segmented" role="group" aria-label="Canvas background">
                <button
                  type="button"
                  class="segment"
                  classList={{ active: background() === 'white' }}
                  aria-pressed={background() === 'white'}
                  onClick={() => setBackground('white')}
                >
                  <span class="bg-chip bg-chip-white" aria-hidden="true" />
                  White paper
                </button>
                <button
                  type="button"
                  class="segment"
                  classList={{ active: background() === 'transparent' }}
                  aria-pressed={background() === 'transparent'}
                  onClick={() => setBackground('transparent')}
                >
                  <span class="bg-chip bg-chip-checker" aria-hidden="true" />
                  Transparent
                </button>
              </div>
              <p class="dialog-note subtle">
                Transparent canvases export as PNGs with an alpha channel.
              </p>
            </fieldset>
          </Show>

          <Show when={!isNew}>
            <fieldset class="field-group">
              <legend class="field-label">Anchor artwork</legend>
              <div class="anchor-row">
                <div
                  ref={anchorGridRef}
                  class="anchor-grid"
                  role="radiogroup"
                  aria-label="Anchor point for existing artwork"
                  onKeyDown={onAnchorKeyDown}
                >
                  <For each={ANCHORS}>
                    {(item) => (
                      <button
                        type="button"
                        role="radio"
                        class="anchor-cell"
                        classList={{ active: anchor() === item.id }}
                        aria-label={item.label}
                        aria-checked={anchor() === item.id ? 'true' : 'false'}
                        tabindex={anchor() === item.id ? 0 : -1}
                        title={item.label}
                        onClick={() => setAnchor(item.id)}
                      >
                        <span class="anchor-dot" aria-hidden="true" />
                      </button>
                    )}
                  </For>
                </div>
                <p class="anchor-copy">
                  Existing artwork stays pinned to the highlighted point as the canvas grows or
                  shrinks. New space takes the current background.
                </p>
              </div>
              <p class="dialog-note">
                <Icon name="info" size={15} />
                <span>
                  Shrinking crops the edges outside the anchor. You can undo with {undoKeys()}.
                </span>
              </p>
            </fieldset>
          </Show>

          <Show
            when={error()}
            fallback={
              <p class="dialog-note subtle">
                Up to {CANVAS_LIMITS.max.toLocaleString('en-US')} px per side and{' '}
                {(CANVAS_LIMITS.maxPixels / 1_000_000).toFixed(0)} megapixels.
              </p>
            }
          >
            <p id="canvas-dialog-error" class="field-error" role="alert">
              <Icon name="alert" size={15} />
              <span>{error()}</span>
            </p>
          </Show>

          <Show when={isNew && props.dirty}>
            <p class="dialog-warning">
              <Icon name="alert" size={15} />
              <span>Your current canvas will be replaced. Export it first if you want to keep it.</span>
            </p>
          </Show>

          <div class="dialog-actions">
            <button type="button" class="btn btn-soft" onClick={props.onClose}>
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" disabled={Boolean(error())}>
              {isNew ? 'Create canvas' : 'Resize canvas'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
