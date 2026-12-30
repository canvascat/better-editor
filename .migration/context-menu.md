# context-menu

2026-12-30, transformation engine (legacy `new-york` style; `@radix-ui/react-context-menu` -> `@base-ui/react/context-menu`), migrated cleanly.

## Changed

- `src/components/ui/context-menu.tsx`: replaced `@radix-ui/react-context-menu` with `import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu"`.
  - Mapped `Sub -> SubmenuRoot`, `SubTrigger -> SubmenuTrigger`, `Label -> GroupLabel`, `ItemIndicator -> CheckboxItemIndicator` / `RadioItemIndicator`.
  - Wrapped `ContextMenuContent` in `Portal > Positioner > Popup` (`Positioner` has `className="isolate z-[120] outline-none"` and forwards `align`/`alignOffset`/`side`/`sideOffset` without forcing a default `side` on pointer-anchored menus).
  - Rebuilt `ContextMenuSubContent` to compose `ContextMenuContent` with defaults `align="start"`, `alignOffset={4}`, `side="right"`, `sideOffset={0}`.
  - Updated class hooks: `data-[state=open]:` -> `data-popup-open:`, `focus:` -> `data-highlighted:`, `data-[disabled]:` -> `data-disabled:`.
- `src/components/Sidebar.tsx:102-170`:
  - Controlled `open={treeMenu.open}` and moved `disabled={!workspaceDir || workspaceReadOnly}` from `ContextMenuTrigger` onto `ContextMenu` Root.
  - Replaced `<ContextMenuTrigger asChild>` with `<ContextMenuTrigger render={<section id="pane-files" ... />}>`.
  - Replaced `onSelect` on `ContextMenuItem` with `onClick`.
  - Replaced `onCloseAutoFocus` on `ContextMenuContent` with `finalFocus` returning `false` when executing a queued action so focus stays on the newly mounted inline input.
- Leftover scan: `grep -n "radix-ui\|@radix-ui\|asChild\|onSelect=\|onCloseAutoFocus" src/components/ui/context-menu.tsx src/components/Sidebar.tsx` returned no matches.

## Left alone

- `src/components/ui/kbd.tsx`: reused by `ContextMenuShortcut`, does not depend on Radix.

## Behavior changes

- `ContextMenu.Root` has no `modal` prop in Base UI.
- `ContextMenu.Trigger` has no `disabled` prop in Base UI (disabled gating moved to `ContextMenu.Root`).
- `CheckboxItem` and `RadioItem` default to `closeOnClick={false}` in Base UI (Radix closed the menu on select by default); flagged, not patched.
- `SubTrigger` open attribute switched from `data-state="open"` to `data-popup-open`.

## Verify by hand

- Right-click empty space in the file tree and verify New File / New Folder items appear and focus the inline input cleanly after selection.
- Right-click a file or directory item, verify highlight and Rename / Delete options appear, trigger Rename and verify focus lands on `.tree-inline-input` with Enter submitting.
- Switch workspace or close folder while the context menu is open and verify the menu closes immediately.
- Verify read-only or empty workspace disables the file-tree context menu.
