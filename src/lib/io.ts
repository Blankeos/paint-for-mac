export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return '__TAURI_IPC__' in w || '__TAURI__' in w;
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export type SaveResult = {
  saved: boolean;
  method: 'tauri' | 'download' | 'cancelled';
  path?: string;
  fallbackReason?: string;
};

/** Appends `.png` unless the chosen path already ends with it (case-insensitive). */
export function ensurePngExtension(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return trimmed;
  return /\.png$/i.test(trimmed) ? trimmed : `${trimmed}.png`;
}

/**
 * Saves a PNG. In the packaged Tauri app this opens a native save dialog and writes the file;
 * in a browser it triggers a normal file download.
 */
export async function savePngBlob(blob: Blob, filename: string): Promise<SaveResult> {
  if (isTauriRuntime()) {
    try {
      const [{ save }, { writeBinaryFile }] = await Promise.all([
        import('@tauri-apps/api/dialog'),
        import('@tauri-apps/api/fs'),
      ]);
      const path = await save({
        title: 'Export PNG',
        defaultPath: filename,
        filters: [{ name: 'PNG image', extensions: ['png'] }],
      });
      if (!path) return { saved: false, method: 'cancelled' };
      const finalPath = ensurePngExtension(path);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await writeBinaryFile(finalPath, bytes);
      return { saved: true, method: 'tauri', path: finalPath };
    } catch (error) {
      // If the native bridge is unavailable for any reason, a download is still a useful fallback.
      downloadBlob(blob, filename);
      return {
        saved: true,
        method: 'download',
        fallbackReason: error instanceof Error ? error.message : String(error),
      };
    }
  }

  downloadBlob(blob, filename);
  return { saved: true, method: 'download' };
}

export async function copyPngToClipboard(blob: Blob): Promise<void> {
  if (
    typeof navigator === 'undefined' ||
    typeof ClipboardItem === 'undefined' ||
    !navigator.clipboard?.write
  ) {
    throw new Error('Image clipboard writing is not supported in this browser');
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

export async function readImageFromClipboard(): Promise<Blob | null> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.read) {
    throw new Error('Image clipboard reading is not supported in this browser');
  }
  const items = await navigator.clipboard.read();
  for (const item of items) {
    const type = item.types.find((candidate) => candidate.startsWith('image/'));
    if (type) return await item.getType(type);
  }
  return null;
}

export function documentTitleFor(docName: string, dirty: boolean): string {
  const name = docName.trim() || 'Untitled';
  return dirty ? `● ${name} — Paint for Mac` : `${name} — Paint for Mac`;
}

let queuedWindowTitle: string | null = null;
let syncingWindowTitle = false;

/**
 * Mirrors the document title onto the native Tauri window. Calls are coalesced so rapid state
 * changes only send the latest title, and a missing/unpermitted window bridge is ignored.
 */
export async function setNativeWindowTitle(title: string): Promise<void> {
  if (!isTauriRuntime()) return;
  queuedWindowTitle = title;
  if (syncingWindowTitle) return;
  syncingWindowTitle = true;
  try {
    const { getCurrent } = await import('@tauri-apps/api/window');
    const appWindow = getCurrent();
    while (queuedWindowTitle !== null) {
      const next = queuedWindowTitle;
      queuedWindowTitle = null;
      await appWindow.setTitle(next);
    }
  } catch {
    queuedWindowTitle = null;
  } finally {
    syncingWindowTitle = false;
  }
}

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'] as const;

const IMAGE_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
};

export function fileNameFromPath(path: string): string {
  const trimmed = path.trim().replace(/[\\/]+$/, '');
  const base = trimmed.split(/[\\/]/).pop() ?? '';
  return base || 'Imported image';
}

export function imageExtension(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : '';
}

export function imageMimeForFileName(name: string): string {
  return IMAGE_MIME_TYPES[imageExtension(name)] ?? '';
}

export function isSupportedImageName(name: string): boolean {
  return imageExtension(name) in IMAGE_MIME_TYPES;
}

export function isImageFile(file: { name?: string; type?: string }): boolean {
  return Boolean(file.type?.startsWith('image/')) || isSupportedImageName(file.name ?? '');
}

export type PickedImage = { blob: Blob; name: string };

/**
 * Reads an image from an absolute path through the Tauri fs bridge. The path must already be
 * allowed by the dialog-open scope (Tauri grants this to files picked with `dialog.open`).
 */
export async function readImageFileWithTauri(path: string): Promise<PickedImage> {
  const { readBinaryFile } = await import('@tauri-apps/api/fs');
  const bytes = await readBinaryFile(path);
  const name = fileNameFromPath(path);
  return { blob: new Blob([bytes], { type: imageMimeForFileName(name) }), name };
}

/**
 * Opens the native image picker in the packaged Tauri app. Returns null when the dialog is
 * cancelled. Rejects when the bridge is unavailable so the caller can fall back or report it.
 */
export async function pickImageWithTauri(): Promise<PickedImage | null> {
  const { open } = await import('@tauri-apps/api/dialog');
  const selection = await open({
    title: 'Open image',
    multiple: false,
    directory: false,
    filters: [{ name: 'Images', extensions: [...IMAGE_EXTENSIONS] }],
  });
  const path = Array.isArray(selection) ? selection[0] : selection;
  if (!path) return null;
  return readImageFileWithTauri(path);
}

export function imageFileFromClipboard(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  for (const file of Array.from(data.files ?? [])) {
    if (isImageFile(file)) return file;
  }
  return null;
}
