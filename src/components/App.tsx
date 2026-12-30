import { Loader2, PanelLeftOpen } from "lucide-react";
import { memo } from "react";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { useViewStore } from "@/store/useStore";
import { AppDialogs } from "./AppDialogs";
import { EditorStage } from "./EditorStage";
import { OutlineList } from "./OutlineList";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";

const DocLoadingBar = memo(function DocLoadingBar() {
  const { t } = useI18n();
  const loading = useViewStore((s) => s.docLoading);
  return (
    <div
      id="doc-loading-bar"
      className={cn(
        "doc-loading pointer-events-none fixed top-[52px] left-1/2 z-[150] inline-flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs leading-normal font-medium whitespace-nowrap text-[var(--ui-text2)] shadow-xs [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)]",
        !loading && "hidden",
      )}
      hidden={!loading}
      role="status"
      aria-live="polite"
    >
      <Loader2
        className="doc-loading-spinner size-3 shrink-0 animate-spin text-primary motion-reduce:animate-none"
        aria-hidden="true"
      />
      <span id="doc-loading-label">{t("app.loadingLongDoc")}</span>
    </div>
  );
});

// 右侧大纲停靠栏：唯一的 #outline-list 由 outlineFitsRight 状态在左右宿主间互斥渲染
const OutlineDock = memo(function OutlineDock() {
  const { t } = useI18n();
  const outlineFitsRight = useViewStore((s) => s.outlineFitsRight);
  const outlineCountText = useViewStore((s) => s.outlineCountText);
  return (
    <aside
      id="outline-dock"
      className="relative z-[6] flex min-h-0 min-w-0 flex-[0_0_var(--outline-dock-width)] flex-col border-l border-border bg-desk px-1.5 outline-none focus-visible:shadow-none focus-visible:outline-none hidden"
      tabIndex={-1}
      aria-labelledby="outline-dock-title"
      inert
    >
      <div className="outline-head mt-0.5 flex min-h-8 flex-none items-center justify-between gap-1.5 px-0.5">
        <h2
          id="outline-dock-title"
          className="m-0 min-w-0 truncate text-[13.5px] leading-[1.4] font-semibold text-[var(--ui-heading)]"
        >
          {t("app.outlineTitle")}
        </h2>
        <span data-outline-count className="mr-auto text-xs text-muted-foreground">
          {outlineCountText}
        </span>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                id="btn-outline-left"
                variant="ghost"
                size="icon-sm"
                className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={t("app.outlineDockLeft")}
              />
            }
          >
            <PanelLeftOpen className="size-4" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>{t("app.outlineDockLeft")}</TooltipContent>
        </Tooltip>
      </div>
      {outlineFitsRight && <OutlineList />}
    </aside>
  );
});

export function App() {
  return (
    <TooltipProvider delay={300}>
      <div id="shell" className="flex h-full flex-col">
        <TopBar />
        <div id="workspace" className="flex min-h-0 flex-1">
          <Sidebar />
          <EditorStage />
          <OutlineDock />
        </div>
        <StatusBar />
      </div>
      <DocLoadingBar />
      <div id="toast" className="contents">
        <Toaster />
      </div>
      <AppDialogs />
    </TooltipProvider>
  );
}
