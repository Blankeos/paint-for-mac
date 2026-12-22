import { For, Show, createSignal, onCleanup } from 'solid-js';
import { Icon } from '@/components/icon';
import type { SelectionInfo } from '@/lib/engine';
import {
  SCALE_HANDLES,
  angleFromPointer,
  moveTransform,
  normalizeAngle,
  radiansToDegrees,
  scaleTransform,
  snapAngle,
  transformBounds,
  type ScaleHandle,
  type Transform,
} from '@/lib/transform';
import type { Point } from '@/lib/paint';

type Props = {
  selection: SelectionInfo | null;
  zoom: number;
  panX: number;
  panY: number;
  onBegin: (duplicate?: boolean) => boolean;
  onPreview: (patch: Partial<Transform>) => void;
  onApply: () => void;
  onCancel: () => void;
};

type DragKind = 'move' | 'scale' | 'rotate';
type Drag = {
  kind: DragKind;
  start: Transform;
  startDoc: Point;
  handle?: ScaleHandle;
  pointerId: number;
  snapped?: boolean;
};

const HANDLE_POS: Record<ScaleHandle, { left: string; top: string }> = {
  nw: { left: '0%', top: '0%' },
  n: { left: '50%', top: '0%' },
  ne: { left: '100%', top: '0%' },
  e: { left: '100%', top: '50%' },
  se: { left: '100%', top: '100%' },
  s: { left: '50%', top: '100%' },
  sw: { left: '0%', top: '100%' },
  w: { left: '0%', top: '50%' },
};

const HANDLE_ANGLE: Record<ScaleHandle, number> = {
  e: 0,
  w: 0,
  ne: 45,
  sw: 45,
  n: 90,
  s: 90,
  nw: 135,
  se: 135,
};

function cursorForHandle(handle: ScaleHandle, angle: number): string {
  const deg = (HANDLE_ANGLE[handle] + radiansToDegrees(angle)) % 180;
  const norm = ((deg % 180) + 180) % 180;
  if (norm < 22.5 || norm >= 157.5) return 'ew-resize';
  if (norm < 67.5) return 'nesw-resize';
  if (norm < 112.5) return 'ns-resize';
  return 'nwse-resize';
}

const HANDLE_LABEL: Record<ScaleHandle, string> = {
  nw: 'top left corner',
  n: 'top edge',
  ne: 'top right corner',
  e: 'right edge',
  se: 'bottom right corner',
  s: 'bottom edge',
  sw: 'bottom left corner',
  w: 'left edge',
};

export function TransformOverlay(props: Props) {
  let root: HTMLDivElement | undefined;
  const [dragKind, setDragKind] = createSignal<DragKind | null>(null);
  const [snapped, setSnapped] = createSignal(false);
  let removeListeners: (() => void) | null = null;

  onCleanup(() => removeListeners?.());

  const toDoc = (event: PointerEvent): Point => {
    const rect = root?.getBoundingClientRect();
    const left = rect?.left ?? 0;
    const top = rect?.top ?? 0;
    return {
      x: (event.clientX - left - props.panX) / props.zoom,
      y: (event.clientY - top - props.panY) / props.zoom,
    };
  };

  const selectionTransform = (): Transform => {
    const s = props.selection!;
    return { cx: s.cx, cy: s.cy, width: s.width, height: s.height, angle: s.angle };
  };

  function startDrag(
    event: PointerEvent,
    kind: DragKind,
    options: { handle?: ScaleHandle; duplicate?: boolean } = {}
  ) {
    if (!props.selection) return;
    event.preventDefault();
    event.stopPropagation();
    const current = selectionTransform();
    const started = props.onBegin(options.duplicate === true);
    if (!started) return;
    const drag: Drag = {
      kind,
      start: current,
      startDoc: toDoc(event),
      handle: options.handle,
      pointerId: event.pointerId,
    };
    setDragKind(kind);
    setSnapped(false);

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== drag.pointerId) return;
      moveEvent.preventDefault();
      const p = toDoc(moveEvent);
      if (drag.kind === 'move') {
        props.onPreview(moveTransform(drag.start, p.x - drag.startDoc.x, p.y - drag.startDoc.y));
        return;
      }
      if (drag.kind === 'scale' && drag.handle) {
        const next = scaleTransform(drag.start, drag.handle, p, {
          proportional: !moveEvent.shiftKey,
        });
        props.onPreview({
          cx: next.cx,
          cy: next.cy,
          width: next.width,
          height: next.height,
        });
        return;
      }
      if (drag.kind === 'rotate') {
        const raw = angleFromPointer(drag.start, p);
        const useSnap = moveEvent.shiftKey;
        setSnapped(useSnap);
        props.onPreview({ angle: useSnap ? snapAngle(raw, 15) : raw });
      }
    };
    const finish = (finishEvent: PointerEvent) => {
      if (finishEvent.pointerId !== drag.pointerId) return;
      cleanup();
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      removeListeners = null;
      setDragKind(null);
      setSnapped(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    removeListeners = cleanup;
  }

  const handleKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      props.onApply();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      props.onCancel();
    }
  };

  const rotateByKey = (event: KeyboardEvent) => {
    if (!props.selection) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      handleKey(event);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const current = selectionTransform();
    const deltaDeg = (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 15 : 1);
    if (!props.onBegin(false)) return;
    props.onPreview({
      angle: normalizeAngle(current.angle + (deltaDeg * Math.PI) / 180),
    });
  };

  const hudText = () => {
    const s = props.selection;
    if (!s) return '';
    const kind = dragKind();
    if (kind === 'rotate') {
      const deg = Math.round(radiansToDegrees(s.angle));
      return `${deg > 0 ? '+' : ''}${deg}°${snapped() ? ' · snapped 15°' : ''}`;
    }
    if (kind === 'scale') {
      return `${Math.round(s.width * 10) / 10} × ${Math.round(s.height * 10) / 10} px`;
    }
    if (kind === 'move') {
      return `${Math.round(s.cx)}, ${Math.round(s.cy)} px`;
    }
    return '';
  };

  return (
    <div class="transform-overlay" ref={root} aria-label="Selection transform handles">
      <Show when={props.selection} keyed>
        {(selection) => (
          <>
            <div
              class="transform-box"
              classList={{
                'is-lifted': selection.lifted,
                'is-dragging': dragKind() !== null,
              }}
              style={{
                left: `${props.panX + selection.cx * props.zoom}px`,
                top: `${props.panY + selection.cy * props.zoom}px`,
                width: `${Math.max(1, selection.width * props.zoom)}px`,
                height: `${Math.max(1, selection.height * props.zoom)}px`,
                transform: `translate(-50%, -50%) rotate(${selection.angle}rad)`,
              }}
              onPointerDown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (event.button !== 0) return;
                startDrag(event, 'move', { duplicate: event.altKey });
              }}
              onDblClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                props.onApply();
              }}
              title="Drag to move · Alt-drag duplicates · double-click or Enter applies · Esc cancels"
            >
              <For each={SCALE_HANDLES}>
                {(handle) => (
                  <button
                    type="button"
                    class={`transform-handle handle-${handle}`}
                    style={{
                      left: HANDLE_POS[handle].left,
                      top: HANDLE_POS[handle].top,
                      cursor: cursorForHandle(handle, selection.angle),
                    }}
                    aria-label={`Resize ${HANDLE_LABEL[handle]} (drag; hold Shift for free resize)`}
                    title="Drag to resize · hold Shift for free resize"
                    onPointerDown={(event) => {
                      if (event.button !== 0) return;
                      event.currentTarget.focus({ preventScroll: true });
                      startDrag(event, 'scale', { handle });
                    }}
                    onKeyDown={handleKey}
                  />
                )}
              </For>

              <div class="rotate-stem" aria-hidden="true" />
              <button
                type="button"
                class="transform-handle rotate-handle"
                aria-label="Rotate selection (drag; hold Shift to snap to 15 degrees; arrow keys rotate)"
                title="Drag to rotate · Shift snaps 15° · Arrow keys rotate"
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.currentTarget.focus({ preventScroll: true });
                  startDrag(event, 'rotate');
                }}
                onKeyDown={rotateByKey}
              >
                <Icon name="rotate-cw" size={13} />
              </button>
            </div>

            <Show when={hudText()}>
              {(() => {
                const b = transformBounds(selection);
                return (
                  <div
                    class="transform-hud"
                    role="status"
                    aria-live="off"
                    style={{
                      left: `${props.panX + (b.x + b.w / 2) * props.zoom}px`,
                      top: `${props.panY + (b.y + b.h) * props.zoom + 16}px`,
                    }}
                  >
                    {hudText()}
                  </div>
                );
              })()}
            </Show>
          </>
        )}
      </Show>
    </div>
  );
}
