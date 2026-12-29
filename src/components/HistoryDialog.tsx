import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { useDialogStore } from "@/store";
import { handleHistoryDialogClosed, runHistoryAction, selectHistoryByTs } from "@/ui/historyDialog";
import { DiffViewer } from "./DiffViewer";

export function HistoryDialog() {
  const { t, locale } = useI18n();
  const history = useDialogStore((s) => s.history);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  if (!history.open) return null;

  const { busy, snaps, selectedTs, identical, diffData, statusMessage } = history;
  const actionsDisabled = busy || selectedTs === null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          if (busy) return;
          handleHistoryDialogClosed();
        }
      }}
    >
      <DialogContent
        id="history-dialog"
        hideClose
        className="flex max-h-[85vh] max-w-4xl flex-col gap-3 overflow-hidden"
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (busy) e.preventDefault();
        }}
        onOpenAutoFocus={(e) => {
          // 防止 Radix 异步抢焦点回关闭按钮，保留用户的键盘方向键导航焦点
          e.preventDefault();
        }}
      >
        <DialogHeader className="flex-row items-center justify-between space-y-0">
          <DialogTitle id="hist-title">{t("history.title")}</DialogTitle>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-close-dialog="history-dialog"
            disabled={busy}
            onClick={() => handleHistoryDialogClosed()}
          >
            {t("common.close")}
          </Button>
        </DialogHeader>

        <div className="grid min-h-[300px] flex-1 grid-cols-1 gap-3 overflow-hidden sm:grid-cols-[220px_1fr]">
          <div
            id="hist-list"
            className="flex flex-col gap-1 overflow-y-auto rounded-md border border-border bg-secondary/30 p-1.5"
          >
            {snaps.map((snap, idx) => {
              const selected = snap.ts === selectedTs;
              return (
                <button
                  key={snap.ts}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  disabled={busy}
                  aria-pressed={selected}
                  tabIndex={selected ? 0 : -1}
                  className={cn(
                    "hist-item flex w-full flex-col items-start gap-0.5 rounded-sm px-2.5 py-2 text-left text-xs transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50",
                    selected && "sel bg-card font-medium text-foreground shadow-xs",
                  )}
                  onClick={() => void selectHistoryByTs(snap.ts)}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                    e.preventDefault();
                    const nextIdx = e.key === "ArrowUp" ? idx - 1 : idx + 1;
                    const targetSnap = snaps[nextIdx];
                    if (!targetSnap) return;
                    itemRefs.current[nextIdx]?.focus();
                    void selectHistoryByTs(targetSnap.ts);
                  }}
                >
                  <span>{new Date(snap.ts).toLocaleString(locale)}</span>
                  <span className="m-0 text-[11px] leading-[1.6] text-muted-foreground">
                    {(snap.size / 1024).toFixed(1)} KB
                    {idx === 0 ? t("history.latestSuffix") : ""}
                  </span>
                </button>
              );
            })}
          </div>

          <DiffViewer
            id="hist-diff"
            className="min-h-0 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-xs"
            diffData={diffData}
            statusMessage={statusMessage}
          />
        </div>

        <Separator />

        <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground">{t("history.legend")}</span>
          <div className="flex items-center gap-2">
            <Button
              id="btn-hist-clear"
              variant="outline"
              disabled={actionsDisabled}
              onClick={() => void runHistoryAction("clear")}
            >
              {t("history.clearBtn")}
            </Button>
            <Button
              id="btn-hist-restore"
              disabled={actionsDisabled || identical}
              onClick={() => void runHistoryAction("restore")}
            >
              {t("history.restoreBtn")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
