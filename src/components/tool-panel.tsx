import { Icon } from '@/components/icon';
import { containActivationKey } from '@/components/keyboard';
import { clamp, type ShapeStyle, type ToolId } from '@/lib/paint';
import { TOOL_BY_ID, toolSupportsSize } from '@/lib/tools';
import { Match, Show, Switch } from 'solid-js';

type ToolPanelProps = {
  tool: ToolId;
  color: string;
  size: number;
  onSize: (size: number) => void;
  shapeStyle: ShapeStyle;
  onShapeStyle: (style: ShapeStyle) => void;
  fillTolerance: number;
  onFillTolerance: (tolerance: number) => void;
  hasSelection: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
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
      default:
        return '';
    }
  };

  return (
    <section
      class="panel-section"
      aria-labelledby="tool-heading"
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
        <p class="option-hint">
          Drag to select. Drag inside the box to move pixels. <kbd>Enter</kbd> applies,{' '}
          <kbd>Esc</kbd> puts them back.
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
