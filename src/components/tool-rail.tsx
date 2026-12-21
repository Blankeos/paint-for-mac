import { Icon, type IconName } from '@/components/icon';
import { containActivationKey } from '@/components/keyboard';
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
  text: 'text',
};

type ToolRailProps = {
  tool: ToolId;
  onSelect: (tool: ToolId) => void;
};

export function ToolRail(props: ToolRailProps) {
  let railRef: HTMLDivElement | undefined;

  const buttons = () => Array.from(railRef?.querySelectorAll<HTMLButtonElement>('.tool-btn') ?? []);

  const onKeyDown = (event: KeyboardEvent) => {
    containActivationKey(event);
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;

    const items = buttons();
    if (items.length === 0) return;
    event.preventDefault();
    event.stopPropagation();

    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex = current < 0 ? 0 : current;
    if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    else if (current >= 0) {
      const step = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1;
      nextIndex = (current + step + items.length) % items.length;
    }

    const next = items[nextIndex];
    next.focus();
    const nextTool = next.dataset.tool as ToolId | undefined;
    if (nextTool && nextTool !== props.tool) props.onSelect(nextTool);
  };

  return (
    <aside class="rail" aria-label="Tool palette">
      <div
        ref={railRef}
        class="rail-tools"
        role="toolbar"
        aria-orientation="vertical"
        aria-label="Tools"
        onKeyDown={onKeyDown}
        onKeyUp={containActivationKey}
      >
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
                      data-tool={tool.id}
                      aria-label={`${tool.label} (${tool.shortcut})`}
                      aria-pressed={active()}
                      tabindex={active() ? 0 : -1}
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
      </div>
    </aside>
  );
}
