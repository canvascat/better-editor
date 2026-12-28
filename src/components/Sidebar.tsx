import { memo, useRef } from "react";
import { FilePlus2, FolderPlus, PanelRightOpen, Pencil, Trash2 } from "lucide-react";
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
import { bridge } from "@/services/bridge";
import {
  dialogStore,
  resetTreeContextMenuState,
  setTreeContextMenuState,
} from "@/store/dialogStore";
import { useDialogStore, useViewStore, useWorkspaceStore } from "@/store/useStore";
import {
  clearTreeContextTarget,
  executeTreeContextMenuAction,
  notifyTreeInteractionEnd,
  prepareTreeContextMenu,
  type TreeContextMenuActionTarget,
} from "@/ui/fileTree";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";

const SIDEBAR_TABS = [
  { id: "files", label: "文件" },
  { id: "outline", label: "大纲" },
  { id: "search", label: "搜索" },
] as const;

function SidebarTabs() {
  const sidebarPane = useViewStore((s) => s.sidebarPane);
  const outlineFitsRight = useViewStore((s) => s.outlineFitsRight);

  return (
    <Tabs value={sidebarPane}>
      <TabsList
        className="sidebar-tabs mx-2.5 mb-1.5 flex h-auto gap-0.5 rounded-[var(--ui-radius-md)] bg-[var(--ui-hover)] p-[3px]"
        aria-label="侧栏内容"
      >
        {SIDEBAR_TABS.map((tab) => {
          const hiddenOutline = tab.id === "outline" && outlineFitsRight;
          const active = !hiddenOutline && sidebarPane === tab.id;
          return (
            <TabsTrigger
              key={tab.id}
              id={`tab-${tab.id}`}
              value={tab.id}
              aria-controls={`pane-${tab.id}`}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className={cn(
                "stab min-w-0 flex-1 px-0.5 data-[state=active]:bg-[var(--ui-sheet)] data-[state=active]:font-semibold data-[state=active]:text-[var(--ui-accent)] data-[state=active]:shadow-[0_1px_2px_var(--ui-border)]",
                active ? "active" : "hover:bg-[color-mix(in_srgb,var(--ui-sheet)_45%,transparent)]",
                hiddenOutline && "hidden",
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

// 隔离文件树与大纲列表的指令式 DOM 节点，避免 React 重绘干扰跨容器移动或已渲染的 <li>
const FileTreePaneContent = memo(function FileTreePaneContent() {
  return <ul id="file-tree" className="tree-list" />;
});

const OutlineListMount = memo(function OutlineListMount() {
  return <ul id="outline-list" className="outline-list" aria-label="文档大纲" />;
});

function FileTreePane() {
  const workspaceDir = useWorkspaceStore((s) => s.workspaceDir);
  const workspaceReadOnly = useWorkspaceStore((s) => s.workspaceReadOnly);
  const treeMenu = useDialogStore((s) => s.treeMenu);
  const hasItem = Boolean(treeMenu.itemPath && treeMenu.itemKind);
  const pendingActionRef = useRef<{
    act: "new-file" | "new-dir" | "rename" | "delete";
    target: TreeContextMenuActionTarget;
  } | null>(null);

  const queueMenuAction = (act: "new-file" | "new-dir" | "rename" | "delete") => {
    const { targetDir, itemPath, itemKind } = dialogStore.getState().treeMenu;
    pendingActionRef.current = { act, target: { targetDir, itemPath, itemKind } };
  };

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open) setTreeContextMenuState({ open: true });
        else {
          resetTreeContextMenuState();
          clearTreeContextTarget();
          notifyTreeInteractionEnd();
        }
      }}
    >
      <ContextMenuTrigger asChild disabled={!workspaceDir || workspaceReadOnly}>
        <section
          id="pane-files"
          className="spane flex min-h-0 flex-1 flex-col overflow-y-auto"
          onContextMenu={(e) => {
            if (!workspaceDir || workspaceReadOnly) return;
            if ((e.target as HTMLElement | null)?.closest("#file-tree li[data-path]")) return;
            prepareTreeContextMenu(workspaceDir, null, null);
          }}
        >
          <FileTreePaneContent />
        </section>
      </ContextMenuTrigger>
      <ContextMenuContent
        id="tree-context-menu"
        aria-label="文件树操作"
        onCloseAutoFocus={(e) => {
          const pending = pendingActionRef.current;
          if (!pending) return;
          pendingActionRef.current = null;
          e.preventDefault();
          void executeTreeContextMenuAction(pending.act, pending.target);
        }}
      >
        <ContextMenuItem data-tree-act="new-file" onSelect={() => queueMenuAction("new-file")}>
          <FilePlus2 aria-hidden="true" />
          <span>新建文档</span>
        </ContextMenuItem>
        <ContextMenuItem data-tree-act="new-dir" onSelect={() => queueMenuAction("new-dir")}>
          <FolderPlus aria-hidden="true" />
          <span>新建文件夹</span>
        </ContextMenuItem>
        {hasItem && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem data-tree-act="rename" onSelect={() => queueMenuAction("rename")}>
              <Pencil aria-hidden="true" />
              <span>重命名</span>
              <ContextMenuShortcut>F2</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              data-tree-act="delete"
              onSelect={() => queueMenuAction("delete")}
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
  const fsSupported = bridge.isFsApiSupported();
  return (
    <>
      <aside
        id="sidebar"
        className="flex w-[clamp(180px,var(--sidebar-width,var(--boot-sidebar-width,248px)),45vw)] shrink-0 flex-col pr-[2px] pl-[7px] select-none"
      >
        <div className="workspace-head mt-1 mr-2 mb-1.5 ml-2 flex items-center">
          <WorkspaceSwitcher />
        </div>

        <SidebarTabs />

        <FileTreePane />

        <section
          id="pane-outline"
          role="tabpanel"
          aria-labelledby="tab-outline"
          className="spane flex min-h-0 flex-1 flex-col overflow-y-auto hidden"
        >
          <div className="outline-head">
            <span data-outline-count className="mr-auto text-xs text-muted-foreground" />
            <button type="button" id="btn-outline-right" title="停靠到右侧" aria-label="停靠到右侧">
              <PanelRightOpen className="size-4" aria-hidden="true" />
            </button>
          </div>
          <OutlineListMount />
        </section>

        <section
          id="pane-search"
          role="tabpanel"
          aria-labelledby="tab-search"
          className="spane flex min-h-0 flex-1 flex-col overflow-y-auto hidden"
        >
          <div className="search-box border-b border-[var(--ui-border)] p-2">
            <Input
              id="ws-search-input"
              type="search"
              placeholder={fsSupported ? "搜索此文件夹，按回车确认" : "搜索当前工作区，按回车确认"}
              aria-label={fsSupported ? "全文件夹搜索" : "全工作区搜索"}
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
