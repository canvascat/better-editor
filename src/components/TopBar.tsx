import {
  CircleHelp,
  Code,
  Columns2,
  Command,
  ListTree,
  Maximize2,
  PanelLeft,
  Plus,
  Settings,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { useAppShellHandlers } from "./appShellHandlers";
import { TabBar } from "./TabBar";

const ICON_BTN_CLASS =
  "icon-btn inline-flex size-7 cursor-pointer items-center justify-center gap-[5px] rounded-[var(--ui-radius-sm)] border border-transparent bg-transparent p-0 text-sm text-[var(--ui-text2)] transition-[background-color,color,border-color,box-shadow,opacity,filter,scale] duration-150 hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)] [&.active]:border-[color-mix(in_srgb,var(--ui-accent)_26%,transparent)] [&.active]:bg-[var(--ui-accent-soft)] [&.active]:text-[var(--ui-accent)]";

const PILL_BTN_CLASS =
  "pill-btn inline-flex h-7 cursor-pointer items-center justify-center gap-[5px] rounded-[var(--ui-radius-sm)] border-0 bg-transparent px-2 text-[12.5px] text-[var(--ui-text2)] transition-[background-color,color,border-color,box-shadow,opacity,filter,scale] duration-150 hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)]";

export function TopBar() {
  const { onActivateTab, onCloseTab } = useAppShellHandlers();

  return (
    <header
      id="topbar"
      className="relative flex h-10 shrink-0 items-center justify-between gap-2 px-2.5 select-none [background:var(--ui-topbar-bg)] [transition:opacity_320ms_ease]"
    >
      <div className="topbar-left flex min-w-0 flex-1 items-center gap-1">
        <Button
          id="btn-sidebar"
          variant="ghost"
          size="icon-sm"
          className={ICON_BTN_CLASS}
          title="切换侧栏 (Ctrl+B)"
          aria-label="切换侧栏"
        >
          <PanelLeft className="ui-ico" size={16} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button
          id="btn-peek-chapter"
          variant="ghost"
          size="sm"
          className={PILL_BTN_CLASS}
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
          className={cn(ICON_BTN_CLASS, "shrink-0")}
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
          size="sm"
          className={PILL_BTN_CLASS}
          aria-label="命令面板"
          title="命令面板 (Ctrl+K 或 Ctrl+Shift+P)"
        >
          <Command className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>命令面板</span>
          <Kbd>Ctrl K</Kbd>
        </Button>
        <Button
          id="btn-split"
          variant="ghost"
          size="icon-sm"
          className={ICON_BTN_CLASS}
          title="分屏对照：所见即所得配源码，源码模式配预览 (Ctrl+\)"
          aria-label="左右分屏"
          aria-pressed="false"
        >
          <Columns2 className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button
          id="btn-immersive"
          variant="ghost"
          size="sm"
          className={PILL_BTN_CLASS}
          title="切换沉浸模式 (F11)"
          aria-keyshortcuts="F11"
          aria-label="沉浸"
        >
          <Maximize2 className="ui-ico" size={15} strokeWidth={1.7} aria-hidden="true" />
          <span>沉浸</span>
        </Button>
        <Button
          id="btn-source"
          variant="ghost"
          size="icon-sm"
          className={ICON_BTN_CLASS}
          title="切换源码视图 (Ctrl+/)"
          aria-label="源码视图"
        >
          <Code className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button
          id="btn-publish"
          variant="ghost"
          size="sm"
          className={PILL_BTN_CLASS}
          aria-label="发布与导出"
          title="一稿多发与导出 (Ctrl+Shift+C)"
        >
          <Upload className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>发布 / 导出</span>
        </Button>
        <Button
          id="btn-settings"
          variant="ghost"
          size="icon-sm"
          className={ICON_BTN_CLASS}
          title="设置中心 (Ctrl+,)"
          aria-label="设置中心"
        >
          <Settings className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button
          id="btn-help"
          variant="ghost"
          size="icon-sm"
          className={ICON_BTN_CLASS}
          title="功能说明与快捷键速查 (F1)"
          aria-label="功能说明"
        >
          <CircleHelp className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}
