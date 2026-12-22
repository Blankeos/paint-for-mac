import { For, Show, createEffect, createSignal, onCleanup } from 'solid-js';
import { Icon, type IconName } from '@/components/icon';
import { containActivationKey } from '@/components/keyboard';
import type { LayerInfo } from '@/lib/engine';

type Props = {
  layers: LayerInfo[];
  activeLayerId: string;
  onSelect: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onOpacity: (id: string, value: number, live: boolean) => void;
  onAdd: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMergeDown: () => void;
  onMove: (id: string, direction: 'up' | 'down') => void;
  onClose: () => void;
};

type Action = { id: string; icon: IconName; label: string; run: () => void; disabled: () => boolean };

export function LayersPanel(props: Props) {
  const [editingId, setEditingId] = createSignal<string | null>(null);
  const [draft, setDraft] = createSignal('');
  let nameInput: HTMLInputElement | undefined;
  let cancelEditOnBlur = false;

  const ordered = () => props.layers.slice().reverse();
  const activeIndex = () => props.layers.findIndex((layer) => layer.id === props.activeLayerId);
  const active = () => props.layers[activeIndex()];

  createEffect(() => {
    const id = editingId();
    if (!id) return;
    queueMicrotask(() => {
      nameInput?.focus();
      nameInput?.select();
    });
  });
  onCleanup(() => {
    editingId();
  });

  function beginRename(layer: LayerInfo) {
    cancelEditOnBlur = false;
    setDraft(layer.name);
    setEditingId(layer.id);
  }

  function commitRename() {
    const id = editingId();
    if (!id) return;
    const next = draft().trim();
    setEditingId(null);
    if (next && next !== props.layers.find((layer) => layer.id === id)?.name) {
      props.onRename(id, next);
    }
  }

  function cancelRename() {
    cancelEditOnBlur = true;
    setEditingId(null);
  }

  const actions = (): Action[] => [
    {
      id: 'add',
      icon: 'plus',
      label: 'Add layer',
      run: props.onAdd,
      disabled: () => false,
    },
    {
      id: 'duplicate',
      icon: 'copy',
      label: 'Duplicate layer',
      run: props.onDuplicate,
      disabled: () => props.layers.length === 0,
    },
    {
      id: 'merge',
      icon: 'merge',
      label: 'Merge down',
      run: props.onMergeDown,
      disabled: () => activeIndex() <= 0,
    },
    {
      id: 'up',
      icon: 'arrow-up',
      label: 'Move layer up',
      run: () => active() && props.onMove(active().id, 'up'),
      disabled: () => activeIndex() < 0 || activeIndex() >= props.layers.length - 1,
    },
    {
      id: 'down',
      icon: 'arrow-down',
      label: 'Move layer down',
      run: () => active() && props.onMove(active().id, 'down'),
      disabled: () => activeIndex() <= 0,
    },
    {
      id: 'delete',
      icon: 'trash',
      label: 'Delete layer',
      run: props.onDelete,
      disabled: () => props.layers.length <= 1,
    },
  ];

  return (
    <aside class="layers-panel" aria-label="Layers">
      <div class="layers-head">
        <span class="layers-title">
          <Icon name="layers" size={16} />
          Layers
        </span>
        <button
          type="button"
          class="win-icon-btn small"
          aria-label="Close layers panel"
          title="Close layers panel"
          onClick={props.onClose}
        >
          <Icon name="close" size={14} />
        </button>
      </div>

      <div class="layers-list" role="listbox" aria-label="Layer stack" onKeyDown={containActivationKey}>
        <For each={ordered()}>
          {(layer) => {
            const isActive = () => layer.id === props.activeLayerId;
            const index = () => props.layers.findIndex((entry) => entry.id === layer.id);
            return (
              <div
                class="layer-row"
                classList={{ active: isActive(), hidden: !layer.visible }}
                role="option"
                aria-selected={isActive()}
                tabindex={isActive() ? 0 : -1}
                onClick={() => props.onSelect(layer.id)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    props.onSelect(layer.id);
                  } else if (event.key === 'F2') {
                    event.preventDefault();
                    beginRename(layer);
                  } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                    event.preventDefault();
                    const list = ordered();
                    const current = list.findIndex((entry) => entry.id === layer.id);
                    const next = list[current + (event.key === 'ArrowUp' ? -1 : 1)];
                    if (next) {
                      props.onSelect(next.id);
                      const rows = event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('.layer-row');
                      const target = rows
                        ? Array.from(rows).find(
                            (row) => row.getAttribute('data-layer-id') === next.id
                          )
                        : null;
                      target?.focus();
                    }
                  }
                }}
                data-layer-id={layer.id}
              >
                <button
                  type="button"
                  class="layer-eye"
                  aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                  aria-pressed={layer.visible}
                  title={layer.visible ? 'Hide layer' : 'Show layer'}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onToggleVisible(layer.id);
                  }}
                >
                  <Icon name={layer.visible ? 'eye' : 'eye-off'} size={16} />
                </button>
                <span class="layer-thumb" aria-hidden="true">
                  <Show when={layer.thumb} fallback={<span class="layer-thumb-empty" />}>
                    <img src={layer.thumb ?? ''} alt="" draggable={false} />
                  </Show>
                </span>
                <div class="layer-info">
                  <Show
                    when={editingId() === layer.id}
                    fallback={
                      <span
                        class="layer-name"
                        title="Double-click to rename"
                        onDblClick={(event) => {
                          event.stopPropagation();
                          beginRename(layer);
                        }}
                      >
                        {layer.name}
                      </span>
                    }
                  >
                    <input
                      ref={nameInput}
                      class="layer-name-input"
                      aria-label="Layer name"
                      maxlength={48}
                      value={draft()}
                      spellcheck={false}
                      onInput={(event) => setDraft(event.currentTarget.value)}
                      onClick={(event) => event.stopPropagation()}
                      onBlur={() => {
                        if (cancelEditOnBlur) {
                          cancelEditOnBlur = false;
                          return;
                        }
                        commitRename();
                      }}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          commitRename();
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          cancelRename();
                        }
                      }}
                    />
                  </Show>
                  <span class="layer-sub">
                    {Math.round(layer.opacity * 100)}% · {index() === 0 ? 'bottom' : index() === props.layers.length - 1 ? 'top' : `#${index() + 1}`}
                  </span>
                </div>
              </div>
            );
          }}
        </For>
      </div>

      <div class="layers-opacity">
        <label for="layer-opacity">Opacity</label>
        <input
          id="layer-opacity"
          type="range"
          class="range"
          min="0"
          max="100"
          step="1"
          disabled={!active()}
          value={Math.round((active()?.opacity ?? 1) * 100)}
          style={{ '--range-progress': `${Math.round((active()?.opacity ?? 1) * 100)}%` }}
          onInput={(event) => active() && props.onOpacity(active().id, Number(event.currentTarget.value) / 100, true)}
          onChange={(event) => active() && props.onOpacity(active().id, Number(event.currentTarget.value) / 100, false)}
        />
        <span class="layers-opacity-value">{Math.round((active()?.opacity ?? 1) * 100)}%</span>
      </div>

      <div class="layers-actions" role="toolbar" aria-label="Layer actions">
        <For each={actions()}>
          {(action) => (
            <button
              type="button"
              class="win-icon-btn"
              classList={{ danger: action.id === 'delete' }}
              aria-label={action.label}
              title={action.label}
              disabled={action.disabled()}
              onClick={action.run}
            >
              <Icon name={action.icon} size={17} />
            </button>
          )}
        </For>
      </div>
    </aside>
  );
}
