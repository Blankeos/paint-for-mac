/**
 * Keep Space/Enter activation local when a button or link has focus, so global
 * canvas shortcuts (pan with Space, apply selection with Enter) do not swallow it.
 */
export function containActivationKey(event: KeyboardEvent) {
  if (event.key !== ' ' && event.key !== 'Enter' && event.code !== 'Space') return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest('button, a[href], [role="button"], [role="radio"], [role="tab"]')) {
    event.stopPropagation();
  }
}
