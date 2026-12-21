import { Icon } from '@/components/icon';
import { containActivationKey } from '@/components/keyboard';
import { isLightColor, normalizeHex } from '@/lib/paint';
import { PALETTE, paletteNameFor } from '@/lib/tools';
import { For, Show, createEffect, createSignal } from 'solid-js';

type ColorPanelProps = {
  color: string;
  recent: string[];
  onPick: (hex: string) => void;
};

export function ColorPanel(props: ColorPanelProps) {
  const [draft, setDraft] = createSignal(props.color.slice(1).toUpperCase());
  const [error, setError] = createSignal<string | null>(null);

  createEffect(() => {
    setDraft(props.color.slice(1).toUpperCase());
    setError(null);
  });

  const colorName = () => paletteNameFor(props.color) ?? 'Custom color';

  function commitDraft() {
    const normalized = normalizeHex(draft());
    if (!normalized) {
      setError('Enter a hex color like D9532B.');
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
      class="panel-section"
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
        <label
          class="current-swatch"
          style={{ 'background-color': props.color }}
          title="Open the system color picker"
        >
          <input
            class="native-color-input"
            type="color"
            value={props.color}
            aria-label="Open system color picker"
            onInput={(event) => props.onPick(event.currentTarget.value)}
          />
          <Icon
            name="eyedropper"
            size={18}
            class={isLightColor(props.color) ? 'swatch-icon dark' : 'swatch-icon'}
          />
        </label>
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
            aria-label="Hex color"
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

      <div class="swatch-grid" role="group" aria-label="Color palette">
        <For each={PALETTE}>
          {(swatch) => {
            const selected = () => props.color === swatch.hex;
            return (
              <button
                type="button"
                class="swatch"
                classList={{ selected: selected() }}
                style={{ 'background-color': swatch.hex }}
                aria-label={`${swatch.name} ${swatch.hex.toUpperCase()}`}
                aria-pressed={selected()}
                title={`${swatch.name} · ${swatch.hex.toUpperCase()}`}
                onClick={() => props.onPick(swatch.hex)}
              >
                <Show when={selected()}>
                  <Icon
                    name="check"
                    size={13}
                    strokeWidth={2.6}
                    class={isLightColor(swatch.hex) ? 'swatch-check dark' : 'swatch-check'}
                  />
                </Show>
              </button>
            );
          }}
        </For>
      </div>

      <Show when={props.recent.length > 0}>
        <div class="recent-row">
          <span class="micro-label">Recent</span>
          <div class="recent-swatches" role="group" aria-label="Recently used colors">
            <For each={props.recent}>
              {(hex) => (
                <button
                  type="button"
                  class="swatch swatch-small"
                  classList={{ selected: props.color === hex }}
                  style={{ 'background-color': hex }}
                  aria-label={`Recent color ${hex.toUpperCase()}`}
                  aria-pressed={props.color === hex}
                  title={hex.toUpperCase()}
                  onClick={() => props.onPick(hex)}
                />
              )}
            </For>
          </div>
        </div>
      </Show>
    </section>
  );
}
