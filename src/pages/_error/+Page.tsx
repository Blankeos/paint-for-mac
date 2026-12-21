import { Icon } from '@/components/icon';
import { Show } from 'solid-js';
import { usePageContext } from 'vike-solid/usePageContext';

export default function Page() {
  const { is404 } = usePageContext();
  return (
    <main class="error-page">
      <div class="error-card">
        <div class="error-brand">
          <span class="brand-mark" aria-hidden="true">
            <Icon name="brush" size={18} strokeWidth={2} />
          </span>
          <span class="error-brand-name">Paint for Mac</span>
        </div>
        <p class="eyebrow error-eyebrow">{is404 ? 'Error 404' : 'Something went wrong'}</p>
        <Show
          when={is404}
          fallback={
            <>
              <h1>Something went sideways</h1>
              <p class="error-copy">
                An unexpected error stopped the canvas from loading. Reloading usually clears it
                up — your exported files are safe.
              </p>
            </>
          }
        >
          <h1>This page isn&apos;t on the canvas</h1>
          <p class="error-copy">
            The page you were looking for doesn&apos;t exist. Check the address, or head back to
            the studio and keep painting.
          </p>
        </Show>
        <div class="error-actions">
          <Show
            when={is404}
            fallback={
              <>
                <button
                  type="button"
                  class="btn btn-primary"
                  onClick={() => window.location.reload()}
                >
                  Reload page
                </button>
                <a class="btn btn-soft" href="/">
                  Back to the studio
                </a>
              </>
            }
          >
            <a class="btn btn-primary" href="/">
              Back to the studio
            </a>
          </Show>
        </div>
        <p class="error-footnote">
          <Show
            when={is404}
            fallback={<span>If this keeps happening, reopen Paint for Mac and try again.</span>}
          >
            <span>
              Looking for shortcuts? Press <kbd>?</kbd> inside the studio for the full sheet.
            </span>
          </Show>
        </p>
      </div>
    </main>
  );
}
