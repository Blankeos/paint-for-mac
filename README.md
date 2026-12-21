# Paint for Mac

A tiny, joyful paint studio for your desktop. Paint for Mac is a focused bitmap editor built with **SolidJS**, **Vike**, and **Tauri v1** — it runs as a native macOS app and as a static web app in the browser.

It opens with a ready-to-paint 800 × 600 canvas, a compact tool rail, a curated palette, and no setup dialogs in the way.

![Paint for Mac with a painted landscape, the inline Text tool active, and the text inspector on the right](docs/screenshot.png)

## Features

- **Paint tools** — Pencil, Brush, and Eraser with per-tool sizes (1–96 px), live circular cursor preview, size preview card, and optional transparent backgrounds.
- **Shapes** — Line (Shift snaps to 45°), Rectangle, and Ellipse with Outline / Filled styles (Shift draws squares and circles). Live previews while dragging.
- **Text** — Click the canvas with the Text tool (`T`) to type multiline text inline. Pick Sans / Serif / Mono, a size from 10–120 px, and Bold / Italic in the inspector. Text previews live in the current color, works on white or transparent canvases, commits as one undo step with `⌘Enter`, clicking away, or switching tools, and cancels with `Esc`.
- **Flood fill** — Bucket fill with adjustable tolerance for anti-aliased edges.
- **Eyedropper** — Pick any painted pixel, or Alt-click from any paint tool without switching.
- **Selection** — Rectangular marquee; drag inside to move pixels, apply with Enter, cancel with Esc, clear with Delete/Backspace, Select All, Cut and Copy. The inspector shows contextual selection actions.
- **Undo / redo** — Snapshot history with a byte budget, toolbar buttons and shortcuts, correct disabled states, and dimension-aware undo for canvas resizes. Dirty state reflects whether you are back at the last clean snapshot.
- **Clipboard** — Copy the selection (or the whole canvas) as a PNG, cut selections, and paste images as a new canvas via the Paste button or native paste. Unsupported browser clipboard APIs fail with a helpful message instead of doing nothing.
- **Open / import** — Open PNG, JPG, WebP, GIF, BMP, or SVG files through the file picker or drag-and-drop. Large images are scaled down to fit the canvas limits.
- **Export PNG** — Flattened PNG of the exact canvas dimensions. In the Tauri app it opens a native save dialog and writes the file; in the browser it downloads the file. The footer shows the real encoded PNG size of the current document.
- **Canvas resizing** — Resize through a dialog with presets, a 3 × 3 anchor grid that preserves artwork, and validation. New canvases can start white or transparent. Resizing is undoable.
- **View controls** — Zoom buttons and shortcuts, Fit to window, 100%, zoom at the pointer, scroll/trackpad panning, Space + drag panning, and Pan tool / middle-mouse pan.
- **Keyboard-first workflow** — Every tool, file action, and view action has a shortcut; press `?` or click **Shortcuts** in the status bar for the full cheat sheet. All controls have tooltips, `aria-label`s, pressed states, and visible focus rings.
- **Crafted, quiet UI** — Warm paper-and-ink palette, persimmon accent, canvas on a dotted drafting desk, checkered transparent canvas, reduced-motion support, and layouts tested from 1024 px to 1440 px desktop widths. Recent colors persist locally.

## Keyboard shortcuts

On macOS use `⌘`; on Windows/Linux use `Ctrl`.

| Action | Shortcut |
| --- | --- |
| Select / Pan / Pencil / Brush / Eraser | `V` / `H` / `P` / `B` / `E` |
| Line / Rectangle / Ellipse / Fill / Eyedropper / Text | `L` / `R` / `O` / `G` / `I` / `T` |
| Undo / Redo | `⌘Z` / `⇧⌘Z` (or `⌘Y`) |
| Copy image or selection / Cut selection / Paste image | `⌘C` / `⌘X` / `⌘V` |
| Select all / Apply selection / Cancel selection | `⌘A` / `Enter` / `Esc` |
| Commit text / Cancel text | `⌘Enter` / `Esc` (or click away) |
| New line while typing text | `Enter` |
| Clear selected pixels | `Delete` or `Backspace` |
| New canvas / Open image / Export PNG | `⌘N` / `⌘O` / `⌘S` |
| Zoom in / Zoom out / Fit / 100% | `⌘+` / `⌘−` / `⌘0` / `⌘1` |
| Pan with any tool | Hold `Space` + drag, or scroll |
| Zoom at pointer | `⌘` + scroll |
| Pick color quickly | `Alt` + click |
| Snap lines and shapes | Hold `Shift` while dragging |
| Shortcut cheat sheet | `?` |

## Development

Requires [Bun](https://bun.sh) (tested with Bun 1.4) and, for the desktop app, Rust + the [Tauri v1 prerequisites](https://tauri.app/v1/guides/getting-started/prerequisites) for macOS.

```bash
bun install
bun run dev        # Vite dev server at http://localhost:1420
bun run typecheck  # TypeScript, strict mode
bun test           # unit tests for drawing, fill, resize and history logic
bun run build      # static production build in dist/client
bun run serve      # preview the production build
```

### Desktop app (Tauri)

```bash
bun run tauri dev
bun run tauri build
```

`bun run tauri build` produces `src-tauri/target/release/bundle/macos/Paint for Mac.app` and a `.dmg` installer. `bun run preview-mac` opens the built app.

The Tauri window is titled **Paint for Mac** (`1220 × 820`, minimum `960 × 640`). Export uses the native save dialog via the Tauri `dialog.save` allowlist and writes the PNG with `fs.writeBinaryFile`. Native HTML5 drag-and-drop is enabled by disabling Tauri's file-drop interception.

> The web build is the primary verified target; if the native packaging toolchain is unavailable on your machine, the browser build remains fully functional.

## Project structure

```text
src/
  lib/
    paint.ts         Pure helpers: colors, validation, shape constraints, text layout, resize placement, flood fill
    history.ts       Byte-budgeted undo/redo snapshot stack
    engine.ts        Canvas 2D engine: rendering, tools, text preview/commit, selection, zoom/pan, image I/O
    tools.ts         Tool metadata, palette, defaults
    io.ts            Clipboard, download, Tauri save bridge, platform helpers
    prefs.ts         Local preference persistence (color and recent swatches)
    *.test.ts        Unit tests for pure logic, tools, prefs, I/O, and the engine (fake-canvas harness)
  components/        Tool rail, color panel, tool options (including text font/size/style), canvas/resize dialog, shortcuts, confirm
  pages/index/       Paint studio page and Vike wiring
  pages/_error/      Friendly 404/error page
  styles/App.css     Design tokens and all component styling
src-tauri/           Tauri v1 shell, custom app icon, allowlist and bundle metadata
public/favicon.svg   App favicon
```

## Canvas limits

- Minimum side: 16 px; maximum side: 3000 px.
- Maximum area: 6 megapixels (for example 3000 × 2000).
- Imported images larger than the limits are scaled down proportionally.
- Undo history keeps up to ~80 MB of snapshots and always retains at least one undo step.

## Known limitations

- Selection is rectangular and moves pixels directly on the single bitmap layer (leaving the document background behind, as in classic Paint). There are no layers or free-form/lasso selections.
- Text is rasterized onto the canvas when committed, as one undoable edit. One text box is active at a time, lines do not auto-wrap (press `Enter`), and committed text cannot be re-edited in place — undo removes the commit and you can type it again. Font choices use system stacks (Sans, Serif, Mono), so exact glyphs vary slightly by platform.
- Touch pinch-zoom is not implemented; zoom at pointer uses trackpad pinch/`⌘` + scroll, and desktop scroll pans.
- Browser clipboard *reading* requires a secure context and user permission. Where it is blocked, use the native paste shortcut (`⌘V` / `Ctrl+V`) or Paste image via keyboard, which reads the image from the paste event.
- Native browser shortcuts like `⌘N` can be reserved by the browser; use the New canvas button there. In the Tauri app the shortcut is handled directly.

## License

MIT
