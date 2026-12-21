import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { useDialogStore } from "@/store";

export function ProgressDialog() {
  const progress = useDialogStore((s) => s.progress);
  if (!progress.open) return null;

  const pct = Math.max(0, Math.min(100, Math.round(progress.percent)));

  return (
    <Dialog open>
      <DialogContent
        id="progress-dialog"
        hideClose
        overlayClassName="z-[55]"
        className="z-[55] max-w-[360px] gap-3"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle id="prog-title">{progress.title}</DialogTitle>
        </DialogHeader>
        <div id="prog-text" className="text-xs text-muted-foreground">
          {progress.text}
        </div>
        <Progress value={pct} indicatorId="prog-fill" />
        <div id="prog-pct" className="text-right font-mono text-xs text-muted-foreground">
          {pct}%
        </div>
      </DialogContent>
    </Dialog>
  );
}
