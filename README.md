# Paint for Mac

A focused classic Paint studio for your desktop. Paint for Mac is built with **SolidJS**, **Vike**, and **Tauri v1** — it runs as a native macOS app and as a static web app in the browser.

It opens with a ready-to-paint 800 × 600 canvas, a compact tool rail, the classic Paint palette, and no setup dialogs in the way.

![Paint for Mac showing the Windows 11 Paint ribbon with Fluent icons, color palette, canvas and Layers panel](docs/screenshot.png)

## Features

- **Paint tools** — Pencil, Brush, and Eraser with per-tool sizes (1–96 px), quick-size buttons, `[` / `]` size keys, live circular cursor preview, size preview card, and optional transparent backgrounds.
- **Shapes** — Line (Shift snaps to 45°), Rectangle, and Ellipse with Outline / Filled styles (Shift draws squares and circles). Live previews while dragging.
- **Text** — Click the canvas with the Text tool (`T`) to type multiline text inline. Pick Sans / Serif / Mono, a size from 10–120 px, and Bold / Italic in the inspector. Text previews live in the current color, works on white or transparent canvases, commits as one undo step with `⌘Enter`, clicking away, or switching tools, and cancels with `Esc`.
- **Flood fill** — Bucket fill with adjustable tolerance for anti-aliased edges.
- **Color 1 & Color 2** — Left-click a swatch for Color 1, right-click for Color 2, `X` swaps them. Left-drag paints with Color 1 and right-drag paints with Color 2 in any paint tool; the eyedropper picks either color the same way. Alt-click still picks Color 1 from any tool.
- **Layers** — Toggle the Layers pane from the ribbon (right side of the Colors group). Add (`+`), duplicate, merge down, delete (at least one layer stays), reorder up/down, rename (double-click a layer name or press `F2` while its row is focused), toggle visibility with the eye, and set per-layer opacity (live preview while dragging, committed as one undo step). Drawing, fill, text, selection and clear act on the active layer; the eyedropper samples the visible composite; resize transforms every layer; hiding or erasing an upper layer reveals the layers beneath. Export/Copy flatten visible layers. Layers live for the current session only (Paint only exports flattened PNGs; opening a new canvas or image starts fresh with a Background layer).
- **Selection & direct transform handles** — Rectangular marquee with a Figma/Photoshop-style transform box: 8 scale handles (corner handles keep proportions; hold `Shift` to resize freely), a rotation handle above the top edge (free rotation with live preview, `Shift` snaps to 15°, angle/size HUD, arrow keys on the focused handle rotate), drag inside to move, `Alt`-drag to duplicate, arrow keys nudge 1 px (`Shift`: 10 px), `Enter` / double-click / `⌘D` applies and `Esc` restores the original pixels. Pixels are resampled with nearest-neighbor for crisp pixel art on the active layer, transparent areas stay transparent, and each committed transform is one undo step. The marquee follows the transformed bounds.
- **Whole-image & selection operations** — The ribbon **Transform** group (and Select options) offers Rotate 90° left/right, Flip horizontal/vertical, Crop to selection (`⌘⇧X`) and Free Transform (`Shift+T`). With an active selection they act on the selected pixels; with no selection they act on the whole image across every layer (rotation/crop resize the canvas and preserve layers, visibility and opacity).
- **Undo / redo** — Snapshot history with a byte budget, toolbar buttons and shortcuts, correct disabled states, and dimension-aware undo for canvas resizes. Dirty state reflects whether you are back at the last clean snapshot.
- **Clipboard** — Copy the selection (or the whole canvas) as a PNG, cut selections, and paste images as a new canvas via the Paste button or native paste. Unsupported browser clipboard APIs fail with a helpful message instead of doing nothing.
- **Open / import** — Open PNG, JPG, WebP, GIF, BMP, or SVG files through the native Open image dialog in the desktop app, the browser file picker on the web, or drag-and-drop. Large images are scaled down to fit the canvas limits.
- **Export PNG** — Flattened PNG of the exact canvas dimensions. In the Tauri app it opens a native save dialog and writes the file; in the browser it downloads the file. The footer shows the real encoded PNG size of the current document.
- **Native macOS shell** — The desktop app has its own menu bar instead of the default Tauri menu: the **Paint for Mac** app menu, plus **File** (New Canvas, Open Image…, Export PNG…, Close Window), **Edit** (Undo, Redo, Cut, Copy, Paste, Select All, Clear Canvas), **View** (Zoom In, Zoom Out, Actual Size, Fit to Window, Enter Full Screen), and **Window** (Minimize, Zoom), all wired to the editor actions and shortcuts.
- **Document title and dirty state** — The window (and browser tab) title tracks the document: `Untitled — Paint for Mac`, prefixed with `●` when there are unsaved changes.
- **Canvas resizing** — Resize through a dialog with presets, a 3 × 3 anchor grid that preserves artwork, and validation. New canvases can start white or transparent. Resizing is undoable.
- **View controls** — Zoom buttons and shortcuts, Fit to window, 100%, zoom at the pointer, scroll/trackpad panning, Space + drag panning, and Pan tool / middle-mouse pan.
- **Keyboard-first workflow** — Every tool, file action, and view action has a shortcut (including size steppers, color swap and theme); press `?` or click **Shortcuts** in the status bar for the full cheat sheet. All controls have tooltips, `aria-label`s, pressed states, and visible focus rings.
- **Windows 11 Paint layout** — Fluent-style ribbon with grouped Clipboard / Image / Tools / Brushes / Shapes / Colors sections, circular color wells and the classic 10 × 2 round Paint palette plus an Edit Color wheel, File / Edit / View menus and quick save/undo/redo row, contextual tool-options bar, centered canvas with soft shadow, and a bottom status bar with image info and zoom controls. Light and dark mode (`Shift+D` or the title-bar moon/sun button; follows the system on first run and persists). Bundled Selawik (Segoe-like) typography, checkered transparency; secondary color and theme persist locally.

## Keyboard shortcuts

On macOS use `⌘`; on Windows/Linux use `Ctrl`.

| Action | Shortcut |
| --- | --- |
| Select / Pan / Pencil / Brush / Eraser | `V` / `H` / `P` / `B` / `E` |
| Line / Rectangle / Ellipse / Fill / Eyedropper / Text | `L` / `R` / `O` / `G` / `I` / `T` |
| Undo / Redo | `⌘Z` / `⇧⌘Z` (or `⌘Y`) |
| Copy image or selection / Cut selection / Paste image | `⌘C` / `⌘X` / `⌘V` |
| Select all / Apply selection or transform / Cancel selection or transform | `⌘A` / `Enter` / `Esc` |
| Move selection / duplicate while dragging | Drag inside / `Alt` + drag |
| Scale selection (corner keeps ratio) / free resize | Drag handle / `Shift` + drag handle |
| Rotate selection around center / snap to 15° | Drag top handle / `Shift` + drag top handle |
| Rotate focused rotate handle by 1° / 15° | `←` `→` / `Shift` + `←` `→` |
| Nudge selection 1 px / 10 px | Arrow keys / `Shift` + arrow keys |
| Apply transform | `Enter`, double-click, or `⌘D` |
| Free transform active layer or selection | `Shift` + `T` |
| Crop to selection | `⌘⇧X` |
| Rotate 90° / flip / crop | Ribbon **Transform** group or Select options |
| Commit text / Cancel text | `⌘Enter` / `Esc` (or click away) |
| New line while typing text | `Enter` |
| Clear selected pixels | `Delete` or `Backspace` |
| New canvas / Open image / Export PNG | `⌘N` / `⌘O` / `⌘S` |
| Zoom in / Zoom out / Fit / 100% | `⌘+` / `⌘−` / `⌘0` / `⌘1` |
| Pan with any tool | Hold `Space` + drag, or scroll |
| Zoom at pointer | `⌘` + scroll |
| Rename focused layer / navigate layer rows | `F2` / `↑` `↓` |
| Rename layer with the mouse | Double-click the layer name |
| Pick color quickly | `Alt` + click |
| Snap lines and shapes | Hold `Shift` while dragging |
| Toggle light / dark mode | `Shift` + `D` |
| Swap Color 1 / Color 2 | `X` |
| Decrease / increase brush size | `[` / `]` |
| Draw / pick / fill with Color 2 | Right-click + drag / right-click / right-click |
| Zoom in / out without modifier | `+` / `−` |
| Shortcut cheat sheet | `?` |

## Development

Requires [Bun](https://bun.sh) (tested with Bun 1.4) and, for the desktop app, Rust + the [Tauri v1 prerequisites](https://tauri.app/v1/guides/getting-started/prerequisites) for macOS.

```bash
bun install
bun run dev        # Vite dev server at http://localhost:1420
bun run typecheck  # TypeScript, strict mode
bun test           # unit tests for drawing, text, fill, resize, history and I/O
bun run check      # typecheck + unit tests
bun run build      # static production build in dist/client
bun run serve      # preview the production build
```

### Desktop app (Tauri)

```bash
bun run tauri dev
bun run tauri build --bundles app   # build the .app bundle only
bun run tauri build                 # build the .app and a .dmg installer
```

`bun run tauri build --bundles app` produces `src-tauri/target/release/bundle/macos/Paint for Mac.app`, and `bun run preview-mac` opens it. The full `bun run tauri build` additionally builds a `.dmg` installer; on macOS that DMG step drives Finder through AppleScript, which can time out in headless or non-interactive sessions (SSH, CI, background shells). Use `--bundles app` when you only need the app.

The Tauri window is titled **Paint for Mac** (`1220 × 820`, minimum `960 × 640`, light theme). At runtime the window title mirrors the document name and dirty indicator (`Untitled — Paint for Mac`, `● Untitled — Paint for Mac` after an edit) through `window.setTitle`. Opening an image uses the native `dialog.open` picker and reads the chosen file with `fs.readFile`; exporting uses `dialog.save` and writes the PNG with `fs.writeFile`. Everything else in the Tauri allowlist is turned off:

| Allowlist | Permissions |
| --- | --- |
| `dialog` | `open`, `save` |
| `fs` | `readFile`, `writeFile` (files chosen in the dialogs only; base `scope` is empty) |
| `window` | `setTitle` |

The menu bar is built in `src-tauri/src/main.rs` and forwards app-specific menu actions to the editor over the `paint://menu` event. Edit → Paste stays a native menu item so WKWebView delivers a real paste event (with image data) to the page. Native HTML5 drag-and-drop is enabled by disabling Tauri's file-drop interception.

> GitHub Actions verifies the web build (typecheck, unit tests, production build). The native `.app` bundle is built and checked locally on macOS with `cargo check` and `bun run tauri build --bundles app`.

## Project structure

```text
src/
  lib/
    paint.ts         Pure helpers: colors, validation, shape constraints, text layout, resize placement, flood fill
    history.ts       Byte-budgeted undo/redo snapshot stack
    engine.ts        Canvas 2D engine: rendering, tools, text preview/commit, selection/transform, zoom/pan, image I/O
    transform.ts     Pure transform math: handle scaling, rotation, hit-testing, nearest-neighbor pixel ops
    tools.ts         Tool metadata, palette, defaults
    io.ts            Clipboard, download, Tauri save bridge, platform helpers
    prefs.ts         Local preference persistence (color and recent swatches)
    *.test.ts        Unit tests for pure logic, tools, prefs, I/O, and the engine (fake-canvas harness)
  components/        Tool rail, color panel, tool options, transform overlay handles/HUD, ribbon, layers, dialogs
  pages/index/       Paint studio page and Vike wiring
  pages/_error/      Friendly 404/error page
  styles/App.css     Design tokens and all component styling
src-tauri/           Tauri v1 shell, native menu bar, allowlist, icons and bundle metadata
public/favicon.svg   App favicon
docs/screenshot.png  App screenshot used in this README
.github/workflows/   GitHub Actions CI workflow
```

## Testing and CI

`bun run check` runs the strict TypeScript typecheck (`tsc --noEmit`) followed by the unit test suite (`bun test`), which covers canvas drawing, shapes, text layout and rasterization, flood fill, selection, resize, undo history, preferences, and I/O helpers against a fake-canvas harness. `bun run build` produces the production site.

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs on every push to `main` and on pull requests, on Ubuntu with Bun 1.4.4:

1. `bun install --frozen-lockfile`
2. `bun run check` (typecheck + tests)
3. `bun run build`

The Rust side is checked with `cargo check --manifest-path src-tauri/Cargo.toml` and packaged locally with `bun run tauri build --bundles app`.

## Canvas limits

- Minimum side: 16 px; maximum side: 3000 px.
- Maximum area: 6 megapixels (for example 3000 × 2000).
- Imported images larger than the limits are scaled down proportionally.
- Undo history keeps up to ~80 MB of snapshots and always retains at least one undo step.

## Known limitations

- Selection is rectangular and operates on the active layer (clear/delete leaves the paper or lower layers showing). Transforms resample with nearest-neighbor only (no smooth interpolation option), so strong rotations look pixel-stepped by design. Pixels moved/scaled outside the canvas are clipped when applied. There are no free-form/lasso selections or layer blend modes/clipping masks yet. Layers are session-only (opening a new canvas or image resets to a single Background layer).
- Text is rasterized onto the canvas when committed, as one undoable edit. One text box is active at a time, lines do not auto-wrap (press `Enter`), and committed text cannot be re-edited in place — undo removes the commit and you can type it again. Font choices use system stacks (Sans, Serif, Mono), so exact glyphs vary slightly by platform.
- Touch pinch-zoom is not implemented; zoom at pointer uses trackpad pinch/`⌘` + scroll, and desktop scroll pans.
- Browser clipboard *reading* requires a secure context and user permission. Where it is blocked, use the native paste shortcut (`⌘V` / `Ctrl+V`) or Paste image via keyboard, which reads the image from the paste event.
- Native browser shortcuts like `⌘N` can be reserved by the browser; use the New canvas button there. In the Tauri app the shortcut is handled directly.

## License

MIT

### Icons

Toolbar, ribbon, dialog, status-bar and Layers icons are **Microsoft Fluent UI System Icons** (24px regular), MIT licensed, bundled locally from an Iconify snapshot in `src/components/fluent-icons.ts`. Regenerate with `bun scripts/fetch-fluent-icons.mjs`. Transform icons (`rotate-cw`, `rotate-ccw`, `flip-horizontal`, `flip-vertical`, `crop`, `move`) come from the same Fluent 24px regular family.
