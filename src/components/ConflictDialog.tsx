import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { closeConflictDialog, useDialogStore } from "@/store";
import { DiffViewer } from "./DiffViewer";

export function ConflictDialog() {
  const { t } = useI18n();
  const conflict = useDialogStore((s) => s.conflict);
  if (!conflict.open) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeConflictDialog();
      }}
    >
      <DialogContent
        id="conflict-dialog"
        className="flex max-h-[85vh] max-w-3xl flex-col gap-3 overflow-hidden"
      >
        <DialogHeader>
          <DialogTitle id="conflict-title">{conflict.title}</DialogTitle>
        </DialogHeader>

        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[var(--diff-del)]" />
            {t("conflict.legendOld")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[var(--diff-add)]" />
            {t("conflict.legendNew")}
          </span>
        </div>

        <DiffViewer
          id="conflict-diff"
          className="min-h-[240px] flex-1 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-xs"
          diffData={{ oldText: conflict.oldText, newText: conflict.newText }}
        />

        <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground">{t("conflict.hint")}</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => closeConflictDialog()}>
              {t("conflict.keepMine")}
            </Button>
            <Button
              id="conflict-btn-load"
              onClick={() => {
                const onLoad = conflict.onLoad;
                closeConflictDialog(false);
                onLoad?.();
              }}
            >
              {t("conflict.loadDisk")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
