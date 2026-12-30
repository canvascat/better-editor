# switch

2026-12-30, transformation engine (legacy `new-york` style; `@radix-ui/react-switch` -> `@base-ui/react/switch`), migrated cleanly.

## Changed

- `src/components/ui/switch.tsx:2-24`: replaced `@radix-ui/react-switch` with `import { Switch as SwitchPrimitive } from "@base-ui/react/switch"`. Rewrote `data-[state=checked]:` -> `data-checked:`, `data-[state=unchecked]:` -> `data-unchecked:`, and `disabled:` -> `data-disabled:`.
- `src/ui/__tests__/imageHostFlow.test.ts:200-248`: updated switch element lookup and assertions from `data-state="unchecked"|"checked"` to Base UI presence attributes `data-unchecked` / `data-checked` and `aria-checked`, querying `[role="switch"][aria-labelledby="set-image-host-enabled-label"]`.
- Consumer sweep: `SettingsDialog.tsx`, `ImageHostSettingsPanel.tsx`, and `MultiCardStudio.tsx` pass single-arg `onCheckedChange` callbacks, which stay type-safe.
- Leftover scan: `grep -n "radix-ui\|@radix-ui\|data-\[state=" src/components/ui/switch.tsx src/ui/__tests__/imageHostFlow.test.ts` returned no matches.

## Left alone

- `src/components/SettingsPrimitives.tsx`: `SettingsToggle` (native checkbox) and `SettingsSwitchRow` (plain button) do not use Radix.

## Behavior changes

- `Switch.Root` now renders a `<span>` element paired with a hidden `<input type="checkbox">` (Radix rendered a `<button>`). The `id` prop is applied to the hidden `<input>` when `nativeButton` is `false` (default), so `<label htmlFor>` continues to associate cleanly.
- State attributes switched from `data-state="checked"|"unchecked"` to presence attributes `data-checked` / `data-unchecked`.
- Disabled styling uses `data-disabled:` instead of `:disabled` because Root is a `<span>`.

## Verify by hand

- Open Settings -> Image Host and toggle switches via mouse, keyboard (`Space`/`Enter`), and clicking their labels.
- Open Publish -> Multi-Card Studio and toggle the cover switch, confirming disabled state while busy.
