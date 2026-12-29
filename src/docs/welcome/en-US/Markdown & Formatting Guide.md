# Markdown & Formatting Guide

This guide showcases the core Markdown syntax and layout features in {{APP_NAME}}. Feel free to edit and experiment right here.

## Five Official GitHub Callouts

Type `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`, `> [!IMPORTANT]`, or `> [!CAUTION]` followed by Space or Enter to convert immediately. Click the badge at the top-left to cycle types.

> [!NOTE]
> Use notes for helpful background context or references.

> [!TIP]
> Use tips for practical shortcuts and best practices.

> [!WARNING]
> Use warnings for risks or prerequisites to keep in mind.

> [!IMPORTANT]
> Use important callouts for critical steps that must not be missed.

> [!CAUTION]
> Use caution callouts for destructive actions or potential data loss.

## Table Alignment & Auto-Wrapping

Standard 2–6 column tables wrap long text and URLs naturally, while wide tables scroll smoothly inside their container. Click any cell to summon the floating row/column toolbar.

| Left Aligned | Centered | Right Aligned |
| :--- | :---: | ---: |
| Standard description text | Healthy | 128 |
| Long text wraps cleanly without forcing sideways scrolling across the whole page | Complete | 1,024 |

## Task Lists & Math

- [x] Slash block menu (`/`) for fast insertion
- [x] Inline math $a^2 + b^2 = c^2$ and display equations
- [ ] Try pressing `Alt+Shift+T` to polish CJK/Latin spacing

$$
f(x) = \frac{1}{\sigma\sqrt{2\pi}} e^{-\frac{(x-\mu)^2}{2\sigma^2}}
$$

## Sequence Diagram

```mermaid
sequenceDiagram
  actor Author
  participant Editor as {{APP_NAME}}
  Author->>Editor: Write Markdown & diagrams
  Editor-->>Author: Real-time WYSIWYG preview
```

## Escaping Literal Callout Markers

To show the raw marker inside an ordinary blockquote, escape the opening bracket with a backslash:

> \[!NOTE]
> This stays a plain blockquote even after saving and reopening.
