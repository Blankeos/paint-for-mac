/**
 * Shared modal-dialog behavior: initial focus, focus trap, background inerting,
 * scroll lock, Escape handling, and focus restoration on close.
 */

type DialogSetupOptions = {
  /** Element focused when the dialog opens. Falls back to the first focusable element. */
  initialFocus?: () => HTMLElement | null | undefined;
  /** Select the text when initialFocus is a text input. */
  selectInitial?: boolean;
  /** Called when Escape is pressed inside the dialog. */
  onEscape: () => void;
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const IGNORED_SIBLINGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT']);

function focusableWithin(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => {
    if (element.hasAttribute('disabled') || element.getAttribute('aria-hidden') === 'true') return false;
    if (element.tabIndex < 0) return false;
    if (element.closest('[inert]')) return false;
    const style = window.getComputedStyle(element);
    if (style.visibility === 'hidden' || style.display === 'none') return false;
    return element.getClientRects().length > 0;
  });
}

type InertRecord = { element: HTMLElement; wasInert: boolean };

function inertSurroundings(backdrop: HTMLElement): InertRecord[] {
  const records: InertRecord[] = [];
  let current: HTMLElement | null = backdrop;
  while (current && current !== document.body && current.parentElement) {
    const parent: HTMLElement = current.parentElement;
    for (const sibling of Array.from(parent.children)) {
      if (sibling === current || !(sibling instanceof HTMLElement)) continue;
      if (IGNORED_SIBLINGS.has(sibling.tagName)) continue;
      records.push({ element: sibling, wasInert: sibling.inert });
      sibling.inert = true;
    }
    current = parent;
  }
  return records;
}

let scrollLocks = 0;

function lockDocumentScroll() {
  scrollLocks += 1;
  if (scrollLocks === 1) document.documentElement.classList.add('dialog-open');
}

function unlockDocumentScroll() {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) document.documentElement.classList.remove('dialog-open');
}

export function setupDialog(
  backdrop: HTMLElement,
  dialog: HTMLElement,
  options: DialogSetupOptions
): () => void {
  const active = document.activeElement;
  const previouslyFocused =
    active instanceof HTMLElement && active !== document.body && !dialog.contains(active) ? active : null;

  const inerted = inertSurroundings(backdrop);
  lockDocumentScroll();

  const focusables = () => focusableWithin(dialog);

  const focusInitial = () => {
    const requested = options.initialFocus?.();
    const target = requested ?? focusables()[0] ?? dialog;
    if (target === dialog && !dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    if (options.selectInitial && target instanceof HTMLInputElement) target.select();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      options.onEscape();
      return;
    }
    if (event.key !== 'Tab') return;

    const items = focusables();
    if (items.length === 0) {
      event.preventDefault();
      dialog.focus({ preventScroll: true });
      return;
    }

    const first = items[0];
    const last = items[items.length - 1];
    const current = document.activeElement;

    if (!(current instanceof HTMLElement) || !dialog.contains(current)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus({ preventScroll: true });
      return;
    }

    if (event.shiftKey && current === first) {
      event.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!event.shiftKey && current === last) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  };

  const onFocusIn = (event: FocusEvent) => {
    const target = event.target;
    if (target instanceof Node && !dialog.contains(target)) {
      (focusables()[0] ?? dialog).focus({ preventScroll: true });
    }
  };

  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('focusin', onFocusIn, true);
  focusInitial();

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('focusin', onFocusIn, true);
    for (const record of inerted.reverse()) record.element.inert = record.wasInert;
    unlockDocumentScroll();
    if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
  };
}

/** Let native button/input activation keys work when a global canvas shortcut also listens for them. */
export function stopSpaceOrEnter(event: KeyboardEvent) {
  if (event.key === ' ' || event.key === 'Enter' || event.code === 'Space') {
    event.stopPropagation();
  }
}
