import { memo, useMemo, useState } from "react";
import { Check, ChevronsUpDown, Cloud, Folder, FolderOpen, History, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { isMac, type RecentWorkspaceItem } from "@/services/bridge";
import { useWorkspaceStore } from "@/store/useStore";
import { basename } from "@/ui/paths";
import { useAppShellHandlers } from "./appShellHandlers";

interface SwitcherItem extends RecentWorkspaceItem {
  isCurrent: boolean;
}

export const WorkspaceSwitcher = memo(function WorkspaceSwitcher() {
  const [open, setOpen] = useState(false);
  const workspaceDir = useWorkspaceStore((s) => s.workspaceDir);
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const workspaceKind = useWorkspaceStore((s) => s.workspaceKind);
  const workspaceReadOnly = useWorkspaceStore((s) => s.workspaceReadOnly);
  const workspaceSubtitle = useWorkspaceStore((s) => s.workspaceSubtitle);
  const recentWorkspaces = useWorkspaceStore((s) => s.recentWorkspaces);
  const {
    onPickFolder,
    onOpenCloudWorkspace,
    onCloseFolder,
    onOpenRecentWorkspace,
    onRemoveRecentWorkspace,
    onRefreshRecentWorkspaces,
  } = useAppShellHandlers();

  const currentName = workspaceDir ? basename(workspaceDir) || workspaceDir : "未打开文件夹";
  const openShortcut = isMac() ? "⌘O" : "Ctrl+O";
  const isCloudCurrent = Boolean(workspaceDir && workspaceKind === "github");

  const items = useMemo<SwitcherItem[]>(() => {
    const mapped: SwitcherItem[] = recentWorkspaces.map((item) => {
      const isCurrent = Boolean(
        workspaceDir &&
        (activeWorkspaceId ? item.id === activeWorkspaceId : item.rootPath === workspaceDir),
      );
      return { ...item, isCurrent };
    });

    if (workspaceDir && !mapped.some((item) => item.isCurrent)) {
      mapped.unshift({
        id: activeWorkspaceId ?? `current:${workspaceDir}`,
        kind: workspaceKind ?? "local",
        name: currentName,
        rootPath: workspaceDir,
        readOnly: workspaceReadOnly,
        subtitle: workspaceSubtitle ?? undefined,
        updatedAt: Date.now(),
        isCurrent: true,
      });
    }
    return mapped;
  }, [
    activeWorkspaceId,
    currentName,
    recentWorkspaces,
    workspaceDir,
    workspaceKind,
    workspaceReadOnly,
    workspaceSubtitle,
  ]);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) onRefreshRecentWorkspaces();
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          id="btn-workspace-switcher"
          type="button"
          className="flex h-8 w-full min-w-0 cursor-pointer items-center justify-between gap-1.5 rounded-[var(--ui-radius-sm)] border border-transparent bg-transparent px-2 text-left text-[13.5px] font-semibold text-[var(--ui-heading)] transition-colors hover:bg-[var(--ui-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ui-accent)] data-[state=open]:bg-[var(--ui-hover)]"
          aria-label={workspaceDir ? `切换工作区：${currentName}` : "打开或切换工作区"}
          title={
            workspaceDir
              ? workspaceSubtitle
                ? `${currentName}（${workspaceSubtitle}）`
                : workspaceDir
              : "打开或切换本地文件夹 / 云端仓库 (Ctrl+O / Alt+O)"
          }
        >
          {isCloudCurrent && (
            <Cloud
              className="size-3.5 shrink-0 text-[var(--ui-accent)]"
              strokeWidth={1.85}
              aria-hidden="true"
            />
          )}
          <span id="workspace-dir" title={workspaceDir || ""} className="min-w-0 flex-1 truncate">
            {currentName}
          </span>
          {workspaceDir && workspaceReadOnly && (
            <span
              id="workspace-readonly-badge"
              className="shrink-0 rounded-full bg-[var(--ui-hover)] px-1.5 py-0.5 text-[10px] leading-none font-medium text-[var(--ui-muted)]"
            >
              只读
            </span>
          )}
          <ChevronsUpDown
            className="size-3.5 shrink-0 text-[var(--ui-muted)]"
            strokeWidth={1.8}
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        id="workspace-switcher-menu"
        align="start"
        sideOffset={6}
        className="w-[264px] rounded-xl border border-[var(--ui-border2)] bg-[var(--ui-float)] p-1.5 text-[var(--ui-text)] [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)] [box-shadow:var(--ui-inner-highlight),var(--ui-shadow-md)]"
        aria-label="工作区切换菜单"
      >
        <div className="flex items-center gap-1.5 px-2.5 pt-1 pb-1.5 text-[12px] text-[var(--ui-muted)]">
          <History className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>最近工作区</span>
        </div>

        <div className="flex max-h-[240px] flex-col gap-0.5 overflow-y-auto pb-1">
          {items.length === 0 ? (
            <div className="px-2.5 py-2 text-[12px] text-[var(--ui-muted)]">暂无历史工作区</div>
          ) : (
            items.map((item) => {
              const isCloud = item.kind === "github";
              return item.isCurrent ? (
                <button
                  key={item.id}
                  type="button"
                  data-recent-ws={item.id}
                  data-current="true"
                  aria-current="true"
                  onClick={() => setOpen(false)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-[var(--ui-hover)] px-2.5 py-1.5 text-left text-[13px] font-medium text-[var(--ui-heading)] transition-colors"
                >
                  <Check
                    className="size-3.5 shrink-0 text-[var(--ui-text)]"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5">
                      {isCloud && (
                        <Cloud
                          className="size-3 shrink-0 text-[var(--ui-accent)]"
                          strokeWidth={1.8}
                          aria-hidden="true"
                        />
                      )}
                      <span className="min-w-0 truncate">{item.name}</span>
                      {item.readOnly && (
                        <span className="shrink-0 rounded bg-[color-mix(in_srgb,var(--ui-text)_8%,transparent)] px-1 py-0.5 text-[9.5px] leading-none font-normal text-[var(--ui-muted)]">
                          只读
                        </span>
                      )}
                    </span>
                    {item.subtitle && (
                      <small className="truncate text-[10.5px] font-normal text-[var(--ui-muted)]">
                        {item.subtitle}
                      </small>
                    )}
                  </span>
                  <span className="shrink-0 text-[11.5px] font-normal text-[var(--ui-muted)]">
                    当前
                  </span>
                </button>
              ) : (
                <div
                  key={item.id}
                  className="group flex w-full items-center gap-0.5 rounded-lg transition-colors hover:bg-[var(--ui-hover)]"
                >
                  <button
                    type="button"
                    data-recent-ws={item.id}
                    onClick={() => {
                      setOpen(false);
                      onOpenRecentWorkspace(item.id);
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent px-2.5 py-1.5 text-left text-[13px] text-[var(--ui-text)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ui-accent)]"
                  >
                    {isCloud ? (
                      <Cloud
                        className="size-3.5 shrink-0 text-[var(--ui-accent)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <Folder
                        className="size-3.5 shrink-0 text-[var(--ui-muted)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-center gap-1.5">
                        <span className="min-w-0 truncate">{item.name}</span>
                        {item.readOnly && (
                          <span className="shrink-0 rounded bg-[color-mix(in_srgb,var(--ui-text)_8%,transparent)] px-1 py-0.5 text-[9.5px] leading-none font-normal text-[var(--ui-muted)]">
                            只读
                          </span>
                        )}
                      </span>
                      {item.subtitle && (
                        <small className="truncate text-[10.5px] font-normal text-[var(--ui-muted)]">
                          {item.subtitle}
                        </small>
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-remove-recent-ws={item.id}
                    title="从历史工作区移除"
                    aria-label={`从历史工作区移除 ${item.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveRecentWorkspace(item.id);
                    }}
                    className={cn(
                      "mr-1 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--ui-muted)] opacity-0 transition-[opacity,background-color,color] group-hover:opacity-100 hover:bg-[color-mix(in_srgb,var(--ui-text)_8%,transparent)] hover:text-[var(--ui-text)] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-[var(--ui-accent)]",
                    )}
                  >
                    <X className="size-3" strokeWidth={1.85} aria-hidden="true" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div
          aria-hidden="true"
          className="my-1 border-t border-[color-mix(in_srgb,var(--ui-border)_85%,transparent)]"
        />

        <div className="flex flex-col gap-0.5 pt-0.5">
          <button
            id="btn-open-folder"
            type="button"
            aria-label="打开本地文件夹"
            title="打开本地文件夹 (Ctrl+O / Alt+O)"
            onClick={() => {
              setOpen(false);
              onPickFolder();
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 py-1.5 text-left text-[13px] text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ui-accent)]"
          >
            <FolderOpen
              className="size-3.5 shrink-0 text-[var(--ui-text2)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">打开文件夹…</span>
            <kbd className="shrink-0 font-sans text-[11.5px] text-[var(--ui-muted)]">
              {openShortcut}
            </kbd>
          </button>

          <button
            id="btn-open-cloud"
            type="button"
            aria-label="连接云端仓库"
            title="连接 GitHub 等云端笔记仓库"
            onClick={() => {
              setOpen(false);
              onOpenCloudWorkspace();
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 py-1.5 text-left text-[13px] text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ui-accent)]"
          >
            <Cloud
              className="size-3.5 shrink-0 text-[var(--ui-text2)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">连接云端仓库…</span>
          </button>

          {workspaceDir && (
            <button
              id="btn-close-folder"
              type="button"
              aria-label="关闭当前文件夹"
              title="关闭当前文件夹"
              onClick={() => {
                setOpen(false);
                onCloseFolder();
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 py-1.5 text-left text-[13px] text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ui-accent)]"
            >
              <X
                className="size-3.5 shrink-0 text-[var(--ui-text2)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">关闭工作区</span>
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
});
