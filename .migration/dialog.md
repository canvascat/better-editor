# dialog

2026-12-30, transformation engine (legacy `new-york` style; `@radix-ui/react-dialog` -> `@base-ui/react/dialog`), migrated cleanly.

## Changed

- `src/components/ui/dialog.tsx:2-98`: replaced `@radix-ui/react-dialog` with `import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"`. Mapped `Overlay -> Backdrop` and `Content -> Popup` (centered modals, no `Positioner`). Preserved `hideClose`, `overlayClassName`, and existing layout/styling classes.
- `src/components/ChangelogDialog.tsx:122-133`: replaced `<DialogClose asChild><Button ...>` with `<DialogClose render={<Button ... />}>`.
- `src/components/DiagramViewerDialog.tsx:332-344`: replaced `<DialogClose asChild><Button ...>` with `<DialogClose render={<Button ... />}>`.
- `src/components/ConfirmDialog.tsx`: replaced `onOpenAutoFocus` with `initialFocus={options.danger ? cancelBtnRef : primaryBtnRef}` and moved the `useLayoutEffect` focus call into `ConfirmDialogInner` inside `<DialogContent>` so it runs after `DialogPortal` mounts the portal DOM.
- `src/components/InputDialog.tsx:46`, `WorkspaceRestoreDialog.tsx:58`, `CommandPalette.tsx:92`, `CloudWorkspaceDialog.tsx:210`: replaced `onOpenAutoFocus` with `initialFocus` (ref).
- `src/components/HelpDialog.tsx:142,356-366`: moved `onEscapeKeyDown` filter-clear interception into `Dialog` `onOpenChange(next, eventDetails)` checking `eventDetails.reason === "escape-key"`, and replaced `onOpenAutoFocus` with `initialFocus={filterRef}`.
- `src/components/HistoryDialog.tsx:28-46`: replaced `onOpenAutoFocus` with `initialFocus={false}`, added `disablePointerDismissal={busy}`, and moved `busy` Escape guard into `Dialog` `onOpenChange`.
- `src/components/SettingsDialog.tsx:1753-1772`: moved `onEscapeKeyDown` (`recordingId` / `searchQuery` interception) into `Dialog` `onOpenChange` checking `eventDetails.reason === "escape-key"`.
- `src/components/ProgressDialog.tsx:12-17`: replaced `onEscapeKeyDown` / `onPointerDownOutside` / `onInteractOutside` with `disablePointerDismissal` and `onOpenChange` cancellation.
- `src/ui/tabSafety.ts:54,62` and `src/store/dialogStore.ts:487`: updated DOM selectors from `[data-state="open"]` to Base UI presence attribute `[data-open]`.
- Leftover scan: `grep -n "radix-ui\|@radix-ui\|asChild\|onOpenAutoFocus\|onEscapeKeyDown\|onPointerDownOutside\|onInteractOutside" src/components/ui/dialog.tsx src/components/*Dialog.tsx src/components/CommandPalette.tsx` returned no matches.

## Left alone

- None.

## Behavior changes

- `Dialog.Overlay` -> `Dialog.Backdrop` and `Dialog.Content` -> `Dialog.Popup`.
- Open/closed state attributes switched from `data-state="open"|"closed"` to presence attributes `data-open` / `data-closed`.
- Base UI `Dialog.Portal` wraps its children in a `<div>`.
- Dismiss interception now runs inside `Root` `onOpenChange(open, eventDetails)` via `eventDetails.reason` and `eventDetails.cancel()`; focus target on open uses `Popup` `initialFocus`.

## Verify by hand

- Open ConfirmDialog (danger vs normal), InputDialog, WorkspaceRestoreDialog, CommandPalette, and CloudWorkspaceDialog: verify initial focus lands on the expected button/input and Escape closes them cleanly.
- Open SettingsDialog: start recording a shortcut or type a search query, press Escape once to cancel recording/clear search without closing the dialog, then press Escape again to close.
- Open HelpDialog: type a filter query, press Escape once to clear filter, press Escape again to close.
- Open ProgressDialog and HistoryDialog (while busy): verify Escape and backdrop clicks do not dismiss them.
- Open ChangelogDialog and DiagramViewerDialog: verify the header close buttons dismiss the dialogs cleanly.
