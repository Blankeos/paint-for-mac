import { For } from 'solid-js';
import { Icon, type IconName } from '@/components/icon';
import { ColorPanel } from '@/components/color-panel';
import { TOOL_BY_ID } from '@/lib/tools';
import type { ToolId } from '@/lib/paint';

const TOOL_ICON: Record<ToolId, IconName> = {
  select: 'select',
  hand: 'hand',
  pencil: 'pencil',
  brush: 'brush',
  eraser: 'eraser',
  line: 'line',
  rect: 'rect',
  ellipse: 'ellipse',
  fill: 'fill',
  eyedropper: 'eyedropper',
  text: 'text',
};

const TOOL_GROUPS_RIBBON: { label: string; tools: ToolId[] }[] = [
  { label: 'Tools', tools: ['pencil', 'fill', 'text', 'eraser', 'eyedropper', 'hand'] },
  { label: 'Brushes', tools: ['brush'] },
  { label: 'Shapes', tools: ['line', 'rect', 'ellipse'] },
];

type Props = {
  tool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  hasSelection: boolean;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onNew: () => void;
  onOpen: () => void;
  onResize: () => void;
  onClear: () => void;
  color: string;
  secondary: string;
  recent: string[];
  onPick: (hex: string) => void;
  onSecondaryPick: (hex: string) => void;
  onSwap: () => void;
  layersOpen: boolean;
  layerCount: number;
  onToggleLayers: () => void;
};

export function PaintRibbon(props: Props) {
  const toolButton = (id: ToolId) => {
    const meta = TOOL_BY_ID[id];
    return (
      <button
        type="button"
        class="ribbon-tool"
        classList={{ active: props.tool === id }}
        aria-label={`${meta.label} (${meta.shortcut})`}
        aria-pressed={props.tool === id}
        title={`${meta.label} (${meta.shortcut})`}
        onClick={() => props.onSelectTool(id)}
      >
        <Icon name={TOOL_ICON[id]} size={18} />
      </button>
    );
  };

  return (
    <section class="win-ribbon" aria-label="Tools and colors">
      <div class="ribbon-group clipboard-group">
        <div class="ribbon-row">
          <button type="button" class="ribbon-big" title="Paste image" aria-label="Paste image" onClick={props.onPaste}>
            <Icon name="clipboard" size={22} />
          </button>
          <div class="ribbon-col">
            <button
              type="button"
              class="ribbon-tool"
              title={props.hasSelection ? 'Copy selection' : 'Copy image'}
              aria-label={props.hasSelection ? 'Copy selection' : 'Copy image'}
              onClick={props.onCopy}
            >
              <Icon name="copy" size={16} />
            </button>
            <button
              type="button"
              class="ribbon-tool"
              title="Cut selection"
              aria-label="Cut selection"
              onClick={props.onCut}
            >
              <span class="cut-icon" aria-hidden="true">✂</span>
            </button>
          </div>
        </div>
        <span class="ribbon-label">Clipboard</span>
      </div>

      <span class="ribbon-sep" aria-hidden="true" />

      <div class="ribbon-group">
        <div class="ribbon-grid cols-2">
          <button type="button" class="ribbon-tool" title="New canvas" aria-label="New canvas" onClick={props.onNew}>
            <Icon name="new" size={18} />
          </button>
          <button type="button" class="ribbon-tool" title="Open image" aria-label="Open image" onClick={props.onOpen}>
            <Icon name="folder" size={18} />
          </button>
          <button type="button" class="ribbon-tool" title="Resize canvas" aria-label="Resize canvas" onClick={props.onResize}>
            <Icon name="resize" size={18} />
          </button>
          <button type="button" class="ribbon-tool" title="Clear active layer" aria-label="Clear active layer" onClick={props.onClear}>
            <Icon name="trash" size={18} />
          </button>
        </div>
        <span class="ribbon-label">Image</span>
      </div>

      <For each={TOOL_GROUPS_RIBBON}>
        {(group) => (
          <>
            <span class="ribbon-sep" aria-hidden="true" />
            <div class="ribbon-group" classList={{ 'brushes-group': group.label === 'Brushes', 'shapes-group': group.label === 'Shapes' }}>
              <div
                class="ribbon-grid"
                classList={{
                  'cols-3': group.label === 'Tools',
                  'cols-1': group.label === 'Brushes',
                  'cols-3 shapes-grid': group.label === 'Shapes',
                }}
              >
                <For each={group.tools}>
                  {(id) =>
                    group.label === 'Brushes' ? (
                      <button
                        type="button"
                        class="ribbon-big ribbon-brush"
                        classList={{ active: props.tool === id }}
                        aria-label={`${TOOL_BY_ID[id].label} (${TOOL_BY_ID[id].shortcut})`}
                        aria-pressed={props.tool === id}
                        title={`${TOOL_BY_ID[id].label} (${TOOL_BY_ID[id].shortcut})`}
                        onClick={() => props.onSelectTool(id)}
                      >
                        <Icon name="brush" size={22} />
                      </button>
                    ) : (
                      toolButton(id)
                    )
                  }
                </For>
              </div>
              <span class="ribbon-label">{group.label}</span>
            </div>
          </>
        )}
      </For>

      <span class="ribbon-sep" aria-hidden="true" />

      <div class="ribbon-group colors-group">
        <div class="ribbon-colors">
          <ColorPanel
            color={props.color}
            secondary={props.secondary}
            recent={props.recent}
            onPick={props.onPick}
            onSecondaryPick={props.onSecondaryPick}
            onSwap={props.onSwap}
          />
        </div>
        <span class="ribbon-label">Colors</span>
      </div>

      <span class="ribbon-spacer" aria-hidden="true" />

      <div class="ribbon-group layers-group">
        <div class="ribbon-row">
          <button
            type="button"
            class="ribbon-big layers-toggle"
            classList={{ active: props.layersOpen }}
            aria-label={`Layers (${props.layerCount})`}
            aria-pressed={props.layersOpen}
            title="Show or hide Layers"
            onClick={props.onToggleLayers}
          >
            <span class="layers-big-icon">
              <Icon name="layers" size={22} />
              <span class="layers-count">{props.layerCount}</span>
            </span>
          </button>
        </div>
        <span class="ribbon-label">Layers</span>
      </div>
    </section>
  );
}
