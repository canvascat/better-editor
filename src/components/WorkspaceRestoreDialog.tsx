import { useLayoutEffect, useRef } from "react";
import { FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { closeWorkspaceRestoreModal, setWorkspaceRestoreBusy, useDialogStore } from "@/store";

export function WorkspaceRestoreDialog() {
  const { t } = useI18n();
  const state = useDialogStore((s) => s.workspaceRestore);
  const resumeBtnRef = useRef<HTMLButtonElement>(null);
  const { open, workspace, busy, onResume, onPickOther } = state;

  useLayoutEffect(() => {
    if (!open || !workspace) return;
    resumeBtnRef.current?.focus();
  }, [open, workspace]);

  if (!open || !workspace) return null;

  const handleResume = () => {
    if (busy || !onResume) return;
    setWorkspaceRestoreBusy(true);
    // 在 click 调用栈内同步触发 onResume，确保保留 Chromium 用户手势以调起目录授权弹窗
    void onResume().finally(() => {
      setWorkspaceRestoreBusy(false);
      closeWorkspaceRestoreModal();
    });
  };

  const handlePickOther = () => {
    if (busy) return;
    const pick = onPickOther;
    closeWorkspaceRestoreModal();
    // 同步调用 pickFolder，保留 Chromium 用户手势以调起 showDirectoryPicker
    void pick?.();
  };

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !busy) closeWorkspaceRestoreModal();
      }}
    >
      <DialogContent
        id="ws-restore-dialog"
        hideClose
        overlayClassName="z-[60]"
        className="z-[60] max-w-[440px]"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          resumeBtnRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle id="ws-restore-title" className="flex items-center gap-2">
            <FolderOpen className="size-4 shrink-0 text-[var(--ui-accent)]" aria-hidden="true" />
            <span>{t("restore.title")}</span>
          </DialogTitle>
          <DialogDescription id="ws-restore-message" className="pt-1 leading-relaxed break-all">
            {t("restore.message", { name: workspace.name })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-wrap">
          <Button
            id="ws-restore-btn-cancel"
            variant="ghost"
            disabled={busy}
            onClick={() => closeWorkspaceRestoreModal()}
          >
            {t("restore.cancel")}
          </Button>
          <Button
            id="ws-restore-btn-other"
            variant="outline"
            disabled={busy}
            onClick={handlePickOther}
          >
            {t("restore.pickOther")}
          </Button>
          <Button
            ref={resumeBtnRef}
            id="ws-restore-btn-resume"
            disabled={busy}
            onClick={handleResume}
          >
            {busy ? t("restore.busy") : t("restore.resume", { name: workspace.name })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
