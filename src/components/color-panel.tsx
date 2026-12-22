import { Icon } from '@/components/icon';
import { containActivationKey } from '@/components/keyboard';
import { normalizeHex } from '@/lib/paint';
import { PALETTE, paletteNameFor } from '@/lib/tools';
import { For, Show, createEffect, createSignal } from 'solid-js';

type ColorPanelProps = {
  color: string;
  secondary: string;
  recent: string[];
  onPick: (hex: string) => void;
  onSecondaryPick: (hex: string) => void;
  onSwap: () => void;
};

export function ColorPanel(props: ColorPanelProps) {
  const [draft, setDraft] = createSignal(props.color.slice(1).toUpperCase());
  const [error, setError] = createSignal<string | null>(null);

  createEffect(() => {
    setDraft(props.color.slice(1).toUpperCase());
    setError(null);
  });

  const colorName = () => paletteNameFor(props.color) ?? 'Custom';

  function commitDraft() {
    const normalized = normalizeHex(draft());
    if (!normalized) {
      setError('Enter a hex color like 0067C0.');
      return false;
    }
    setError(null);
    setDraft(normalized.slice(1).toUpperCase());
    props.onPick(normalized);
    return true;
  }

  function onDraftInput(value: string) {
    setDraft(value.replace(/[^0-9a-fA-F#]/g, '').replace(/#/g, '').slice(0, 6).toUpperCase());
    if (error()) setError(null);
  }

  return (
    <section
      class="panel-section color-panel"
      aria-labelledby="color-heading"
      onKeyDown={containActivationKey}
      onKeyUp={containActivationKey}
    >
      <div class="section-head">
        <h2 id="color-heading">Color</h2>
        <span class="color-name" title={props.color.toUpperCase()}>
          {colorName()}
        </span>
      </div>

      <div class="color-current">
        <div class="paint-dual">
          <label
            class="dual-swatch secondary"
            style={{ 'background-color': props.secondary }}
            title={`Color 2: ${props.secondary.toUpperCase()} — right-click a swatch or right-drag on the canvas`}
          >
            <input
              class="native-color-input"
              type="color"
              value={props.secondary}
              aria-label="Color 2 (secondary color)"
              onInput={(event) => props.onSecondaryPick(event.currentTarget.value)}
            />
            <span class="sr-only">Color 2</span>
          </label>
          <label
            class="dual-swatch primary"
            style={{ 'background-color': props.color }}
            title={`Color 1: ${props.color.toUpperCase()} — left-click a swatch or draw with it`}
          >
            <input
              class="native-color-input"
              type="color"
              value={props.color}
              aria-label="Color 1 (primary color)"
              onInput={(event) => props.onPick(event.currentTarget.value)}
            />
            <span class="sr-only">Color 1</span>
          </label>
          <button
            type="button"
            class="swap-colors"
            title="Swap Color 1 and Color 2 (X)"
            aria-label="Swap primary and secondary colors"
            onClick={props.onSwap}
          >
            <Icon name="swap" size={15} />
          </button>
        </div>
        <div class="hex-field" classList={{ invalid: Boolean(error()) }}>
          <span class="hex-hash" aria-hidden="true">
            #
          </span>
          <input
            class="hex-input"
            type="text"
            inputmode="text"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck={false}
            maxlength="6"
            value={draft()}
            aria-label="Color 1 hex value"
            aria-invalid={error() ? 'true' : 'false'}
            aria-describedby={error() ? 'color-hex-error' : undefined}
            onInput={(event) => onDraftInput(event.currentTarget.value)}
            onBlur={() => {
              if (draft().toUpperCase() !== props.color.slice(1).toUpperCase()) commitDraft();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitDraft();
              } else if (event.key === 'Escape') {
                setDraft(props.color.slice(1).toUpperCase());
                setError(null);
                event.currentTarget.blur();
              }
            }}
          />
        </div>
      </div>
      <Show when={error()}>
        <p id="color-hex-error" class="field-error compact" role="alert">
          {error()}
        </p>
      </Show>

      <div class="swatch-grid" role="group" aria-label="Paint color palette">
        <For each={PALETTE}>
          {(swatch) => {
            const primary = () => props.color.toLowerCase() === swatch.hex.toLowerCase();
            const secondary = () => props.secondary.toLowerCase() === swatch.hex.toLowerCase();
            return (
              <button
                type="button"
                class="swatch"
                classList={{ selected: primary(), 'secondary-selected': secondary() }}
                style={{ 'background-color': swatch.hex }}
                aria-label={`${swatch.name} ${swatch.hex.toUpperCase()}`}
                aria-pressed={primary()}
                title={`${swatch.name} · ${swatch.hex.toUpperCase()} — click for Color 1, right-click for Color 2`}
                onClick={() => props.onPick(swatch.hex)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  props.onSecondaryPick(swatch.hex);
                }}
              >
                <Show when={primary()}>
                  <Icon name="check" size={12} strokeWidth={2.6} class="swatch-check" />
                </Show>
              </button>
            );
          }}
        </For>
      </div>

      <label class="edit-colors" title="Edit Color 1">
        <input
          class="native-color-input"
          type="color"
          value={props.color}
          aria-label="Edit Color 1"
          onInput={(event) => props.onPick(event.currentTarget.value)}
        />
        <span class="sr-only">Edit colors</span>
      </label>

      <Show when={props.recent.length > 0}>
        <div class="recent-row">
          <span class="micro-label">Recent</span>
          <div class="recent-swatches" role="group" aria-label="Recently used colors">
            <For each={props.recent}>
              {(hex) => (
                <button
                  type="button"
                  class="swatch swatch-small"
                  classList={{
                    selected: props.color === hex,
                    'secondary-selected': props.secondary === hex,
                  }}
                  style={{ 'background-color': hex }}
                  aria-label={`Recent color ${hex.toUpperCase()}`}
                  aria-pressed={props.color === hex}
                  title={`${hex.toUpperCase()} — right-click for Color 2`}
                  onClick={() => props.onPick(hex)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    props.onSecondaryPick(hex);
                  }}
                />
              )}
            </For>
          </div>
        </div>
      </Show>
    </section>
  );
}
