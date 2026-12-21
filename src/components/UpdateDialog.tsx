import { ArrowUpCircle, CheckCircle2, Loader2, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { setUpdateDialogState, useDialogStore, useSettingsStore } from "@/store";
import { openProjectRepo } from "@/ui/projectShare";
import {
  fmtVer,
  toggleAutoCheckUpdate,
  triggerApplyPwaUpdate,
  triggerRecheckUpdate,
} from "@/ui/updateDialog";

export function UpdateDialog() {
  const update = useDialogStore((s) => s.update);
  const autoCheckUpdate = useSettingsStore((s) => s.settings.autoCheckUpdate !== false);
  if (!update.open) return null;

  const { checking, busy, info } = update;
  const hasUpdate = Boolean(info?.hasUpdate);
  const state = checking ? "checking" : hasUpdate ? "available" : "current";
  const curText = fmtVer(info?.currentVersion);
  const title = checking ? "正在检查更新" : (info?.title ?? "离线缓存就绪");
  const status = checking ? "正在核对最新离线版本…" : (info?.message ?? "");

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) setUpdateDialogState({ open: false });
      }}
    >
      <DialogContent id="update-dialog" data-state={state} className="max-w-[460px]">
        <DialogHeader>
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
              {checking ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : hasUpdate ? (
                <ArrowUpCircle className="h-5 w-5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1 space-y-1" aria-live="polite" aria-atomic="true">
              <DialogTitle id="upd-title">{title}</DialogTitle>
              <DialogDescription id="upd-status" className="leading-relaxed">
                {status}
              </DialogDescription>
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                <span>
                  当前版本{" "}
                  <strong id="upd-current" className="font-medium text-foreground">
                    {curText}
                  </strong>
                </span>
                <Badge variant="secondary" className="text-[11px] font-normal">
                  离线 PWA
                </Badge>
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-secondary/40 px-3 py-2">
          <label
            htmlFor="upd-auto-check"
            className="flex cursor-pointer items-center gap-2.5 text-xs text-foreground"
          >
            <Switch
              id="upd-auto-check"
              checked={autoCheckUpdate}
              onCheckedChange={(checked) => toggleAutoCheckUpdate(checked)}
            />
            <span>启动时自动检查更新</span>
          </label>
          <Button id="upd-star" size="sm" variant="ghost" onClick={() => void openProjectRepo()}>
            <Star className="h-3.5 w-3.5" aria-hidden="true" />
            <span>GitHub Star</span>
          </Button>
        </div>

        <DialogFooter>
          <Button
            id="upd-recheck"
            variant="outline"
            disabled={busy}
            className={cn((checking || hasUpdate) && "hidden")}
            onClick={triggerRecheckUpdate}
          >
            重新检查
          </Button>
          <Button
            id="upd-later"
            variant="outline"
            disabled={busy}
            onClick={() => setUpdateDialogState({ open: false })}
          >
            {hasUpdate ? "稍后" : "关闭"}
          </Button>
          <Button
            id="upd-primary"
            disabled={busy}
            className={cn((checking || !hasUpdate) && "hidden")}
            onClick={triggerApplyPwaUpdate}
          >
            {busy ? "正在应用更新…" : "刷新并更新"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
