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
      const finalPath = /\.png$/i.test(path) ? path : `${path}.png`;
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
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new Error('Image clipboard writing is not supported in this browser');
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

export async function readImageFromClipboard(): Promise<Blob | null> {
  if (!navigator.clipboard?.read) {
    throw new Error('Image clipboard reading is not supported in this browser');
  }
  const items = await navigator.clipboard.read();
  for (const item of items) {
    const type = item.types.find((candidate) => candidate.startsWith('image/'));
    if (type) return await item.getType(type);
  }
  return null;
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
    if (file.type.startsWith('image/')) return file;
  }
  return null;
}
