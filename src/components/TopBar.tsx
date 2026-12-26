import {
  Code,
  Columns2,
  Command,
  ListTree,
  Maximize2,
  PanelLeft,
  Plus,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { useViewStore } from "@/store/useStore";
import { useAppShellHandlers } from "./appShellHandlers";
import { TabBar } from "./TabBar";

const TOOLBAR_ACTIVE_CLASS = "[&.active]:bg-accent [&.active]:text-accent-foreground";

function SidebarToggleButton() {
  const sidebarOpen = useViewStore((s) => s.sidebarOpen);
  return (
    <Button
      id="btn-sidebar"
      variant="ghost"
      size="icon-sm"
      className={cn(TOOLBAR_ACTIVE_CLASS, sidebarOpen && "active")}
      title="切换侧栏 (Ctrl+B)"
      aria-label="切换侧栏"
    >
      <PanelLeft className="ui-ico" size={16} strokeWidth={1.75} aria-hidden="true" />
    </Button>
  );
}

function ModeToggleButtons() {
  const displaySplit = useViewStore((s) => s.displaySplit);
  const displaySource = useViewStore((s) => s.displaySource);
  const immersiveMode = useViewStore((s) => s.immersiveMode);
  return (
    <>
      <Button
        id="btn-split"
        variant="ghost"
        size="icon-sm"
        className={cn(TOOLBAR_ACTIVE_CLASS, displaySplit && "active")}
        title="分屏对照：所见即所得配源码，源码模式配预览 (Ctrl+\)"
        aria-label="左右分屏"
        aria-pressed={displaySplit}
      >
        <Columns2 className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <Button
        id="btn-immersive"
        variant="ghost"
        size="icon-sm"
        className={TOOLBAR_ACTIVE_CLASS}
        title={immersiveMode ? "退出沉浸模式 (F11)" : "切换沉浸模式 (F11)"}
        aria-keyshortcuts="F11"
        aria-label={immersiveMode ? "退出沉浸" : "沉浸"}
        aria-pressed={immersiveMode}
      >
        <Maximize2 className="ui-ico" size={15} strokeWidth={1.7} aria-hidden="true" />
      </Button>
      <Button
        id="btn-source"
        variant="ghost"
        size="icon-sm"
        className={cn(TOOLBAR_ACTIVE_CLASS, displaySource && "active")}
        title="切换源码视图 (Ctrl+/)"
        aria-label="源码视图"
        aria-pressed={displaySource}
      >
        <Code className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
      </Button>
    </>
  );
}

export function TopBar() {
  const { onActivateTab, onCloseTab } = useAppShellHandlers();

  return (
    <header
      id="topbar"
      className="relative flex h-10 shrink-0 items-center justify-between gap-2 px-2.5 select-none [background:var(--ui-topbar-bg)] [transition:opacity_320ms_ease]"
    >
      <div className="topbar-left flex min-w-0 flex-1 items-center gap-1">
        <SidebarToggleButton />
        <Button
          id="btn-peek-chapter"
          variant="ghost"
          size="sm"
          className={TOOLBAR_ACTIVE_CLASS}
          title="大纲目录 (Ctrl+J)"
          aria-label="大纲目录"
          aria-haspopup="menu"
          aria-keyshortcuts="Control+J Meta+J"
          aria-expanded="false"
          aria-controls="immersive-peek-host"
        >
          <ListTree className="ui-ico" size={15} strokeWidth={1.7} aria-hidden="true" />
          <span id="chapter-name">大纲目录</span>
          <Kbd>Ctrl+J</Kbd>
        </Button>
        <div
          id="tabbar"
          role="tablist"
          aria-label="打开的文档"
          className="flex min-w-0 items-center gap-1 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <TabBar onActivate={onActivateTab} onClose={onCloseTab} />
        </div>
        <Button
          id="btn-new-tab"
          variant="ghost"
          size="icon-sm"
          className={cn(TOOLBAR_ACTIVE_CLASS, "shrink-0")}
          title="新建标签页 (Alt+N / Ctrl+N)"
          aria-label="新建标签页"
        >
          <Plus className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <div className="topbar-drag min-w-6 flex-1 self-stretch" aria-hidden="true" />
      </div>
      <div className="topbar-right flex shrink-0 items-center gap-[5px]">
        <Button
          id="btn-cmd"
          variant="ghost"
          size="icon-sm"
          className={TOOLBAR_ACTIVE_CLASS}
          aria-label="命令面板"
          title="命令面板 (Ctrl+K 或 Ctrl+Shift+P)"
        >
          <Command className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <ModeToggleButtons />
        <Button
          id="btn-publish"
          variant="ghost"
          size="icon-sm"
          className={TOOLBAR_ACTIVE_CLASS}
          aria-label="发布 / 导出"
          title="发布 / 导出：一稿多发与导出 (Ctrl+Shift+C)"
        >
          <Upload className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}
