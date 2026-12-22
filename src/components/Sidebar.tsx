import { memo } from "react";
import { FilePlus2, FolderOpen, FolderPlus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { resetTreeContextMenuState, setTreeContextMenuState } from "@/store/dialogStore";
import { useDialogStore, useViewStore, useWorkspaceStore } from "@/store/useStore";
import { prepareTreeContextMenu, runTreeContextMenuAction } from "@/ui/fileTree";

const SIDEBAR_TABS = [
  { id: "files", label: "文件" },
  { id: "outline", label: "大纲" },
  { id: "search", label: "搜索" },
] as const;

function SidebarTabs() {
  const sidebarPane = useViewStore((s) => s.sidebarPane);

  return (
    <Tabs value={sidebarPane}>
      <TabsList
        className="sidebar-tabs mx-2.5 mb-1.5 flex h-auto gap-0.5 rounded-[var(--ui-radius-md)] bg-[var(--ui-hover)] p-[3px]"
        aria-label="侧栏内容"
      >
        {SIDEBAR_TABS.map((tab) => {
          const active = sidebarPane === tab.id;
          return (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              className={cn(
                "stab min-w-0 flex-1 px-0.5 data-[state=active]:bg-[var(--ui-sheet)] data-[state=active]:font-semibold data-[state=active]:text-[var(--ui-accent)] data-[state=active]:shadow-[0_1px_2px_var(--ui-border)]",
                active ? "active" : "hover:bg-[color-mix(in_srgb,var(--ui-sheet)_45%,transparent)]",
              )}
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

// 隔离文件树指令式 DOM 节点，避免右键菜单状态变化影响已渲染的 <li>
const FileTreePaneContent = memo(function FileTreePaneContent() {
  return (
    <>
      <div
        className="pane-actions mx-2.5 mt-0.5 mb-1 flex items-center gap-1"
        onContextMenu={(e) => e.stopPropagation()}
      >
        <Button
          id="btn-open-folder-pane"
          variant="outline"
          size="sm"
          className="h-[26px] min-w-0 flex-1 rounded-[var(--ui-radius-sm)] border border-transparent bg-[color-mix(in_srgb,var(--ui-sheet)_52%,transparent)] px-1.5 text-xs text-[var(--ui-text2)] hover:border-[var(--ui-border)] hover:bg-[var(--ui-sheet)] hover:text-[var(--ui-text)] active:scale-[0.97]"
          title="打开本地文件夹 (Ctrl+O / Alt+O)"
        >
          打开目录
        </Button>
        <Button
          id="btn-new-file"
          variant="outline"
          size="sm"
          className="h-[26px] min-w-0 flex-1 rounded-[var(--ui-radius-sm)] border border-transparent bg-[color-mix(in_srgb,var(--ui-sheet)_52%,transparent)] px-1.5 text-xs text-[var(--ui-text2)] hover:border-[var(--ui-border)] hover:bg-[var(--ui-sheet)] hover:text-[var(--ui-text)] active:scale-[0.97]"
          title="在当前目录新建文档"
        >
          新建
        </Button>
        <Button
          id="btn-new-folder"
          variant="outline"
          size="sm"
          className="h-[26px] w-7 flex-none rounded-[var(--ui-radius-sm)] border border-transparent bg-[color-mix(in_srgb,var(--ui-sheet)_52%,transparent)] p-0 text-xs text-[var(--ui-text2)] hover:border-[var(--ui-border)] hover:bg-[var(--ui-sheet)] hover:text-[var(--ui-text)] active:scale-[0.97]"
          title="在当前目录新建文件夹"
          aria-label="新建文件夹"
        >
          <FolderPlus className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>
      <ul id="file-tree" className="tree-list" />
    </>
  );
});

function FileTreePane() {
  const workspaceDir = useWorkspaceStore((s) => s.workspaceDir);
  const treeMenu = useDialogStore((s) => s.treeMenu);
  const hasItem = Boolean(treeMenu.itemPath && treeMenu.itemKind);

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open) setTreeContextMenuState({ open: true });
        else resetTreeContextMenuState();
      }}
    >
      <ContextMenuTrigger asChild disabled={!workspaceDir}>
        <section
          id="pane-files"
          className="spane flex min-h-0 flex-1 flex-col overflow-y-auto"
          onContextMenu={(e) => {
            if (!workspaceDir) return;
            if ((e.target as HTMLElement | null)?.closest("#file-tree li[data-path]")) return;
            prepareTreeContextMenu(workspaceDir, null, null);
          }}
        >
          <FileTreePaneContent />
        </section>
      </ContextMenuTrigger>
      <ContextMenuContent id="tree-context-menu" aria-label="文件树操作">
        <ContextMenuItem
          data-tree-act="new-file"
          onSelect={() => void runTreeContextMenuAction("new-file")}
        >
          <FilePlus2 aria-hidden="true" />
          <span>新建文档</span>
        </ContextMenuItem>
        <ContextMenuItem
          data-tree-act="new-dir"
          onSelect={() => void runTreeContextMenuAction("new-dir")}
        >
          <FolderPlus aria-hidden="true" />
          <span>新建文件夹</span>
        </ContextMenuItem>
        {hasItem && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              data-tree-act="rename"
              onSelect={() => void runTreeContextMenuAction("rename")}
            >
              <Pencil aria-hidden="true" />
              <span>重命名</span>
              <ContextMenuShortcut>F2</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              data-tree-act="delete"
              onSelect={() => void runTreeContextMenuAction("delete")}
            >
              <Trash2 aria-hidden="true" />
              <span>删除</span>
              <ContextMenuShortcut>Del</ContextMenuShortcut>
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

export const Sidebar = memo(function Sidebar() {
  return (
    <>
      <aside
        id="sidebar"
        className="flex w-[clamp(180px,var(--sidebar-width,248px),45vw)] shrink-0 flex-col pr-[2px] pl-[7px] select-none"
      >
        <div className="workspace-head mt-1 mr-2.5 mb-1.5 ml-3.5 flex items-center justify-between gap-1.5">
          <span
            id="workspace-dir"
            title=""
            className="truncate text-[13.5px] font-semibold text-[var(--ui-heading)]"
          >
            未打开文件夹
          </span>
          <Button
            id="btn-open-folder"
            variant="ghost"
            size="icon-sm"
            className="icon-btn inline-flex size-7 flex-none cursor-pointer items-center justify-center gap-[5px] rounded-[var(--ui-radius-sm)] border border-transparent bg-transparent p-0 text-sm text-[var(--ui-text2)] transition-[background-color,color,border-color,box-shadow,opacity,filter,scale] duration-150 hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)] [&.active]:border-[color-mix(in_srgb,var(--ui-accent)_26%,transparent)] [&.active]:bg-[var(--ui-accent-soft)] [&.active]:text-[var(--ui-accent)]"
            title="打开文件夹"
            aria-label="打开文件夹"
          >
            <FolderOpen className="ui-ico" size={16} strokeWidth={1.7} aria-hidden="true" />
          </Button>
        </div>

        <SidebarTabs />

        <FileTreePane />

        <section
          id="pane-outline"
          className="spane flex min-h-0 flex-1 flex-col overflow-y-auto hidden"
        >
          <ul id="outline-list" className="outline-list" />
        </section>

        <section
          id="pane-search"
          className="spane flex min-h-0 flex-1 flex-col overflow-y-auto hidden"
        >
          <div className="search-box border-b border-[var(--ui-border)] p-2">
            <Input
              id="ws-search-input"
              type="search"
              placeholder="搜索此文件夹，按回车确认"
              aria-label="全文件夹搜索"
              className="h-7 border-[var(--ui-border2)] bg-[var(--ui-input-bg)] px-[9px] text-[12.5px] text-[var(--ui-text)]"
            />
            <div
              id="ws-search-meta"
              className="search-meta mt-[5px] text-[11.5px] text-[var(--ui-muted)]"
            >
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
