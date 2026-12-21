import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { renderDiffHtml } from "@/ui/historyDialog";

export interface DiffViewerProps {
  id?: string;
  className?: string;
  diffData: { oldText: string; newText: string } | null;
  statusMessage?: string;
}

export function DiffViewer({ id, className, diffData, statusMessage }: DiffViewerProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    if (diffData) {
      renderDiffHtml(container, diffData.oldText, diffData.newText);
    } else if (statusMessage) {
      const tip = document.createElement("div");
      tip.className = "empty-tip";
      tip.setAttribute("role", "status");
      tip.textContent = statusMessage;
      container.replaceChildren(tip);
    } else {
      container.replaceChildren();
    }
  }, [diffData, statusMessage]);

  return <div ref={ref} id={id} className={cn("diff-view", className)} />;
}
