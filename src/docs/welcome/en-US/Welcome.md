# Welcome to {{APP_NAME}}

A lightweight, blazing-fast **WYSIWYG** Markdown writing and publishing studio. Works with local folders, GitHub / Gitee / WebDAV cloud repositories, and offline desktop PWA mode.

> [!TIP]
> Type `/` on any empty line to open the slash block menu, press `Ctrl+K` for the command palette, or select text to generate a shareable Quote Card.

## Why You'll Love Writing Here

- **True WYSIWYG engine**: Opens large documents in milliseconds with lag-free typing.
- **Local & cloud workspaces**: Edit local folders and relative images directly, or connect GitHub / Gitee / WebDAV cloud note repositories.
- **Diagrams, math & components**: Native Mermaid diagrams and KaTeX equations; enable MDX components anytime under **Settings → Writing & Files**.
- **Split view & typography polish**: Press `Ctrl+\` for synced split view, or `Alt+Shift+T` (`Ctrl+Shift+T` in standalone windows) to polish CJK/Latin spacing with full `Ctrl+Z` undo.
- **Smart copy & multi-platform publishing**: One-click raw code copy, WeChat / Zhihu / Juejin formatting, quote & slide cards, plus native Word, HTML, EPUB, and print PDF export.

## Today's Checklist (Click to Check Off)

- [ ] Type `/` on an empty line below to explore the slash insert menu
- [ ] Click the diagram below to view full size, export SVG / PNG, or edit source
- [ ] Press `Ctrl+\` for split view, or `Ctrl+K` to preview themes live
- [x] Pure frontend architecture with offline PWA support

## Mermaid Diagram Example (Click to Zoom or Export SVG / PNG)

```mermaid
flowchart LR
  A[Open local or cloud repo] --> B[Write in WYSIWYG]
  B --> C{Polish & Visualize}
  C -->|Formatting| D[Split view & typography]
  C -->|Diagrams & Math| E[Mermaid & KaTeX]
  D --> F[Publish or Export]
  E --> F
```

## Code Block (One-Click Raw Copy)

```typescript
const greet = (name: string) => `Hello, ${name}!`;
console.log(greet('{{APP_NAME}}'));
```

## WYSIWYG Table (Click Any Cell for the Floating Toolbar)

| Workflow | Recommended Feature | Highlights |
| --- | --- | --- |
| Long-form writing | Local folder + Immersive mode | Images stay local and work offline |
| Multi-device sync | GitHub / Gitee / WebDAV | Read-only browsing or interval auto-save |
| Social publishing | Multi-platform + Quote cards | Mobile preview & auto footnotes |
| Delivery & archive | Word / HTML / EPUB / PDF | Zero Office dependency with math & charts |

## Math Equations (Click to Edit Popup, Double-Click Inline)

Inline mass-energy equation: $E = mc^2$, Gaussian integral:

$$
\int_{-\infty}^{+\infty} e^{-x^2} dx = \sqrt{\pi}
$$

Aligned display equation (Maxwell's equations):

$$
\begin{aligned}
\nabla \cdot \vec{E} &= \frac{\rho}{\varepsilon_0} \\
\nabla \times \vec{B} &= \mu_0 \vec{J} + \mu_0 \varepsilon_0 \frac{\partial \vec{E}}{\partial t}
\end{aligned}
$$

---

> If you enjoy {{APP_NAME}}, please consider giving it a Star on [GitHub]({{PROJECT_REPO_URL}}) or sharing it with fellow Markdown writers.
