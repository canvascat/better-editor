# Publishing & Export Guide

{{APP_NAME}} generates every publishing and export format right inside your browser — no Pandoc install or cloud upload required.

## Multi-Platform Publishing (WeChat / Zhihu / Juejin)

Press `Ctrl+Shift+C` (or click **Publish / Export** in the top bar) to open the studio:

- **WeChat**: Outputs inline-styled HTML and automatically converts external links into endnotes.
- **Zhihu / Juejin**: Clean semantic HTML with preserved code structures and desktop/mobile preview toggles.
- **Polish CJK spacing**: Normalize CJK/Latin spacing and punctuation in one click with full undo support.

## Quote & Multi-Page Graphic Cards

- **Single quote card**: Turn any selected text into a crisp `900 × 1200` share card across 6 built-in themes.
- **Multi-page cards**: Automatically paginates your entire document using real rendered heights, preserving code blocks, tables, callouts, math, diagrams, and local images. Copy or save individual pages, or export all as a ZIP.

## Zero-Dependency Exports

| Format | Best For | Highlights |
| --- | --- | --- |
| Word (`.docx`) | Reports & review | Native generation keeping headings, tables, and code |
| PDF (`.pdf`) | Printing & archive | Clean A4 print layout via system Save as PDF |
| EPUB (`.epub`) | e-Readers | Chapters from headings, embedded math & images |
| Single-file HTML (`.html`) | Offline sharing | Inlined styles and local images |
| Markdown (`.md`) | Backup & migration | Standard UTF-8 Markdown copy |

## Choosing a Workspace

1. **In-browser workspace (like this "Welcome" folder)**: Saved locally in IndexedDB with zero permission prompts; export to a local folder anytime.
2. **Local folder**: Direct read/write access to Markdown files and relative images on disk in desktop Chrome or Edge.
3. **Cloud repository**: Connect GitHub, Gitee, or CORS-enabled WebDAV servers for multi-device syncing.

> [!TIP]
> Feel free to edit any file inside this Welcome workspace, or use the top-left switcher to create a new workspace, open a local folder, or connect a cloud repo. Visit the [project repository]({{PROJECT_REPO_URL}}) for more details.
