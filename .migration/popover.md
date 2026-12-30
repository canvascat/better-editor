# popover

2026-12-30, transformation engine (legacy `new-york` style; `@radix-ui/react-popover` -> `@base-ui/react/popover`), migrated cleanly.

## Changed

- `src/components/ui/popover.tsx:2-42`: replaced `@radix-ui/react-popover` with `import { Popover as PopoverPrimitive } from "@base-ui/react/popover"`. Wrapped `PopoverContent` in `Portal > Positioner > Popup` and explicitly destructured and forwarded `align`, `alignOffset`, `side`, and `sideOffset` to `Positioner` (`className="isolate z-[60]"` so popovers opened inside `SettingsDialog` stay above dialog overlays).
- `src/components/ui/popover.tsx:9-11`: `PopoverAnchor` kept as an inert passthrough (flagged below; 0 call sites in `src/`).
- `src/components/FontPreferences.tsx:97-110`: replaced `<PopoverTrigger asChild><Button ...>` with `<PopoverTrigger render={<Button ... />}>`.
- `src/components/WorkspaceSwitcher.tsx:89-135`: replaced `<PopoverTrigger asChild><Button ...>` with `<PopoverTrigger render={<Button ... />}>`.
- Leftover scan: `grep -n "radix-ui\|@radix-ui\|asChild" src/components/ui/popover.tsx src/components/FontPreferences.tsx src/components/WorkspaceSwitcher.tsx` returned no matches.

## Left alone

- `src/components/EditorStage.tsx` (`#math-popover`) and `src/components/StatusBar.tsx` (`#width-popover`, `#skin-popover`): custom DOM popovers not built on Radix.

## Behavior changes

- `PopoverAnchor` has no Base UI counterpart (positioning against a custom element is done via `Positioner`'s `anchor` prop); retained as an inert passthrough.
- Trigger `data-state="open"` becomes `data-popup-open`; Popup/Positioner emit `data-open` / `data-closed`.
- `collisionPadding` default changed from `0` to `5`.

## Verify by hand

- Open Workspace Switcher in the sidebar, navigate recent workspaces, close by clicking outside or pressing Escape, and verify focus returns to the trigger.
- Open Settings -> Appearance -> Font picker popovers and verify they render above the Settings dialog, allow searching, and close cleanly on selection or Escape.
