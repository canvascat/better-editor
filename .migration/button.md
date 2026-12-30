# button

2026-12-30, transformation engine (legacy `new-york` style; `@radix-ui/react-slot` -> `@base-ui/react/button`), migrated cleanly.

## Changed

- `src/components/ui/button.tsx:2`: replaced `import { Slot } from "@radix-ui/react-slot"` with `import { Button as ButtonPrimitive } from "@base-ui/react/button"`.
- `src/components/ui/button.tsx:34-47`: replaced `asChild` / `Slot` composition with `<ButtonPrimitive>` directly (supports `render` and `nativeButton` natively). Preserved `buttonVariants` classes, `forwardRef<HTMLButtonElement, ButtonProps>`, and default `type="button"`.
- Consumer sweep: `0` usages of `<Button asChild>` in `src/`.
- Leftover scan: `grep -n "radix-ui\|@radix-ui" src/components/ui/button.tsx` returned no matches.

## Left alone

- `src/ui/domButton.ts` and `src/ui/__tests__/domButton.test.ts`: only consume `buttonVariants` and `ButtonProps["variant" | "size"]`, which remain unchanged.
- `src/components/ui/badge.tsx`, `card.tsx`, `input.tsx`, `kbd.tsx`, `label.tsx`, `progress.tsx`, `slider.tsx`, `textarea.tsx`, `toggle-group.tsx`: do not depend on Radix.

## Behavior changes

- `asChild` prop is removed in favor of Base UI's `render` prop (and `nativeButton={false}` when rendering a non-`<button>` element).
- `@base-ui/react/button` supports `focusableWhenDisabled` and emits `data-disabled` when disabled.

## Verify by hand

- Click primary, outline, ghost, and icon buttons across the top bar, status bar, and dialogs.
- Confirm focus ring appears on keyboard navigation (`Tab`) and does not unexpectedly submit forms on click.
- Verify disabled buttons cannot be clicked or activated with Enter/Space.
