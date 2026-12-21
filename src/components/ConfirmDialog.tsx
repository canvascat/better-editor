import { useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { settleConfirmModal, useDialogStore } from "@/store";

export function ConfirmDialog() {
  const confirm = useDialogStore((s) => s.confirm);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const primaryBtnRef = useRef<HTMLButtonElement>(null);
  const options = confirm?.options;

  useLayoutEffect(() => {
    if (!options) return;
    (options.danger ? cancelBtnRef.current : primaryBtnRef.current)?.focus();
  }, [options]);

  if (!options) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) settleConfirmModal("cancel");
      }}
    >
      <DialogContent
        id="confirm-dialog"
        hideClose
        overlayClassName="z-[60]"
        className="z-[60] max-w-[440px]"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (options.danger ? cancelBtnRef.current : primaryBtnRef.current)?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle id="confirm-title">{options.title}</DialogTitle>
          <DialogDescription
            id="confirm-message"
            className="whitespace-pre-line pt-1 leading-relaxed"
          >
            {options.message}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-wrap">
          <Button
            ref={cancelBtnRef}
            id="confirm-btn-cancel"
            variant="outline"
            onClick={() => settleConfirmModal("cancel")}
          >
            {options.cancelText || "取消"}
          </Button>
          <Button
            id="confirm-btn-compare"
            variant="outline"
            className={options.onCompare ? undefined : "hidden"}
            onClick={() => {
              const onCompare = options.onCompare;
              settleConfirmModal("cancel");
              onCompare?.();
            }}
          >
            查看对比
          </Button>
          <Button
            id="confirm-btn-secondary"
            variant="outline"
            className={options.secondaryText ? undefined : "hidden"}
            onClick={() => settleConfirmModal("secondary")}
          >
            {options.secondaryText || "不保存"}
          </Button>
          <Button
            ref={primaryBtnRef}
            id="confirm-btn-primary"
            variant={options.danger ? "destructive" : "default"}
            onClick={() => settleConfirmModal("primary")}
          >
            {options.primaryText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
