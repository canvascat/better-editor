import { memo } from "react";
import { FilePlus2, FolderOpen, FolderPlus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useViewStore } from "@/store/useStore";

const SIDEBAR_TABS = [
  { id: "files", label: "文件" },
  { id: "outline", label: "大纲" },
  { id: "search", label: "搜索" },
] as const;

function SidebarTabs() {
  const sidebarPane = useViewStore((s) => s.sidebarPane);

  return (
    <Tabs value={sidebarPane}>
      <TabsList className="sidebar-tabs grid w-full grid-cols-3" aria-label="侧栏内容">
        {SIDEBAR_TABS.map((tab) => {
          const active = sidebarPane === tab.id;
          return (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              className={cn("stab", active && "active")}
              data-pane={tab.id}
            >
              {tab.label}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}

export const Sidebar = memo(function Sidebar() {
  return (
    <>
      <aside id="sidebar">
        <div className="workspace-head">
          <span id="workspace-dir" title="">
            未打开文件夹
          </span>
          <Button
            id="btn-open-folder"
            variant="ghost"
            size="icon-sm"
            className="icon-btn"
            title="打开文件夹"
            aria-label="打开文件夹"
          >
            <FolderOpen className="ui-ico" size={16} strokeWidth={1.7} aria-hidden="true" />
          </Button>
        </div>

        <SidebarTabs />

        <section id="pane-files" className="spane">
          <div className="pane-actions">
            <Button
              id="btn-open-folder-pane"
              variant="outline"
              size="sm"
              className="mini-btn"
              title="打开本地文件夹 (Ctrl+O / Alt+O)"
            >
              打开目录
            </Button>
            <Button
              id="btn-new-file"
              variant="outline"
              size="sm"
              className="mini-btn"
              title="在当前目录新建文档"
            >
              新建
            </Button>
            <Button
              id="btn-new-folder"
              variant="outline"
              size="sm"
              className="mini-btn icon-mini-btn"
              title="在当前目录新建文件夹"
              aria-label="新建文件夹"
            >
              <FolderPlus className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </div>
          <ul id="file-tree" className="tree-list" />
        </section>

        <section id="pane-outline" className="spane hidden">
          <ul id="outline-list" className="outline-list" />
        </section>

        <section id="pane-search" className="spane hidden">
          <div className="search-box">
            <Input
              id="ws-search-input"
              type="search"
              placeholder="搜索此文件夹，按回车确认"
              aria-label="全文件夹搜索"
              className="h-7 text-xs"
            />
            <div id="ws-search-meta" className="search-meta">
              输入关键词检索整个目录
            </div>
          </div>
          <ul id="ws-search-results" className="search-list" />
        </section>
      </aside>

      <div
        id="sidebar-resizer"
        className="sidebar-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="拖拽调整侧栏宽度（双击重置）"
        title="拖动调整侧栏宽度 · 双击重置默认"
      />
    </>
  );
});

export const TreeContextMenu = memo(function TreeContextMenu() {
  return (
    <div
      id="tree-context-menu"
      className="floating-menu context-menu hidden"
      role="menu"
      aria-label="文件树操作"
    >
      <Button
        variant="ghost"
        size="sm"
        className="ctx-item w-full justify-start"
        role="menuitem"
        data-tree-act="new-file"
      >
        <FilePlus2 className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>新建文档</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="ctx-item w-full justify-start"
        role="menuitem"
        data-tree-act="new-dir"
      >
        <FolderPlus className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>新建文件夹</span>
      </Button>
      <Separator className="my-1" />
      <Button
        variant="ghost"
        size="sm"
        className="ctx-item w-full justify-start"
        role="menuitem"
        data-tree-act="rename"
      >
        <Pencil className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>重命名</span>
      </Button>
      <Separator className="my-1" />
      <Button
        variant="ghost"
        size="sm"
        className="ctx-item danger w-full justify-start"
        role="menuitem"
        data-tree-act="delete"
      >
        <Trash2 className="ui-ico" size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>删除</span>
      </Button>
    </div>
  );
});
