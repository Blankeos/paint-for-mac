import { setupDialog } from '@/components/dialog-a11y';
import { Icon } from '@/components/icon';
import { isMacPlatform } from '@/lib/io';
import { For, onCleanup, onMount } from 'solid-js';

type Shortcut = { keys: string[]; label: string };

export function ShortcutsDialog(props: { onClose: () => void }) {
  const isMac = isMacPlatform();
  const mod = isMac ? '⌘' : 'Ctrl';
  const shift = isMac ? '⇧' : 'Shift';
  const alt = isMac ? '⌥' : 'Alt';

  let backdropRef: HTMLDivElement | undefined;
  let dialogRef: HTMLDivElement | undefined;
  let closeRef: HTMLButtonElement | undefined;
  let dispose: (() => void) | undefined;

  onMount(() => {
    if (!backdropRef || !dialogRef) return;
    dispose = setupDialog(backdropRef, dialogRef, {
      initialFocus: () => closeRef,
      onEscape: () => props.onClose(),
    });
  });
  onCleanup(() => dispose?.());

  const groups: { title: string; items: Shortcut[] }[] = [
    {
      title: 'Tools',
      items: [
        { keys: ['V'], label: 'Select' },
        { keys: ['H'], label: 'Pan' },
        { keys: ['P'], label: 'Pencil' },
        { keys: ['B'], label: 'Brush' },
        { keys: ['E'], label: 'Eraser' },
        { keys: ['L'], label: 'Line' },
        { keys: ['R'], label: 'Rectangle' },
        { keys: ['O'], label: 'Ellipse' },
        { keys: ['G'], label: 'Fill' },
        { keys: ['I'], label: 'Eyedropper' },
        { keys: ['T'], label: 'Text' },
        { keys: ['['], label: 'Decrease brush size' },
        { keys: [']'], label: 'Increase brush size' },
        { keys: ['X'], label: 'Swap Color 1 and Color 2' },
      ],
    },
    {
      title: 'Edit & selection',
      items: [
        { keys: [mod, 'Z'], label: 'Undo' },
        { keys: [mod, shift, 'Z'], label: 'Redo' },
        { keys: [mod, 'C'], label: 'Copy selection or canvas' },
        { keys: [mod, 'X'], label: 'Cut selection' },
        { keys: [mod, 'V'], label: 'Paste image as new canvas' },
        { keys: [mod, 'A'], label: 'Select the whole canvas' },
        { keys: ['Enter'], label: 'Apply selection or transform' },
        { keys: [mod, 'Enter'], label: 'Commit text' },
        { keys: ['Esc'], label: 'Cancel selection, transform, or text' },
        { keys: ['⌫'], label: 'Clear selected pixels' },
        { keys: [alt, 'click'], label: 'Pick color with any paint tool' },
        { keys: ['Right-click', 'drag'], label: 'Paint with Color 2' },
      ],
    },
    {
      title: 'Transform & image',
      items: [
        { keys: ['Drag', 'inside'], label: 'Move selection (hold ' + alt + ' to duplicate)' },
        { keys: ['Handles'], label: 'Scale selection; corners keep proportions' },
        { keys: [shift, 'handle'], label: 'Scale freely (no ratio lock)' },
        { keys: ['Top handle'], label: 'Rotate around center; ' + shift + ' snaps 15°' },
        { keys: ['Arrows'], label: 'Nudge selection 1 px (' + shift + '+arrows: 10 px)' },
        { keys: ['Enter'], label: 'Apply transform (also double-click or ' + mod + 'D)' },
        { keys: ['Esc'], label: 'Cancel transform and restore pixels' },
        { keys: [shift, 'T'], label: 'Free transform active layer or selection' },
        { keys: [mod, shift, 'X'], label: 'Crop to selection' },
        { keys: ['Transform group'], label: 'Rotate 90° / flip: selection if any, else whole image' },
      ],
    },
    {
      title: 'Layers',
      items: [
        { keys: ['Double-click'], label: 'Rename a layer' },
        { keys: ['F2'], label: 'Rename the focused layer' },
        { keys: ['↑', '↓'], label: 'Move through layers in the panel' },
      ],
    },
    {
      title: 'Canvas & view',
      items: [
        { keys: [mod, 'N'], label: 'New canvas' },
        { keys: [mod, 'O'], label: 'Open image' },
        { keys: [mod, 'S'], label: 'Export PNG' },
        { keys: [mod, '+'], label: 'Zoom in' },
        { keys: [mod, '−'], label: 'Zoom out' },
        { keys: [mod, '0'], label: 'Fit canvas to window' },
        { keys: [mod, '1'], label: 'Zoom to 100%' },
        { keys: ['+', '−'], label: 'Zoom in / out without modifier' },
        { keys: ['Shift', 'D'], label: 'Toggle light / dark mode' },
        { keys: ['Space', 'drag'], label: 'Pan the canvas' },
        { keys: [mod, 'scroll'], label: 'Zoom at the pointer' },
        { keys: ['Shift', 'drag'], label: 'Snap shapes and lines' },
      ],
    },
  ];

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
        class="dialog shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-dialog-title"
        aria-describedby="shortcuts-dialog-note"
      >
        <div class="dialog-head">
          <div>
            <p class="eyebrow">Reference</p>
            <h2 id="shortcuts-dialog-title">Keyboard shortcuts</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            class="icon-btn icon-btn-small"
            aria-label="Close shortcuts"
            onClick={props.onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div class="shortcuts-grid">
          <For each={groups}>
            {(group) => (
              <section class="shortcut-group">
                <h3>{group.title}</h3>
                <dl>
                  <For each={group.items}>
                    {(item) => (
                      <div class="shortcut-row">
                        <dt>{item.label}</dt>
                        <dd>
                          <For each={item.keys}>
                            {(key) => (
                              <kbd classList={{ 'kbd-wide': key.length > 1 && key !== 'Enter' }}>
                                {key}
                              </kbd>
                            )}
                          </For>
                        </dd>
                      </div>
                    )}
                  </For>
                </dl>
              </section>
            )}
          </For>
        </div>

        <p id="shortcuts-dialog-note" class="dialog-note subtle shortcuts-footnote">
          {isMac ? 'On a Mac, ⌘ is the Command key and ⇧ is Shift.' : 'Use Ctrl in place of ⌘.'}{' '}
          Single-key shortcuts pause while you are typing in a field.
        </p>
      </div>
    </div>
  );
}
