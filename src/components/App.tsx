import { PanelLeftOpen } from "lucide-react";
import { memo } from "react";
import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/sonner";
import { useI18n } from "@/i18n";
import { useViewStore } from "@/store/useStore";
import { AppDialogs } from "./AppDialogs";
import { EditorStage } from "./EditorStage";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";

const DocLoadingBar = memo(function DocLoadingBar() {
  const { t } = useI18n();
  const loading = useViewStore((s) => s.docLoading);
  return (
    <div
      id="doc-loading-bar"
      className={cn("doc-loading", !loading && "hidden")}
      hidden={!loading}
      role="status"
      aria-live="polite"
    >
      <span className="doc-loading-spinner" aria-hidden="true" />
      <span id="doc-loading-label">{t("app.loadingLongDoc")}</span>
    </div>
  );
});

// 右侧大纲停靠栏独立于舞台与 React 重绘：唯一的 #outline-list 由 syncOutlineDock() 在左右宿主间移动
const OutlineDock = memo(function OutlineDock() {
  const { t } = useI18n();
  return (
    <aside
      id="outline-dock"
      className="hidden"
      tabIndex={-1}
      aria-labelledby="outline-dock-title"
      inert
    >
      <div className="outline-head">
        <h2 id="outline-dock-title">{t("app.outlineTitle")}</h2>
        <span data-outline-count className="mr-auto text-xs text-muted-foreground" />
        <button
          type="button"
          id="btn-outline-left"
          title={t("app.outlineDockLeft")}
          aria-label={t("app.outlineDockLeft")}
        >
          <PanelLeftOpen className="size-4" aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
});

export function App() {
  return (
    <>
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
    </>
  );
}
