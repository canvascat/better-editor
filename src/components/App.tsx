import { PanelLeftOpen } from "lucide-react";
import { memo } from "react";
import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/sonner";
import { useViewStore } from "@/store/useStore";
import { AppDialogs } from "./AppDialogs";
import { EditorStage } from "./EditorStage";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";

const DocLoadingBar = memo(function DocLoadingBar() {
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
      <span id="doc-loading-label">正在加载较长文档…</span>
    </div>
  );
});

// 右侧大纲停靠栏独立于舞台与 React 重绘：唯一的 #outline-list 由 syncOutlineDock() 在左右宿主间移动
const OutlineDock = memo(function OutlineDock() {
  return (
    <aside
      id="outline-dock"
      className="hidden"
      tabIndex={-1}
      aria-labelledby="outline-dock-title"
      inert
    >
      <div className="outline-head">
        <h2 id="outline-dock-title">大纲</h2>
        <span data-outline-count className="mr-auto text-xs text-muted-foreground" />
        <button type="button" id="btn-outline-left" title="收回左侧" aria-label="收回左侧">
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
