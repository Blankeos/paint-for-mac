import { Icon, type IconName } from '@/components/icon';
import type { ToolId } from '@/lib/paint';
import { TOOL_GROUPS } from '@/lib/tools';
import { For } from 'solid-js';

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
};

type ToolRailProps = {
  tool: ToolId;
  onSelect: (tool: ToolId) => void;
};

export function ToolRail(props: ToolRailProps) {
  return (
    <aside class="rail" aria-label="Tools">
      <For each={TOOL_GROUPS}>
        {(group) => (
          <div class="rail-group" role="group" aria-label={group.label}>
            <For each={group.tools}>
              {(tool) => {
                const active = () => props.tool === tool.id;
                return (
                  <button
                    type="button"
                    class="tool-btn"
                    classList={{ active: active() }}
                    aria-label={`${tool.label} (${tool.shortcut})`}
                    aria-pressed={active()}
                    onClick={() => props.onSelect(tool.id)}
                  >
                    <Icon name={TOOL_ICON[tool.id]} size={20} />
                    <span class="tooltip tooltip-right" aria-hidden="true">
                      <span>{tool.label}</span>
                      <kbd>{tool.shortcut}</kbd>
                    </span>
                  </button>
                );
              }}
            </For>
          </div>
        )}
      </For>
    </aside>
  );
}
