# Project migration summary (Radix UI -> Base UI)

2026-12-30, branch `refactor/migrate-radix-to-base`, transformation engine (legacy `new-york` style). All 8 Radix UI wrappers migrated to `@base-ui/react@1.10.0` and all 8 `@radix-ui/react-*` packages removed (`-55` transitive packages).

## Migrated wrappers

1. `button` (`92b0aff` dep + `8a8b15a`) — `@radix-ui/react-slot` -> `@base-ui/react/button`. See `.migration/button.md`.
2. `separator` (`fe79020`) — `@radix-ui/react-separator` -> callable `@base-ui/react/separator` (`decorative` removed). See `.migration/separator.md`.
3. `switch` (`283f7b8`) — `@radix-ui/react-switch` -> `@base-ui/react/switch`. See `.migration/switch.md`.
4. `tabs` (`7035903`) — `@radix-ui/react-tabs` -> `@base-ui/react/tabs`. See `.migration/tabs.md`.
5. `popover` (`44aec59`) — `@radix-ui/react-popover` -> `@base-ui/react/popover` (`PopoverAnchor` kept as inert passthrough). See `.migration/popover.md`.
6. `dialog` (`93e602b`) — `@radix-ui/react-dialog` -> `@base-ui/react/dialog`. See `.migration/dialog.md`.
7. `select` (`cdd43a2`) — `@radix-ui/react-select` -> `@base-ui/react/select`. See `.migration/select.md`.
8. `context-menu` (`b7fb0fa`) — `@radix-ui/react-context-menu` -> `@base-ui/react/context-menu`. See `.migration/context-menu.md`.

## Dependency & bundler swap

- Installed: `@base-ui/react@1.10.0`.
- Removed: `@radix-ui/react-context-menu`, `@radix-ui/react-dialog`, `@radix-ui/react-popover`, `@radix-ui/react-select`, `@radix-ui/react-separator`, `@radix-ui/react-slot`, `@radix-ui/react-switch`, `@radix-ui/react-tabs` (`-55` packages total).
- Updated `vite.config.ts`: `codeSplitting.groups` `ui` chunk matcher changed from `@radix-ui` to `@base-ui`.

## App-code & test sweep

- Replaced all 5 `asChild` usages with Base UI `render` (`FontPreferences.tsx`, `WorkspaceSwitcher.tsx`, `ChangelogDialog.tsx`, `DiagramViewerDialog.tsx`, `Sidebar.tsx`).
- Moved Dialog focus targets to `initialFocus` (`ConfirmDialog.tsx`, `InputDialog.tsx`, `WorkspaceRestoreDialog.tsx`, `CommandPalette.tsx`, `CloudWorkspaceDialog.tsx`, `HelpDialog.tsx`, `HistoryDialog.tsx`) and dismiss guards to `Root` `onOpenChange` / `disablePointerDismissal` (`HelpDialog.tsx`, `HistoryDialog.tsx`, `SettingsDialog.tsx`, `ProgressDialog.tsx`).
- Added `items` prop and null guards on all 6 `<Select>` call sites (`SettingsDialog.tsx` x5, `MultiCardStudio.tsx` x1).
- Moved `ContextMenu` `disabled` and controlled `open` to `ContextMenu` Root, replaced `onSelect` -> `onClick` and `onCloseAutoFocus` -> `finalFocus` in `Sidebar.tsx`.
- Updated `data-[state=active]:` -> `data-active:` (`Sidebar.tsx`) and DOM selectors `[data-state="open"]` -> `[data-open]` (`src/ui/tabSafety.ts`, `src/store/dialogStore.ts`).
- Updated tests: `src/ui/__tests__/imageHostFlow.test.ts` (Switch `data-unchecked`/`data-checked`/`aria-checked`), `SettingsDialog.test.tsx`, `I18nShell.test.tsx`, `PublishDialog.test.tsx`, `p2UiMainFixes.test.ts` (`selectRadixOption` -> `selectOption` via `trigger.click()`).
- Global leftover scan: `grep -rnE "radix-ui|@radix-ui|asChild|--radix-|data-\[state=" src/` returned only `hasChildren` identifier matches in `src/services/browserFs.ts`.

## Left alone

- `src/components/ui/badge.tsx`, `card.tsx`, `input.tsx`, `kbd.tsx`, `label.tsx`, `progress.tsx`, `slider.tsx`, `textarea.tsx`, `toggle-group.tsx` (none depend on Radix).

## Follow-up completed

- **Toast**: replaced `sonner` (`src/components/ui/sonner.tsx`) with native `@base-ui/react/toast` (`src/components/ui/toast.tsx`), removed `sonner` dependency and dropped `|sonner` from `vite.config.ts` `ui` chunk matcher. Post-removal `ui` chunk dropped to `264.03 kB` (`gzip: 89.97 kB`) and PWA precache dropped to `4823.06 KiB` (below the original Radix baseline of `4828.23 KiB`), with `110/110` test files (`1570/1570` tests) and both default/`VITE_BASE=/better-editor/` builds passing.
- **`components.json`**: switched `"style"` from legacy `"new-york"` to `"base-nova"` (verified via `pnpm dlx shadcn@latest info --json` -> `"base": "base"`, `"style": "base-nova"`, preset `b2fA`).

## Build & test results vs baseline

| Metric | Baseline (Radix) | After (Base UI) | Delta |
| --- | --- | --- | --- |
| `ui` chunk | `272.34 kB` (`gzip: 88.70 kB`) | `280.88 kB` (`gzip: 94.17 kB`) | `+8.54 kB` (`+5.47 kB` gzip) |
| `index` CSS | `168.18 kB` (`gzip: 31.50 kB`) | `168.71 kB` (`gzip: 31.54 kB`) | `+0.53 kB` (`+0.04 kB` gzip) |
| Precache total | `4828.23 KiB` (59 entries) | `4838.59 KiB` (59 entries) | `+10.36 KiB` |
| `pnpm build` (default `./`) | Pass | Pass | — |
| `VITE_BASE=/better-editor/ pnpm build` | — | Pass | — |
| Tests (110 files / 1570 tests) | Pass | 109/110 in full run; 1 load timeout (`complexityProtection.test.ts:136`) passed in isolation (`1269ms`) | No regressions |

0 wrappers remain on Radix.
