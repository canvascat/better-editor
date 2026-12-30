# select

2026-12-30, transformation engine (legacy `new-york` style; `@radix-ui/react-select` -> `@base-ui/react/select`), migrated cleanly.

## Changed

- `src/components/ui/select.tsx`: replaced `@radix-ui/react-select` with `import { Select as SelectPrimitive } from "@base-ui/react/select"`.
  - Bare re-export `const Select = SelectPrimitive.Root` to preserve `<Value, Multiple>` generics.
  - Replaced `SelectPrimitive.Icon asChild` with `render={<ChevronDown ... />}`.
  - Replaced `SelectPrimitive.Viewport` with `SelectPrimitive.List`, `ScrollUpButton`/`ScrollDownButton` with `ScrollUpArrow`/`ScrollDownArrow`, and `SelectPrimitive.Label` with `SelectPrimitive.GroupLabel`.
  - Wrapped `SelectContent` in `Portal > Positioner > Popup`, explicitly forwarding `side`, `sideOffset`, `align`, `alignOffset`, and `alignItemWithTrigger = false` (matching prior Radix `position="popper"` default) to `Positioner`.
  - Rewrote CSS variables `--radix-select-content-available-height` -> `--available-height`, `--radix-select-content-transform-origin` -> `--transform-origin`, `--radix-select-trigger-width` -> `--anchor-width`.
  - Updated `SelectItem` to use `ItemText` + `ItemIndicator render={<span ... />}` with `data-highlighted:` and `data-disabled:`.
- `src/components/SettingsDialog.tsx`: added `items` prop and `value != null` guards to all 5 `<Select>` instances (`set-light-skin`, `set-dark-skin`, `set-locale`, `set-theme-select`, `set-cloud-auto-save-interval`).
- `src/components/MultiCardStudio.tsx`: added `items` prop and `value == null` guard to `multi-card-mode` `<Select>`.
- `src/components/__tests__/SettingsDialog.test.tsx`, `I18nShell.test.tsx`, `PublishDialog.test.tsx`, `src/ui/__tests__/p2UiMainFixes.test.ts`: renamed `selectRadixOption` -> `selectOption` and opened triggers via `trigger.click()` instead of synthetic `keydown Enter` (Base UI opens Select triggers on click/pointer or ArrowDown/Enter with keyup).
- Leftover scan: `grep -n "radix-ui\|@radix-ui\|--radix-\|asChild" src/components/ui/select.tsx` returned no matches.

## Left alone

- None.

## Behavior changes

- `Select.Value` renders the raw value string unless `items` is supplied on `Select.Root` (all 6 call sites now pass `items`).
- `onValueChange` widens to `(value: Value | null, eventDetails) => void`; all 6 call sites guard against `null`.
- `position="popper"|"item-aligned"` is replaced by boolean `alignItemWithTrigger` on `Positioner` (defaulted to `false` in the wrapper to match previous popper behavior).
- `ItemText` renders a `<div>` instead of `<span>`; trigger open marker switched from `data-state="open"` to `data-popup-open`.

## Verify by hand

- Open Settings -> Appearance: verify light/dark skin, language, and custom theme dropdowns display localized labels (not raw IDs), open aligned below their triggers above the dialog, and support keyboard navigation + typeahead.
- Open Settings -> Writing -> Cloud auto-save interval dropdown and change interval.
- Open Publish -> Multi-Card Studio and switch split mode between Auto / Heading / Horizontal Rule.
