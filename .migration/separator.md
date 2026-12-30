# separator

2026-12-30, transformation engine (legacy `new-york` style; `@radix-ui/react-separator` -> `@base-ui/react/separator`), migrated cleanly.

## Changed

- `src/components/ui/separator.tsx:2-19`: replaced `@radix-ui/react-separator` namespace import with callable `import { Separator as SeparatorPrimitive } from "@base-ui/react/separator"` (no `.Root`). Removed `decorative` prop (Base UI Separator is always semantic).
- Consumer sweep: `src/components/HistoryDialog.tsx:116` renders `<Separator />` without `decorative`.
- Leftover scan: `grep -n "radix-ui\|@radix-ui" src/components/ui/separator.tsx` returned no matches.

## Left alone

- None.

## Behavior changes

- `decorative` prop is removed. Base UI's `Separator` always renders with `role="separator"`. Use a plain `<div aria-hidden="true">` or CSS border if a purely visual divider is ever needed.

## Verify by hand

- Open Version History dialog and verify the horizontal separator between the diff area and footer renders cleanly with `role="separator"`.
