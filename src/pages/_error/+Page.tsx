import { Icon } from '@/components/icon';
import { Show } from 'solid-js';
import { usePageContext } from 'vike-solid/usePageContext';

export default function Page() {
  const { is404 } = usePageContext();
  return (
    <div class="error-page">
      <div class="error-card">
        <span class="brand-mark" aria-hidden="true">
          <Icon name="brush" size={20} strokeWidth={2} />
        </span>
        <Show
          when={is404}
          fallback={
            <>
              <h1>Something went sideways</h1>
              <p>An unexpected error stopped the canvas from loading.</p>
            </>
          }
        >
          <h1>This page isn&apos;t on the canvas</h1>
          <p>The page you were looking for doesn&apos;t exist.</p>
        </Show>
        <a class="btn btn-primary" href="/">
          Back to Paint
        </a>
      </div>
    </div>
  );
}
