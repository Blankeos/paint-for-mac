import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import {
  IMAGE_EXTENSIONS,
  copyPngToClipboard,
  documentTitleFor,
  ensurePngExtension,
  fileNameFromPath,
  imageExtension,
  imageFileFromClipboard,
  imageMimeForFileName,
  isImageFile,
  isMacPlatform,
  isSupportedImageName,
  isTauriRuntime,
  pickImageWithTauri,
  readImageFileWithTauri,
  readImageFromClipboard,
  savePngBlob,
  setNativeWindowTitle,
} from './io';

const calls: {
  open: unknown[];
  read: string[];
  save: unknown[];
  write: { path: string; bytes: Uint8Array }[];
} = { open: [], read: [], save: [], write: [] };
const windowTitles: string[] = [];
let titleError: Error | null = null;
let openResult: string | string[] | null = null;
let openError: Error | null = null;
let readResult: Uint8Array = new Uint8Array([137, 80, 78, 71]);
let readError: Error | null = null;
let saveResult: string | null = null;
let saveError: Error | null = null;
let writeError: Error | null = null;

mock.module('@tauri-apps/api/dialog', () => ({
  open: async (options: unknown) => {
    calls.open.push(options);
    if (openError) throw openError;
    return openResult;
  },
  save: async (options: unknown) => {
    calls.save.push(options);
    if (saveError) throw saveError;
    return saveResult;
  },
}));

mock.module('@tauri-apps/api/fs', () => ({
  readBinaryFile: async (path: string) => {
    calls.read.push(path);
    if (readError) throw readError;
    return readResult;
  },
  writeBinaryFile: async (path: string, bytes: Uint8Array) => {
    if (writeError) throw writeError;
    calls.write.push({ path, bytes: Uint8Array.from(bytes) });
  },
}));

mock.module('@tauri-apps/api/window', () => ({
  getCurrent: () => ({
    setTitle: async (title: string) => {
      if (titleError) throw titleError;
      windowTitles.push(title);
    },
  }),
}));

function resetCalls() {
  calls.open.length = 0;
  calls.read.length = 0;
  calls.save.length = 0;
  calls.write.length = 0;
  openResult = null;
  openError = null;
  readResult = new Uint8Array([137, 80, 78, 71]);
  readError = null;
  saveResult = null;
  saveError = null;
  writeError = null;
}

afterEach(() => {
  resetCalls();
});

describe('image filename helpers', () => {
  test('fileNameFromPath handles posix, windows and trailing separators', () => {
    expect(fileNameFromPath('/Users/carlo/Pictures/sketch.png')).toBe('sketch.png');
    expect(fileNameFromPath('C:\\Users\\carlo\\sketch.PNG')).toBe('sketch.PNG');
    expect(fileNameFromPath('/tmp/folder/')).toBe('folder');
    expect(fileNameFromPath('   ')).toBe('Imported image');
  });

  test('imageExtension and mime lookup are case-insensitive', () => {
    expect(imageExtension('photo.JPEG')).toBe('jpeg');
    expect(imageExtension('no-extension')).toBe('');
    expect(imageExtension('trailing.')).toBe('');
    expect(imageMimeForFileName('a.png')).toBe('image/png');
    expect(imageMimeForFileName('a.JPG')).toBe('image/jpeg');
    expect(imageMimeForFileName('a.jpeg')).toBe('image/jpeg');
    expect(imageMimeForFileName('a.webp')).toBe('image/webp');
    expect(imageMimeForFileName('a.gif')).toBe('image/gif');
    expect(imageMimeForFileName('a.bmp')).toBe('image/bmp');
    expect(imageMimeForFileName('a.svg')).toBe('image/svg+xml');
    expect(imageMimeForFileName('a.txt')).toBe('');
    expect(imageMimeForFileName('a.png.txt')).toBe('');
  });

  test('supported image names cover the dialog filter list', () => {
    for (const extension of IMAGE_EXTENSIONS) {
      expect(isSupportedImageName(`image.${extension}`)).toBe(true);
    }
    expect(isSupportedImageName('notes.txt')).toBe(false);
    expect(isSupportedImageName('archive.png.zip')).toBe(false);
  });

  test('isImageFile falls back to the extension when the MIME type is missing', () => {
    expect(isImageFile({ name: 'photo.jpg', type: '' })).toBe(true);
    expect(isImageFile({ name: 'clip', type: 'image/png' })).toBe(true);
    expect(isImageFile({ name: 'notes.txt', type: 'text/plain' })).toBe(false);
    expect(isImageFile({ name: '', type: '' })).toBe(false);
  });
});

describe('imageFileFromClipboard', () => {
  test('returns null without clipboard data', () => {
    expect(imageFileFromClipboard(null)).toBeNull();
  });

  test('prefers an image file item and skips non-image items', () => {
    const imageFile = { name: 'clip.png', type: 'image/png' } as File;
    const data = {
      items: [
        { kind: 'string', type: 'text/plain', getAsFile: () => null },
        { kind: 'file', type: 'application/pdf', getAsFile: () => ({ name: 'doc.pdf', type: 'application/pdf' }) },
        { kind: 'file', type: 'image/png', getAsFile: () => imageFile },
      ],
      files: [],
    } as unknown as DataTransfer;
    expect(imageFileFromClipboard(data)).toBe(imageFile);
  });

  test('falls back to dataTransfer.files, including images with an empty MIME type', () => {
    const imageFile = { name: 'photo.JPG', type: '' } as File;
    const data = {
      items: [],
      files: [{ name: 'notes.txt', type: 'text/plain' }, imageFile],
    } as unknown as DataTransfer;
    expect(imageFileFromClipboard(data)).toBe(imageFile);
  });

  test('returns null when the clipboard holds no image', () => {
    const data = {
      items: [],
      files: [{ name: 'notes.txt', type: 'text/plain' }],
    } as unknown as DataTransfer;
    expect(imageFileFromClipboard(data)).toBeNull();
  });
});

describe('platform detection', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

  function setNavigator(value: { platform?: string; userAgent?: string }) {
    Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
  }

  afterEach(() => {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as unknown as { window?: unknown }).window;
  });

  test('isMacPlatform recognizes Apple platforms only', () => {
    setNavigator({ platform: 'MacIntel' });
    expect(isMacPlatform()).toBe(true);
    setNavigator({ platform: '', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' });
    expect(isMacPlatform()).toBe(true);
    setNavigator({ platform: 'Win32', userAgent: 'Windows' });
    expect(isMacPlatform()).toBe(false);
    setNavigator({ platform: 'Linux x86_64', userAgent: 'X11; Linux' });
    expect(isMacPlatform()).toBe(false);
  });

  test('isTauriRuntime detects the Tauri globals and stays false in a plain browser', () => {
    delete (globalThis as unknown as { window?: unknown }).window;
    expect(isTauriRuntime()).toBe(false);
    (globalThis as unknown as { window: Record<string, unknown> }).window = {};
    expect(isTauriRuntime()).toBe(false);
    (globalThis as unknown as { window: Record<string, unknown> }).window = { __TAURI__: {} };
    expect(isTauriRuntime()).toBe(true);
    (globalThis as unknown as { window: Record<string, unknown> }).window = { __TAURI_IPC__: () => {} };
    expect(isTauriRuntime()).toBe(true);
  });
});

describe('Tauri image reading', () => {
  test('reads bytes from a path and infers the MIME type from the file name', async () => {
    readResult = new Uint8Array([1, 2, 3, 4]);
    const picked = await readImageFileWithTauri('/tmp/art/Sketch.SVG');
    expect(calls.read).toEqual(['/tmp/art/Sketch.SVG']);
    expect(picked.name).toBe('Sketch.SVG');
    expect(picked.blob.type).toBe('image/svg+xml');
    expect(new Uint8Array(await picked.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  test('leaves the MIME type empty for unknown extensions so the decoder can sniff bytes', async () => {
    const picked = await readImageFileWithTauri('/tmp/mystery.bin');
    expect(picked.name).toBe('mystery.bin');
    expect(picked.blob.type).toBe('');
    expect(picked.blob.size).toBe(4);
  });

  test('propagates read failures', async () => {
    readError = new Error('forbidden path');
    await expect(readImageFileWithTauri('/tmp/secret.png')).rejects.toThrow('forbidden path');
  });
});

describe('pickImageWithTauri', () => {
  test('opens a filtered single-file dialog and reads the chosen image', async () => {
    openResult = '/Users/carlo/Pictures/study.png';
    const picked = await pickImageWithTauri();
    expect(calls.open).toHaveLength(1);
    expect(calls.open[0]).toMatchObject({
      title: 'Open image',
      multiple: false,
      directory: false,
      filters: [{ name: 'Images', extensions: [...IMAGE_EXTENSIONS] }],
    });
    expect(calls.read).toEqual(['/Users/carlo/Pictures/study.png']);
    expect(picked?.name).toBe('study.png');
    expect(picked?.blob.type).toBe('image/png');
  });

  test('returns null and skips fs when the dialog is cancelled', async () => {
    openResult = null;
    expect(await pickImageWithTauri()).toBeNull();
    expect(calls.read).toHaveLength(0);
  });

  test('accepts the first entry when a dialog bridge returns a list', async () => {
    openResult = ['/tmp/first.webp', '/tmp/second.png'];
    const picked = await pickImageWithTauri();
    expect(calls.read).toEqual(['/tmp/first.webp']);
    expect(picked?.name).toBe('first.webp');
    expect(picked?.blob.type).toBe('image/webp');
  });

  test('propagates dialog and fs bridge errors for the caller to handle', async () => {
    openError = new Error('dialog bridge unavailable');
    await expect(pickImageWithTauri()).rejects.toThrow('dialog bridge unavailable');
    expect(calls.read).toHaveLength(0);

    resetCalls();
    openResult = '/tmp/blocked.png';
    readError = new Error('path not allowed');
    await expect(pickImageWithTauri()).rejects.toThrow('path not allowed');
  });
});

describe('document title sync', () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

  function setWindow(value: unknown) {
    Object.defineProperty(globalThis, 'window', { value, configurable: true, writable: true });
  }

  afterEach(() => {
    windowTitles.length = 0;
    titleError = null;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as unknown as { window?: unknown }).window;
  });

  test('formats clean and dirty titles', () => {
    expect(documentTitleFor('Untitled', false)).toBe('Untitled — Paint for Mac');
    expect(documentTitleFor('Untitled', true)).toBe('● Untitled — Paint for Mac');
    expect(documentTitleFor('  study  ', true)).toBe('● study — Paint for Mac');
    expect(documentTitleFor('', false)).toBe('Untitled — Paint for Mac');
  });

  test('sends only the latest title to the native window', async () => {
    setWindow({ __TAURI__: {} });
    const first = setNativeWindowTitle('● A — Paint for Mac');
    const second = setNativeWindowTitle('● B — Paint for Mac');
    await Promise.all([first, second]);
    expect(windowTitles).toEqual(['● B — Paint for Mac']);

    await setNativeWindowTitle('B — Paint for Mac');
    expect(windowTitles).toEqual(['● B — Paint for Mac', 'B — Paint for Mac']);
  });

  test('does nothing outside Tauri and swallows bridge failures', async () => {
    delete (globalThis as unknown as { window?: unknown }).window;
    await setNativeWindowTitle('Ignored');
    expect(windowTitles).toEqual([]);

    setWindow({ __TAURI__: {} });
    titleError = new Error('window not allowed');
    await expect(setNativeWindowTitle('● A — Paint for Mac')).resolves.toBeUndefined();

    titleError = null;
    await setNativeWindowTitle('A — Paint for Mac');
    expect(windowTitles).toEqual(['A — Paint for Mac']);
  });
});

describe('savePngBlob and native export', () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalSetTimeout = globalThis.setTimeout;
  const downloads: string[] = [];

  function setWindow(value: unknown) {
    Object.defineProperty(globalThis, 'window', { value, configurable: true, writable: true });
  }

  function stubDownloads() {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      writable: true,
      value: {
        createElement: () => ({
          style: {} as Record<string, string>,
          download: '',
          rel: '',
          href: '',
          click(this: { download: string }) {
            downloads.push(this.download);
          },
          remove() {},
        }),
        body: { appendChild() {} },
      },
    });
    URL.createObjectURL = () => 'blob:test';
    URL.revokeObjectURL = () => {};
    globalThis.setTimeout = ((callback: () => void) => {
      callback();
      return 0;
    }) as unknown as typeof setTimeout;
  }

  beforeEach(() => {
    downloads.length = 0;
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'document', originalDocument ?? { value: undefined, configurable: true });
    if (!originalDocument) delete (globalThis as unknown as { document?: unknown }).document;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as unknown as { window?: unknown }).window;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    globalThis.setTimeout = originalSetTimeout;
  });

  test('ensurePngExtension appends only when needed', () => {
    expect(ensurePngExtension('/tmp/art')).toBe('/tmp/art.png');
    expect(ensurePngExtension('/tmp/art.PNG')).toBe('/tmp/art.PNG');
    expect(ensurePngExtension('/tmp/art.png')).toBe('/tmp/art.png');
    expect(ensurePngExtension(' /tmp/art ')).toBe('/tmp/art.png');
    expect(ensurePngExtension('my.art.jpg')).toBe('my.art.jpg.png');
    expect(ensurePngExtension('')).toBe('');
  });

  test('writes the PNG through the native bridge and appends a missing extension', async () => {
    setWindow({ __TAURI__: {} });
    stubDownloads();
    saveResult = '/Users/carlo/Desktop/study';
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });

    const result = await savePngBlob(blob, 'Untitled.png');
    expect(result).toEqual({ saved: true, method: 'tauri', path: '/Users/carlo/Desktop/study.png' });
    expect(calls.save).toHaveLength(1);
    expect(calls.save[0]).toMatchObject({
      title: 'Export PNG',
      defaultPath: 'Untitled.png',
      filters: [{ name: 'PNG image', extensions: ['png'] }],
    });
    expect(calls.write).toHaveLength(1);
    expect(calls.write[0].path).toBe('/Users/carlo/Desktop/study.png');
    expect(Array.from(calls.write[0].bytes)).toEqual([1, 2, 3]);
    expect(downloads).toEqual([]);
  });

  test('keeps an existing .png extension regardless of case', async () => {
    setWindow({ __TAURI__: {} });
    saveResult = '/tmp/Already.PNG';
    const result = await savePngBlob(new Blob(['x']), 'x.png');
    expect(result.path).toBe('/tmp/Already.PNG');
    expect(calls.write[0].path).toBe('/tmp/Already.PNG');
  });

  test('reports a cancelled dialog without writing or downloading', async () => {
    setWindow({ __TAURI__: {} });
    stubDownloads();
    saveResult = null;
    const result = await savePngBlob(new Blob(['x']), 'x.png');
    expect(result).toEqual({ saved: false, method: 'cancelled' });
    expect(calls.write).toHaveLength(0);
    expect(downloads).toEqual([]);
  });

  test('falls back to a browser download when the save dialog bridge fails', async () => {
    setWindow({ __TAURI__: {} });
    stubDownloads();
    saveError = new Error('dialog bridge unavailable');
    const result = await savePngBlob(new Blob(['x']), 'sketch.png');
    expect(result).toEqual({
      saved: true,
      method: 'download',
      fallbackReason: 'dialog bridge unavailable',
    });
    expect(calls.write).toHaveLength(0);
    expect(downloads).toEqual(['sketch.png']);
  });

  test('falls back to a browser download when writing the file fails', async () => {
    setWindow({ __TAURI__: {} });
    stubDownloads();
    saveResult = '/protected/sketch';
    writeError = new Error('path is not allowed by the scope');
    const result = await savePngBlob(new Blob(['x']), 'sketch.png');
    expect(result).toEqual({
      saved: true,
      method: 'download',
      fallbackReason: 'path is not allowed by the scope',
    });
    expect(downloads).toEqual(['sketch.png']);
  });

  test('downloads directly in the browser without touching the Tauri bridge', async () => {
    stubDownloads();
    const result = await savePngBlob(new Blob(['x']), 'sketch.png');
    expect(result).toEqual({ saved: true, method: 'download' });
    expect(calls.save).toHaveLength(0);
    expect(calls.write).toHaveLength(0);
    expect(downloads).toEqual(['sketch.png']);
  });
});

describe('clipboard helpers', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalClipboardItem = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem');

  function setNavigator(value: unknown) {
    Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
  }

  function setClipboardItem(value: unknown) {
    if (value === undefined) {
      delete (globalThis as unknown as { ClipboardItem?: unknown }).ClipboardItem;
    } else {
      Object.defineProperty(globalThis, 'ClipboardItem', {
        value,
        configurable: true,
        writable: true,
      });
    }
  }

  afterEach(() => {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete (globalThis as unknown as { navigator?: unknown }).navigator;
    if (originalClipboardItem) {
      Object.defineProperty(globalThis, 'ClipboardItem', originalClipboardItem);
    } else {
      delete (globalThis as unknown as { ClipboardItem?: unknown }).ClipboardItem;
    }
  });

  test('copyPngToClipboard writes the blob as image/png', async () => {
    const written: Record<string, Blob>[] = [];
    class FakeClipboardItem {
      items: Record<string, Blob>;
      constructor(items: Record<string, Blob>) {
        this.items = items;
      }
    }
    setClipboardItem(FakeClipboardItem);
    setNavigator({
      clipboard: {
        write: async (items: FakeClipboardItem[]) => {
          written.push(items[0].items);
        },
      },
    });
    const blob = new Blob(['png'], { type: 'image/png' });
    await copyPngToClipboard(blob);
    expect(written).toHaveLength(1);
    expect(written[0]['image/png']).toBe(blob);
  });

  test('copyPngToClipboard fails clearly when clipboard writing is unavailable', async () => {
    setClipboardItem(undefined);
    setNavigator({ clipboard: {} });
    await expect(copyPngToClipboard(new Blob(['x']))).rejects.toThrow('not supported');
    setNavigator(undefined);
    await expect(copyPngToClipboard(new Blob(['x']))).rejects.toThrow('not supported');
  });

  test('readImageFromClipboard returns the first image type it finds', async () => {
    const png = new Blob(['png'], { type: 'image/png' });
    setNavigator({
      clipboard: {
        read: async () => [
          { types: ['text/plain'], getType: async () => new Blob(['text']) },
          { types: ['text/plain', 'image/png'], getType: async (type: string) => (type === 'image/png' ? png : new Blob(['text'])) },
        ],
      },
    });
    expect(await readImageFromClipboard()).toBe(png);
  });

  test('readImageFromClipboard returns null when the clipboard has no image', async () => {
    setNavigator({
      clipboard: {
        read: async () => [{ types: ['text/plain'], getType: async () => new Blob(['text']) }],
      },
    });
    expect(await readImageFromClipboard()).toBeNull();
  });

  test('readImageFromClipboard fails clearly when clipboard reading is unavailable', async () => {
    setNavigator({ clipboard: {} });
    await expect(readImageFromClipboard()).rejects.toThrow('not supported');
    setNavigator(undefined);
    await expect(readImageFromClipboard()).rejects.toThrow('not supported');
  });
});
