# tabs

2026-12-30, transformation engine (legacy `new-york` style; `@radix-ui/react-tabs` -> `@base-ui/react/tabs`), migrated cleanly.

## Changed

- `src/components/ui/tabs.tsx:2-49`: replaced `@radix-ui/react-tabs` with `import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"`. Mapped `Trigger -> Tab` and `Content -> Panel`. Rewrote `data-[state=active]:` -> `data-active:` and added `aria-disabled:` / `data-disabled:` disabled variants.
- `src/components/Sidebar.tsx:60`: rewrote `data-[state=active]:` selectors on `TabsTrigger` to `data-active:`.
- Leftover scan: `grep -n "radix-ui\|@radix-ui\|data-\[state=" src/components/ui/tabs.tsx src/components/Sidebar.tsx` returned no matches.

## Left alone

- None.

## Behavior changes

- Base UI `Tabs.List` defaults to **manual activation** (`activateOnFocus={false}`): arrow keys move focus between tabs, and `Enter` / `Space` activates the focused tab. Radix defaulted to automatic activation on focus. Per migration rules, `activateOnFocus` was **not** auto-added.
- Active state attribute switched from `data-state="active"` to presence attribute `data-active`; hidden panels expose `data-hidden`.

## Verify by hand

- Switch between Files / Outline / Search tabs in the sidebar using mouse click.
- Focus a sidebar tab, press ArrowLeft / ArrowRight to move focus, then press Enter / Space to activate the tab.
- Confirm active tab styling (sheet background, accent text, subtle shadow) matches the previous look across light and dark skins.
