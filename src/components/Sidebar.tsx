import { memo, useRef } from "react";
import { FilePlus2, FolderPlus, PanelRightOpen, Pencil, Trash2 } from "lucide-react";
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
import { useI18n } from "@/i18n";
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
  { id: "files", labelKey: "sidebar.tabFiles" },
  { id: "outline", labelKey: "sidebar.tabOutline" },
  { id: "search", labelKey: "sidebar.tabSearch" },
] as const;

function SidebarTabs() {
  const { t } = useI18n();
  const sidebarPane = useViewStore((s) => s.sidebarPane);
  const outlineFitsRight = useViewStore((s) => s.outlineFitsRight);

  return (
    <Tabs value={sidebarPane}>
      <TabsList
        className="sidebar-tabs mx-2.5 mb-1.5 flex h-auto gap-0.5 rounded-[var(--ui-radius-md)] bg-[var(--ui-hover)] p-[3px]"
        aria-label={t("sidebar.tabsLabel")}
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
                "stab min-w-0 flex-1 px-0.5 data-active:bg-[var(--ui-sheet)] data-active:font-semibold data-active:text-[var(--ui-accent)] data-active:shadow-[0_1px_2px_var(--ui-border)]",
                active ? "active" : "hover:bg-[color-mix(in_srgb,var(--ui-sheet)_45%,transparent)]",
                hiddenOutline && "hidden",
              )}
              data-pane={tab.id}
            >
              {t(tab.labelKey)}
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
  const { t } = useI18n();
  return <ul id="outline-list" className="outline-list" aria-label={t("sidebar.outlineLabel")} />;
});

function FileTreePane() {
  const { t } = useI18n();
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
      open={treeMenu.open}
      disabled={!workspaceDir || workspaceReadOnly}
      onOpenChange={(open) => {
        if (open) setTreeContextMenuState({ open: true });
        else {
          resetTreeContextMenuState();
          clearTreeContextTarget();
          notifyTreeInteractionEnd();
        }
      }}
    >
      <ContextMenuTrigger
        render={
          <section
            id="pane-files"
            className="spane flex min-h-0 flex-1 flex-col overflow-y-auto"
            onContextMenu={(e) => {
              if (!workspaceDir || workspaceReadOnly) return;
              if ((e.target as HTMLElement | null)?.closest("#file-tree li[data-path]")) return;
              prepareTreeContextMenu(workspaceDir, null, null);
            }}
          />
        }
      >
        <FileTreePaneContent />
      </ContextMenuTrigger>
      <ContextMenuContent
        id="tree-context-menu"
        aria-label={t("sidebar.treeMenuLabel")}
        finalFocus={() => {
          const pending = pendingActionRef.current;
          if (!pending) return true;
          pendingActionRef.current = null;
          void executeTreeContextMenuAction(pending.act, pending.target);
          return false;
        }}
      >
        <ContextMenuItem data-tree-act="new-file" onClick={() => queueMenuAction("new-file")}>
          <FilePlus2 aria-hidden="true" />
          <span>{t("sidebar.newFile")}</span>
        </ContextMenuItem>
        <ContextMenuItem data-tree-act="new-dir" onClick={() => queueMenuAction("new-dir")}>
          <FolderPlus aria-hidden="true" />
          <span>{t("sidebar.newDir")}</span>
        </ContextMenuItem>
        {hasItem && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem data-tree-act="rename" onClick={() => queueMenuAction("rename")}>
              <Pencil aria-hidden="true" />
              <span>{t("sidebar.rename")}</span>
              <ContextMenuShortcut>F2</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              data-tree-act="delete"
              onClick={() => queueMenuAction("delete")}
            >
              <Trash2 aria-hidden="true" />
              <span>{t("sidebar.delete")}</span>
              <ContextMenuShortcut>Del</ContextMenuShortcut>
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

export const Sidebar = memo(function Sidebar() {
  const { t } = useI18n();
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
          <div className="outline-head mt-0.5 flex min-h-8 flex-none items-center justify-end gap-1.5 pr-1 pl-2.5">
            <span data-outline-count className="mr-auto text-xs text-muted-foreground" />
            <Button
              id="btn-outline-right"
              variant="ghost"
              size="icon-sm"
              className="size-7 shrink-0 text-[var(--ui-text2)] hover:text-foreground"
              title={t("sidebar.outlineDockRight")}
              aria-label={t("sidebar.outlineDockRight")}
            >
              <PanelRightOpen className="size-4" aria-hidden="true" />
            </Button>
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
              placeholder={
                fsSupported
                  ? t("sidebar.searchPlaceholderLocal")
                  : t("sidebar.searchPlaceholderWorkspace")
              }
              aria-label={
                fsSupported ? t("sidebar.searchLabelLocal") : t("sidebar.searchLabelWorkspace")
              }
              className="h-7 border-[var(--ui-border2)] bg-[var(--ui-input-bg)] px-[9px] text-[12.5px] text-[var(--ui-text)]"
            />
            <div
              id="ws-search-meta"
              className="search-meta mt-[5px] text-[11.5px] text-[var(--ui-muted)]"
            >
              {t("sidebar.searchIdle")}
            </div>
          </div>
          <ul id="ws-search-results" className="search-list" />
        </section>
      </aside>

      <div
        id="sidebar-resizer"
        className="sidebar-resizer relative z-[6] -mx-[3px] w-1.5 flex-[0_0_6px] cursor-col-resize bg-transparent after:absolute after:inset-y-0 after:left-[2px] after:w-[2px] after:rounded-[1px] after:bg-primary after:opacity-0 after:transition-opacity after:duration-120 after:content-[''] hover:after:opacity-75 [&.dragging]:after:opacity-75"
        role="separator"
        aria-orientation="vertical"
        aria-label={t("sidebar.resizerLabel")}
        title={t("sidebar.resizerTitle")}
      />
    </>
  );
});
