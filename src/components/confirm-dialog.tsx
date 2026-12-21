import { setupDialog } from '@/components/dialog-a11y';
import { Icon } from '@/components/icon';
import { onCleanup, onMount } from 'solid-js';

type ConfirmDialogProps = {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog(props: ConfirmDialogProps) {
  let backdropRef: HTMLDivElement | undefined;
  let dialogRef: HTMLDivElement | undefined;
  let cancelRef: HTMLButtonElement | undefined;
  let dispose: (() => void) | undefined;

  onMount(() => {
    if (!backdropRef || !dialogRef) return;
    dispose = setupDialog(backdropRef, dialogRef, {
      initialFocus: () => cancelRef,
      onEscape: () => props.onCancel(),
    });
  });
  onCleanup(() => dispose?.());

  return (
    <div
      ref={backdropRef}
      class="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) props.onCancel();
      }}
    >
      <div
        ref={dialogRef}
        class="dialog confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
      >
        <div class="confirm-icon" aria-hidden="true">
          <Icon name="image" size={22} />
        </div>
        <h2 id="confirm-dialog-title">{props.title}</h2>
        <p id="confirm-dialog-message" class="confirm-message">
          {props.message}
        </p>
        <div class="dialog-actions">
          <button ref={cancelRef} type="button" class="btn btn-soft" onClick={props.onCancel}>
            {props.cancelLabel ?? 'Keep painting'}
          </button>
          <button type="button" class="btn btn-primary" onClick={props.onConfirm}>
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
