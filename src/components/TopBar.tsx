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
import { useAppShellHandlers } from "./appShellHandlers";
import { TabBar } from "./TabBar";

export function TopBar() {
  const { onActivateTab, onCloseTab } = useAppShellHandlers();

  return (
    <header id="topbar">
      <div className="topbar-left">
        <button
          id="btn-sidebar"
          type="button"
          className="icon-btn"
          title="切换侧栏 (Ctrl+B)"
          aria-label="切换侧栏"
        >
          <PanelLeft className="ui-ico" size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          id="btn-peek-chapter"
          type="button"
          className="pill-btn"
          title="大纲目录 (Ctrl+J)"
          aria-label="大纲目录"
          aria-haspopup="menu"
          aria-keyshortcuts="Control+J Meta+J"
          aria-expanded="false"
          aria-controls="immersive-peek-host"
        >
          <ListTree className="ui-ico" size={15} strokeWidth={1.7} aria-hidden="true" />
          <span id="chapter-name">大纲目录</span>
          <kbd>Ctrl+J</kbd>
        </button>
        <div id="tabbar" role="tablist" aria-label="打开的文档">
          <TabBar onActivate={onActivateTab} onClose={onCloseTab} />
        </div>
        <button
          id="btn-new-tab"
          type="button"
          className="icon-btn"
          title="新建标签页 (Alt+N / Ctrl+N)"
          aria-label="新建标签页"
        >
          <Plus className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <div className="topbar-drag" aria-hidden="true" />
      </div>
      <div className="topbar-right">
        <button
          id="btn-cmd"
          type="button"
          className="pill-btn"
          aria-label="命令面板"
          title="命令面板 (Ctrl+K 或 Ctrl+Shift+P)"
        >
          <Command className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>命令面板</span>
          <kbd>Ctrl K</kbd>
        </button>
        <button
          id="btn-split"
          type="button"
          className="icon-btn"
          title="分屏对照：所见即所得配源码，源码模式配预览 (Ctrl+\)"
          aria-label="左右分屏"
          aria-pressed="false"
        >
          <Columns2 className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          id="btn-immersive"
          type="button"
          className="pill-btn"
          title="切换沉浸模式 (F11)"
          aria-keyshortcuts="F11"
          aria-label="沉浸"
        >
          <Maximize2 className="ui-ico" size={15} strokeWidth={1.7} aria-hidden="true" />
          <span>沉浸</span>
        </button>
        <button
          id="btn-source"
          type="button"
          className="icon-btn"
          title="切换源码视图 (Ctrl+/)"
          aria-label="源码视图"
        >
          <Code className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          id="btn-publish"
          type="button"
          className="pill-btn"
          aria-label="发布与导出"
          title="一稿多发与导出 (Ctrl+Shift+C)"
        >
          <Upload className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>发布 / 导出</span>
        </button>
        <button
          id="btn-settings"
          type="button"
          className="icon-btn"
          title="设置中心 (Ctrl+,)"
          aria-label="设置中心"
        >
          <Settings className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          id="btn-help"
          type="button"
          className="icon-btn"
          title="功能说明与快捷键速查 (F1)"
          aria-label="功能说明"
        >
          <CircleHelp className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
