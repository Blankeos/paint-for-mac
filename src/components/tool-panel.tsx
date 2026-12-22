import { Icon } from '@/components/icon';
import { containActivationKey } from '@/components/keyboard';
import {
  TEXT_FONTS,
  clamp,
  textFontLabel,
  textFontStack,
  type ShapeStyle,
  type TextOptions,
  type ToolId,
} from '@/lib/paint';
import { TOOL_BY_ID, toolSupportsSize } from '@/lib/tools';
import { For, Match, Show, Switch } from 'solid-js';

type ToolPanelProps = {
  tool: ToolId;
  color: string;
  size: number;
  onSize: (size: number) => void;
  shapeStyle: ShapeStyle;
  onShapeStyle: (style: ShapeStyle) => void;
  fillTolerance: number;
  onFillTolerance: (tolerance: number) => void;
  textOptions: TextOptions;
  onTextOptions: (patch: Partial<TextOptions>) => void;
  modKey: string;
  hasSelection: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onRotateCcw: () => void;
  onRotateCw: () => void;
  onFlipHorizontal: () => void;
  onFlipVertical: () => void;
  onCrop: () => void;
  onFreeTransform: () => void;
};

export function ToolPanel(props: ToolPanelProps) {
  const meta = () => TOOL_BY_ID[props.tool];
  const supportsSize = () => toolSupportsSize(props.tool);
  const minSize = () => meta().minSize ?? 1;
  const maxSize = () => meta().maxSize ?? 96;
  const shapeStyleRelevant = () => props.tool === 'rect' || props.tool === 'ellipse';
  const dotPx = () => clamp(Math.round(props.size), 3, 46);
  const linePx = () => clamp(Math.round(props.size), 2, 30);
  const shapeStroke = () => clamp(Math.round(props.size), 1, 13);
  const quickSizes = () =>
    [1, 2, 4, 8, 16, 32, 64, 96].filter((size) => size >= minSize() && size <= maxSize());

  const caption = () => {
    switch (props.tool) {
      case 'pencil':
      case 'brush':
      case 'eraser':
        return 'Actual size at 100% zoom';
      case 'line':
        return `${props.size} px stroke`;
      case 'rect':
      case 'ellipse':
        return props.shapeStyle === 'filled' ? 'Filled shape' : `${props.size} px outline`;
      case 'text': {
        const parts = [textFontLabel(props.textOptions.font)];
        if (props.textOptions.bold) parts.push('Bold');
        if (props.textOptions.italic) parts.push('Italic');
        return parts.join(' · ');
      }
      default:
        return '';
    }
  };

  return (
    <section
      class="panel-section tool-options"
      aria-labelledby="tool-heading"
      title={meta().description}
      onKeyDown={containActivationKey}
      onKeyUp={containActivationKey}
    >
      <div class="section-head">
        <h2 id="tool-heading">{meta().label}</h2>
        <span class="shortcut-chip" title={`Shortcut: ${meta().shortcut}`}>
          <span class="sr-only">Shortcut </span>
          {meta().shortcut}
        </span>
      </div>
      <p class="tool-desc">{meta().description}</p>

      <Show when={supportsSize()}>
        <div class="size-head">
          <label class="field-label" for="size-range">
            Size
          </label>
          <span class="size-value">{props.size} px</span>
        </div>
        <input
          id="size-range"
          class="range"
          type="range"
          min={minSize()}
          max={maxSize()}
          step="1"
          value={props.size}
          aria-label={`${meta().label} size in pixels`}
          aria-valuetext={`${props.size} px`}
          style={{ '--range-progress': `${((props.size - minSize()) / (maxSize() - minSize())) * 100}%` }}
          onInput={(event) => props.onSize(Number(event.currentTarget.value))}
        />
        <div class="size-presets" role="group" aria-label="Quick sizes">
          <For each={quickSizes()}>
            {(size) => (
              <button
                type="button"
                class="size-preset"
                classList={{ active: props.size === size }}
                aria-pressed={props.size === size}
                aria-label={`${size} px`}
                title={`${size} px`}
                onClick={() => props.onSize(size)}
              >
                {size}
              </button>
            )}
          </For>
        </div>
        <div class="size-preview">
          <div class="size-stage" classList={{ checker: props.tool === 'eraser' }} aria-hidden="true">
            <Switch>
              <Match when={props.tool === 'line'}>
                <span
                  class="preview-line"
                  style={{
                    width: '52px',
                    height: `${linePx()}px`,
                    'background-color': props.color,
                  }}
                />
              </Match>
              <Match when={props.tool === 'rect' || props.tool === 'ellipse'}>
                <span
                  class="preview-shape"
                  classList={{ circle: props.tool === 'ellipse', filled: props.shapeStyle === 'filled' }}
                  style={
                    props.shapeStyle === 'filled'
                      ? { 'background-color': props.color }
                      : { border: `${shapeStroke()}px solid ${props.color}` }
                  }
                />
              </Match>
              <Match when={props.tool === 'text'}>
                <span
                  class="preview-text"
                  style={{
                    'font-family': textFontStack(props.textOptions.font),
                    'font-weight': props.textOptions.bold ? 700 : 500,
                    'font-style': props.textOptions.italic ? 'italic' : 'normal',
                    color: props.color,
                  }}
                >
                  Aa
                </span>
              </Match>
              <Match when={true}>
                <span
                  class="preview-dot"
                  style={{
                    width: `${dotPx()}px`,
                    height: `${dotPx()}px`,
                    'background-color': props.tool === 'eraser' ? '#ffffff' : props.color,
                    'box-shadow':
                      props.tool === 'eraser' ? 'inset 0 0 0 1px #c5bcae' : 'inset 0 0 0 1px rgba(0,0,0,0.08)',
                  }}
                />
              </Match>
            </Switch>
          </div>
          <span class="size-caption">{caption()}</span>
        </div>
      </Show>

      <Show when={props.tool === 'text'}>
        <div class="text-options">
          <span class="field-label block-label">Font</span>
          <div class="segmented" role="group" aria-label="Font family">
            <For each={TEXT_FONTS}>
              {(font) => (
                <button
                  type="button"
                  class="segment font-choice"
                  classList={{ active: props.textOptions.font === font.id }}
                  aria-pressed={props.textOptions.font === font.id}
                  style={{ 'font-family': font.stack }}
                  onClick={() => props.onTextOptions({ font: font.id })}
                >
                  {font.label}
                </button>
              )}
            </For>
          </div>
          <span class="field-label block-label">Style</span>
          <div class="segmented" role="group" aria-label="Text style">
            <button
              type="button"
              class="segment"
              classList={{ active: props.textOptions.bold }}
              aria-pressed={props.textOptions.bold}
              onClick={() => props.onTextOptions({ bold: !props.textOptions.bold })}
            >
              <span class="seg-mark seg-bold" aria-hidden="true">
                B
              </span>
              Bold
            </button>
            <button
              type="button"
              class="segment"
              classList={{ active: props.textOptions.italic }}
              aria-pressed={props.textOptions.italic}
              onClick={() => props.onTextOptions({ italic: !props.textOptions.italic })}
            >
              <span class="seg-mark seg-italic" aria-hidden="true">
                I
              </span>
              Italic
            </button>
          </div>
          <p class="option-hint">
            Click the canvas to start typing. <kbd>Enter</kbd> adds a line,{' '}
            <kbd>{props.modKey}</kbd>
            <kbd>Enter</kbd> commits, and <kbd>Esc</kbd> cancels.
          </p>
        </div>
      </Show>

      <Show when={shapeStyleRelevant()}>
        <span class="field-label block-label">Style</span>
        <div class="segmented" role="group" aria-label="Shape style">
          <button
            type="button"
            class="segment"
            classList={{ active: props.shapeStyle === 'outline' }}
            aria-pressed={props.shapeStyle === 'outline'}
            onClick={() => props.onShapeStyle('outline')}
          >
            <span class="seg-mark seg-outline" style={{ 'border-color': props.color }} aria-hidden="true" />
            Outline
          </button>
          <button
            type="button"
            class="segment"
            classList={{ active: props.shapeStyle === 'filled' }}
            aria-pressed={props.shapeStyle === 'filled'}
            onClick={() => props.onShapeStyle('filled')}
          >
            <span class="seg-mark seg-filled" style={{ 'background-color': props.color }} aria-hidden="true" />
            Filled
          </button>
        </div>
        <p class="option-hint">
          Hold <kbd>Shift</kbd> while dragging for a perfect {props.tool === 'rect' ? 'square' : 'circle'}.
        </p>
      </Show>

      <Show when={props.tool === 'line'}>
        <p class="option-hint">
          Hold <kbd>Shift</kbd> while dragging to snap to 45° angles.
        </p>
      </Show>

      <Show when={props.tool === 'fill'}>
        <div class="size-head">
          <label class="field-label" for="tolerance-range">
            Tolerance
          </label>
          <span class="size-value">{props.fillTolerance}</span>
        </div>
        <input
          id="tolerance-range"
          class="range"
          type="range"
          min="0"
          max="128"
          step="4"
          value={props.fillTolerance}
          aria-label="Fill tolerance"
          aria-valuetext={`${props.fillTolerance} of 128`}
          style={{ '--range-progress': `${(props.fillTolerance / 128) * 100}%` }}
          onInput={(event) => props.onFillTolerance(Number(event.currentTarget.value))}
        />
        <p class="option-hint">
          Higher values spread across nearby shades. Lower values keep edges crisp.
        </p>
      </Show>

      <Show when={props.tool === 'select'}>
        <div class="button-row">
          <button type="button" class="btn btn-soft btn-small" onClick={props.onSelectAll}>
            Select all
          </button>
          <button
            type="button"
            class="btn btn-soft btn-small"
            disabled={!props.hasSelection}
            onClick={props.onClearSelection}
          >
            <Icon name="trash" size={15} />
            Clear area
          </button>
        </div>
        <div class="button-row transform-row" role="group" aria-label="Transform selection or image">
          <button
            type="button"
            class="btn btn-soft btn-small icon-only"
            title="Rotate left 90° (selection or image)"
            aria-label="Rotate left 90 degrees"
            onClick={props.onRotateCcw}
          >
            <Icon name="rotate-ccw" size={15} />
          </button>
          <button
            type="button"
            class="btn btn-soft btn-small icon-only"
            title="Rotate right 90° (selection or image)"
            aria-label="Rotate right 90 degrees"
            onClick={props.onRotateCw}
          >
            <Icon name="rotate-cw" size={15} />
          </button>
          <button
            type="button"
            class="btn btn-soft btn-small icon-only"
            title="Flip horizontally (selection or image)"
            aria-label="Flip horizontally"
            onClick={props.onFlipHorizontal}
          >
            <Icon name="flip-horizontal" size={15} />
          </button>
          <button
            type="button"
            class="btn btn-soft btn-small icon-only"
            title="Flip vertically (selection or image)"
            aria-label="Flip vertically"
            onClick={props.onFlipVertical}
          >
            <Icon name="flip-vertical" size={15} />
          </button>
          <button
            type="button"
            class="btn btn-soft btn-small icon-only"
            title="Crop to selection (⌘⇧X)"
            aria-label="Crop to selection"
            disabled={!props.hasSelection}
            onClick={props.onCrop}
          >
            <Icon name="crop" size={15} />
          </button>
          <button
            type="button"
            class="btn btn-soft btn-small icon-only"
            title="Free transform active layer (Shift+T) — drag handles to rotate/scale"
            aria-label="Free transform"
            onClick={props.onFreeTransform}
          >
            <Icon name="move" size={15} />
          </button>
        </div>
        <p class="option-hint">
          Drag inside to move · <kbd>Alt</kbd>-drag duplicates · drag handles to scale/rotate (
          <kbd>Shift</kbd> snaps 15°) · arrows nudge · <kbd>Enter</kbd> applies · <kbd>Esc</kbd>{' '}
          cancels.
        </p>
      </Show>

      <Show when={props.tool === 'eyedropper'}>
        <p class="option-hint">
          Click any painted pixel to pick up its color. Tip: <kbd>Alt</kbd> + click does this from
          any paint tool.
        </p>
      </Show>

      <Show when={props.tool === 'hand'}>
        <p class="option-hint">
          Drag to move around the workspace. <kbd>Space</kbd> + drag does the same from any tool,
          and scrolling pans too.
        </p>
      </Show>
    </section>
  );
}
