<p align="center">
  <img src="public/icons/icon.svg" width="64" alt="Blue Editor">
</p>

<h1 align="center">Blue Editor</h1>

<p align="center">
  A fast, local Markdown editor for WYSIWYG writing and publishing<br>
  Chromium Desktop PWA (Chrome / Edge) · ProseMirror · Offline ready (~2 MB precache)
</p>

<p align="center">
  <a href="https://github.com/betterblueblue/blue-editor/releases/latest"><img src="https://img.shields.io/github/v/release/betterblueblue/blue-editor?style=flat-square&label=Latest%20Release&color=2f5bd6" alt="Latest Release"></a>
  <img src="https://img.shields.io/badge/PWA-Chrome%20%7C%20Edge%20Desktop-2f5bd6?style=flat-square" alt="Chrome and Edge Desktop PWA">
  <img src="https://img.shields.io/github/license/betterblueblue/blue-editor?style=flat-square&color=2f5bd6" alt="MIT License">
</p>

<div align="center">

[简体中文](README.md) · English

</div>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#usage-and-installation">Install</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#development-and-build">Development</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

![Blue Editor v1.3.0 demo: the Open-Book page layout, switching between six redrawn themes, typography overlays, and WYSIWYG writing](docs/screenshots/demo.gif)

## Features

Blue Editor is a local Markdown PWA built for desktop Chromium browsers (Chrome / Edge). It uses the File System Access API to open and edit local folders directly—no account, no cloud uploads, ~2 MB offline precache, and one-click installation as a standalone desktop window that works offline.

### Two writing modes

In a music player, you browse playlists and organize your library in one view. When you just want to listen, you switch to a view of the record spinning on a turntable. The song keeps playing. Blue Editor borrows that idea: the tools you need to sort through your notes can step aside once you get writing.

**The everyday workspace** is your playlist view. A compact toolbar keeps common actions handy. A single row at the top of the sidebar gives you access to a nested file tree, workspace search, and a collapsible outline. Look up a note as you write, or jump between sections as you rework a long draft.

Open writing preferences in the bottom right to adjust line spacing, choose a text width (Compact, Medium, or Wide), and toggle focus and typewriter modes independently. Press `Ctrl+\` to view the document and Markdown source side by side. Both panes scroll together. Drag the divider to give the left pane 28–72% of the space, or double-click to return to a 50/50 split.

Press `F11` to enter **immersive mode**, the editor’s version of the turntable view. The sidebar folds away and the page glides to the center. The line you’re typing stays at the same height on screen, so you can keep writing. Switching either way preserves your text width and split ratio and leaves focus mode alone.

On wide screens, choose Morning Mist (晨雾) or Writing Desk (书案) for the margins. As you scroll, only the text moves. The scrollbar hides automatically when you stop. Wide tables and long lines of code expand into the margins. Dark themes add a soft, steady glow beneath the top bar.

### Look back without losing your place

- **Document outline**: Press `Ctrl+J` (`Cmd+J` on macOS) in any mode, or click **大纲目录** at the top left in immersive mode. Click a heading to jump to it. Notes without headings show the opening words of each paragraph instead. Use `↑` and `↓` to select, `Enter` to jump, or `Esc` to close.

### Six themes inspired by the Chinese study

The light themes are Porcelain (青瓷), Cinnabar (笺纸), and Gazette (刊物). The dark themes range from cool to warm: Midnight (深靛) uses deep blues, Basalt (玄石) a neutral matte charcoal, and Pine Ink (松烟) a warm tea-brown ink with amber accents inspired by pine resin. Hover over the palette in the bottom bar to preview a theme, or follow the system appearance.

### From draft to publication

- **Local history**: Blue Editor saves drafts automatically, keeps up to 50 snapshots, and watches for changes made by other apps. Compare edits line by line before restoring a version.
- **WYSIWYG editing**: Type `/` to insert a block, select text to add a link, or paste and insert local images directly into the current workspace. Preview equations live with KaTeX and read code with syntax highlighting. Fix Chinese punctuation and spacing in one click, then undo the entire pass with `Ctrl+Z`.
- **Publish across platforms**: Check the layout in a 375 px mobile preview, then copy formatted text for WeChat Official Accounts, Zhihu, or Juejin in one click. The WeChat format turns external links into footnotes. Turn a selection into a 2× PNG quote card for Xiaohongshu or WeChat Moments.
- **Export**: Save as Word (`.docx`), single-file HTML, or a Markdown copy (`.md`), or export to PDF through the browser print dialog (`window.print()`, uncheck headers and footers for a clean page). No Office or Pandoc required.

## Screenshots

<table>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/hero-editor.png" alt="Porcelain · Open-Book page with an article header and a single-layer titlebar"><br><sub>Porcelain · Open-Book page with an article header and a single-layer titlebar</sub></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/themes-gallery.png" alt="Six redesigned themes · Porcelain / Cinnabar / Gazette / Midnight / Basalt / Pine Ink with capsule switches in Settings"><br><sub>Six redesigned themes · Porcelain / Cinnabar / Gazette / Midnight / Basalt / Pine Ink with capsule switches in Settings</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/dark-split.png" alt="Midnight · live side-by-side split view"><br><sub>Midnight · live side-by-side split view</sub></td>
    <td width="50%" align="center"><img src="docs/screenshots/publish-workbench.png" alt="Multi-platform publishing · 375px phone-frame live preview and export"><br><sub>Multi-platform publishing · 375px phone-frame live preview and export</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/quote-card.png" alt="Pine Ink · 2× resolution quote cards in six styles"><br><sub>Pine Ink · 2× resolution quote cards in six styles</sub></td>
    <td width="50%" align="center"><img src="docs/screenshots/help-guide.png" alt="F1 interactive feature guide"><br><sub><code>F1</code> · interactive feature guide</sub></td>
  </tr>
</table>

## Usage and Installation

### Browser requirements

Use the latest desktop Chromium browser (Chrome / Edge) with support for the File System Access API to read and write local workspace folders directly.

### Install as a desktop app (recommended)

Open the deployed URL (or run `pnpm preview` locally) and click the **Install** icon in the address bar to install Blue Editor as a standalone PWA desktop window. Static assets are cached locally so you can reload and keep writing offline; when a new version is available, an in-app prompt lets you refresh to update.

### Workspace-only folder mode

- Click **Open folder** (`Ctrl+O` / `Alt+O`) or drag a local folder into the window to start a workspace. All Markdown files and relative images remain in that folder on your machine.
- After refreshing or restarting the browser, click once on the restore card in the sidebar to re-grant folder read/write permission.
- Dropping `.md` files onto the window imports them directly into the current workspace.

### Self-hosting (arbitrary subpath support)

Running `pnpm build` emits static files in `dist/` using relative `./` paths, so you can host it at the site root or under any subpath. To build for a fixed subpath (for example `/blue-editor/`), run:

```bash
VITE_BASE=/blue-editor/ pnpm build
```

(The `BASE_PATH` environment variable is also supported.)

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+O` / `Alt+O` | Open a local folder as workspace |
| `F11` | Toggle immersive mode independently of focus mode |
| `Ctrl+J` / `Cmd+J` | Open the document outline |
| `Ctrl+B` | Toggle the sidebar outside the rich text editor; toggle bold inside it |
| `/` | Open the block menu |
| `Ctrl+K` / `Ctrl+Shift+P` | Open the command palette |
| `Ctrl+,` | Open Settings to import a CSS theme or edit custom styles |
| `Ctrl+Alt+Shift+0` | Clear custom themes and styles |
| `F1` | Open the feature and shortcut guide |
| `Ctrl+Shift+C` | Open the publishing / export workspace |
| `Ctrl+Shift+T` / `Alt+Shift+T` | Apply Chinese typography fixes (undo with `Ctrl+Z`; `Alt+Shift+T` avoids browser conflicts) |
| `Ctrl+/` | Toggle WYSIWYG ↔ Markdown source |
| `Ctrl+\` | Toggle the side-by-side split view |
| `Ctrl+Shift+F` | Search the entire workspace |
| `Ctrl+Shift+D` | Toggle light / dark mode |
| `Ctrl+scroll` | Zoom document text (`Ctrl+0` resets to default) |
| `Ctrl+N` / `Ctrl+W` (fallback `Alt+N` / `Alt+W`) | New / close tab (fallbacks avoid browser conflicts) |

Press `F1` in the app for the full shortcut list and interactive demos.

<a id="development-and-build"></a>
<details>
<summary><b>Local development, builds, and CI</b></summary>

Requirements: Node.js 24+ (or 22+), `pnpm` (`packageManager` pinned to `pnpm@11.25.0`), Vite+ (`vp`), and the latest desktop Chrome / Edge.

```bash
pnpm install                        # Install dependencies and enable .vite-hooks/ Git hooks
pnpm dev                            # Local dev server (use VITE_PWA_DEV=true pnpm dev to debug SW)
pnpm test                           # Run full test suite (pnpm test:watch for watch mode)
pnpm lint                           # Run linter
pnpm fmt                            # Format code
pnpm check                          # Vite+ all-in-one check
pnpm build                          # Type check + default relative ./ production build
VITE_BASE=/blue-editor/ pnpm build  # Verify arbitrary subpath deployment build
pnpm preview                        # Preview production build and offline PWA
```

The repository enables `.vite-hooks/` Git hooks: `pre-commit` runs `vp staged` on staged files, and `commit-msg` validates the commit format (`:<gitmoji>: <type>(<scope>): <简体中文描述>`). GitHub Actions CI (`.github/workflows/ci.yml`) uses the official `voidzero-dev/setup-vp` action to run `vp lint`, `vp test run`, and both default `./` and subpath builds, and automatically deploys to GitHub Pages after checks pass on pushes to `main`.

</details>
<details>
<summary><b>Architecture evolution and performance comparison</b></summary>

v1.0 migrated from `Electron + Vditor` to `Tauri 2 + ProseMirror`: the installer shrank from about 111 MB to under 3 MB, a 175 KB document loaded in 283–435 ms instead of about 5000 ms, and per-key latency dropped to about 4 ms. The current release removes the native shell and desktop installers altogether, evolving into a pure Chromium desktop PWA powered by Vite+ and ProseMirror (~2 MB offline precache) that runs right in the browser.

![Performance and size comparison](docs/benchmark-compare.svg)

![Architecture and core experience upgrade](docs/capability-upgrade.svg)

The older version retains heavier features such as Mermaid / ECharts and Pandoc-based academic import/export. The current version focuses on core writing speed, modern interactions, and zero-install distribution.

</details>
<details>
<summary><b>Security design and local data storage</b></summary>

- **Workspace sandbox and overwrite protection**: Built on the File System Access API, all file reads/writes and relative image resolution stay strictly inside the authorized workspace folder (`..` path traversal is rejected, and Chromium blocks sensitive system root directories). SHA-1 content fingerprints are checked before writing to prevent overwriting external edits.
- **Safe image loading**: Local images load and cache asynchronously via `blob:` URLs, which are never written back into your Markdown source.
- **Fully local and offline**: No account, cloud sync, or telemetry. Documents and images stay in your local workspace folder. Settings and custom themes live in `localStorage` (corrupted config falls back gracefully without overwriting the original value). Workspace handles, up to 50 version snapshots, and crash drafts live in browser IndexedDB (`blue-editor-pwa`), with `navigator.locks` coordinating multi-tab session ownership.

</details>

## License

MIT © betterblue
