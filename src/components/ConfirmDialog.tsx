import { useLayoutEffect, useRef, type RefObject } from "react";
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
import { settleConfirmModal, useDialogStore, type ConfirmDialogOptions } from "@/store";

function ConfirmDialogInner({
  options,
  cancelBtnRef,
  primaryBtnRef,
}: {
  options: ConfirmDialogOptions;
  cancelBtnRef: RefObject<HTMLButtonElement | null>;
  primaryBtnRef: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useI18n();

  useLayoutEffect(() => {
    (options.danger ? cancelBtnRef.current : primaryBtnRef.current)?.focus();
  }, [options, cancelBtnRef, primaryBtnRef]);

  return (
    <>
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
          {options.cancelText || t("common.cancel")}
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
          {t("common.viewDiff")}
        </Button>
        <Button
          id="confirm-btn-secondary"
          variant="outline"
          className={options.secondaryText ? undefined : "hidden"}
          onClick={() => settleConfirmModal("secondary")}
        >
          {options.secondaryText || t("common.dontSave")}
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
    </>
  );
}

export function ConfirmDialog() {
  const confirm = useDialogStore((s) => s.confirm);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const primaryBtnRef = useRef<HTMLButtonElement>(null);
  const options = confirm?.options;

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
        initialFocus={options.danger ? cancelBtnRef : primaryBtnRef}
      >
        <ConfirmDialogInner
          options={options}
          cancelBtnRef={cancelBtnRef}
          primaryBtnRef={primaryBtnRef}
        />
      </DialogContent>
    </Dialog>
  );
}
