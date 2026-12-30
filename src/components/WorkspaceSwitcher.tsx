import { memo, useMemo, useState } from "react";
import { BookOpen, Check, ChevronsUpDown, Cloud, FolderOpen, History, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useI18n } from "@/i18n";
import { bridge, isMac, type RecentWorkspaceItem } from "@/services/bridge";
import { useWorkspaceStore } from "@/store/useStore";
import { basename } from "@/ui/paths";
import { useAppShellHandlers } from "./appShellHandlers";
import { WorkspaceKindIcon } from "./WorkspaceKindIcon";

interface SwitcherItem extends RecentWorkspaceItem {
  isCurrent: boolean;
}

export const WorkspaceSwitcher = memo(function WorkspaceSwitcher() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const workspaceDir = useWorkspaceStore((s) => s.workspaceDir);
  const workspaceName = useWorkspaceStore((s) => s.workspaceName);
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const workspaceKind = useWorkspaceStore((s) => s.workspaceKind);
  const workspaceReadOnly = useWorkspaceStore((s) => s.workspaceReadOnly);
  const workspaceSubtitle = useWorkspaceStore((s) => s.workspaceSubtitle);
  const recentWorkspaces = useWorkspaceStore((s) => s.recentWorkspaces);
  const {
    onPickFolder,
    onCreateBrowserWorkspace,
    onOpenCloudWorkspace,
    onCloseFolder,
    onOpenRecentWorkspace,
    onRemoveRecentWorkspace,
    onRefreshRecentWorkspaces,
  } = useAppShellHandlers();

  const fsSupported = bridge.isFsApiSupported();
  const currentName = workspaceDir
    ? workspaceName || basename(workspaceDir) || workspaceDir
    : fsSupported
      ? t("workspace.noFolder")
      : t("workspace.noCloud");
  const openShortcut = isMac() ? "⌘O" : "Ctrl+O";
  const isCloudCurrent = Boolean(workspaceDir && workspaceKind && workspaceKind !== "local");

  const items = useMemo<SwitcherItem[]>(() => {
    const visibleRecents = fsSupported
      ? recentWorkspaces
      : recentWorkspaces.filter((item) => item.kind !== "local");
    const mapped: SwitcherItem[] = visibleRecents.map((item) => {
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
    fsSupported,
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
      <PopoverTrigger
        render={
          <Button
            id="btn-workspace-switcher"
            variant="ghost"
            className="h-8 w-full min-w-0 justify-between px-2 text-left text-[13.5px] font-semibold"
            aria-label={
              workspaceDir
                ? t("workspace.switchLabel", { name: currentName })
                : t("workspace.openOrSwitchLabel")
            }
            title={
              workspaceDir
                ? workspaceSubtitle
                  ? t("workspace.titleWithSubtitle", {
                      name: currentName,
                      subtitle: workspaceSubtitle,
                    })
                  : currentName
                : fsSupported
                  ? t("workspace.openLocalOrCloudTitle")
                  : t("workspace.openCloudSwitcherTitle")
            }
          />
        }
      >
        {isCloudCurrent && workspaceKind && (
          <WorkspaceKindIcon kind={workspaceKind} className="size-3.5 text-muted-foreground" />
        )}
        <span
          id="workspace-dir"
          title={workspaceDir ? currentName : ""}
          className="min-w-0 flex-1 truncate"
        >
          {currentName}
        </span>
        {workspaceDir && workspaceReadOnly && (
          <Badge
            id="workspace-readonly-badge"
            variant="secondary"
            className="shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-[10px] leading-none font-medium text-muted-foreground"
          >
            {t("workspace.readOnly")}
          </Badge>
        )}
        <ChevronsUpDown
          className="size-3.5 shrink-0 text-muted-foreground"
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </PopoverTrigger>
      <PopoverContent
        id="workspace-switcher-menu"
        align="start"
        sideOffset={6}
        className="w-[264px] rounded-xl border border-border bg-float p-1.5 text-foreground [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)] [box-shadow:var(--ui-inner-highlight),var(--ui-shadow-md)]"
        aria-label={t("workspace.menuLabel")}
      >
        <div className="flex items-center gap-1.5 px-2.5 pt-1 pb-1.5 text-[12px] text-muted-foreground">
          <History className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{t("workspace.recentTitle")}</span>
        </div>

        <div className="flex max-h-[240px] flex-col gap-0.5 overflow-y-auto pb-1">
          {items.length === 0 ? (
            <div className="px-2.5 py-2 text-[12px] text-muted-foreground">
              {t("workspace.recentEmpty")}
            </div>
          ) : (
            items.map((item) => {
              const itemTitle = item.subtitle
                ? t("workspace.titleWithSubtitle", { name: item.name, subtitle: item.subtitle })
                : item.name;
              const removeLabel =
                item.kind === "browser"
                  ? t("workspace.deleteBrowserWorkspace")
                  : t("workspace.removeFromRecent");
              return item.isCurrent ? (
                <button
                  key={item.id}
                  type="button"
                  data-recent-ws={item.id}
                  data-current="true"
                  aria-current="true"
                  title={itemTitle}
                  onClick={() => setOpen(false)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-accent px-2.5 py-1.5 text-left text-[13px] font-medium text-accent-foreground transition-colors"
                >
                  <Check
                    className="size-3.5 shrink-0 text-foreground"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  {item.readOnly && (
                    <Badge
                      variant="secondary"
                      className="shrink-0 bg-foreground/8 px-1 py-0.5 text-[9.5px] leading-none font-normal text-muted-foreground"
                    >
                      {t("workspace.readOnly")}
                    </Badge>
                  )}
                  <span className="shrink-0 text-[11.5px] font-normal text-muted-foreground">
                    {t("workspace.current")}
                  </span>
                </button>
              ) : (
                <div
                  key={item.id}
                  className="group flex w-full items-center gap-0.5 rounded-lg transition-colors hover:bg-accent"
                >
                  <button
                    type="button"
                    data-recent-ws={item.id}
                    title={itemTitle}
                    onClick={() => {
                      setOpen(false);
                      onOpenRecentWorkspace(item.id);
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent px-2.5 py-1.5 text-left text-[13px] text-foreground focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                  >
                    <WorkspaceKindIcon kind={item.kind} />
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    {item.readOnly && (
                      <Badge
                        variant="secondary"
                        className="shrink-0 bg-foreground/8 px-1 py-0.5 text-[9.5px] leading-none font-normal text-muted-foreground"
                      >
                        {t("workspace.readOnly")}
                      </Badge>
                    )}
                  </button>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          data-remove-recent-ws={item.id}
                          aria-label={
                            item.kind === "browser"
                              ? t("workspace.deleteBrowserWorkspaceAria", { name: item.name })
                              : t("workspace.removeFromRecentAria", { name: item.name })
                          }
                          className="mr-1 size-6 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveRecentWorkspace(item.id);
                          }}
                        />
                      }
                    >
                      <X className="size-3" strokeWidth={1.85} aria-hidden="true" />
                    </TooltipTrigger>
                    <TooltipContent>{removeLabel}</TooltipContent>
                  </Tooltip>
                </div>
              );
            })
          )}
        </div>

        <Separator className="my-1" />

        <div className="flex flex-col gap-0.5 pt-0.5">
          <Button
            id="btn-create-workspace"
            variant="ghost"
            className="w-full justify-start text-left"
            aria-label={t("workspace.create")}
            title={t("workspace.createTitle")}
            onClick={() => {
              setOpen(false);
              onCreateBrowserWorkspace();
            }}
          >
            <BookOpen className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 flex-1">{t("workspace.createEllipsis")}</span>
          </Button>

          {fsSupported && (
            <Button
              id="btn-open-folder"
              variant="ghost"
              className="w-full justify-start text-left"
              aria-label={t("workspace.openFolderAria")}
              title={t("workspace.openFolderTitle")}
              onClick={() => {
                setOpen(false);
                onPickFolder();
              }}
            >
              <FolderOpen className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="min-w-0 flex-1">{t("workspace.openFolderEllipsis")}</span>
              <Kbd variant="plain" className="shrink-0">
                {openShortcut}
              </Kbd>
            </Button>
          )}

          <Button
            id="btn-open-cloud"
            variant="ghost"
            className="w-full justify-start text-left"
            aria-label={t("workspace.openCloudAria")}
            title={t("workspace.openCloudTitle")}
            onClick={() => {
              setOpen(false);
              onOpenCloudWorkspace();
            }}
          >
            <Cloud className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 flex-1">{t("workspace.openCloudEllipsis")}</span>
          </Button>

          {workspaceDir && (
            <Button
              id="btn-close-folder"
              variant="ghost"
              className="w-full justify-start text-left"
              aria-label={
                fsSupported ? t("workspace.closeFolderAria") : t("workspace.closeWorkspaceAria")
              }
              title={
                fsSupported ? t("workspace.closeFolderAria") : t("workspace.closeWorkspaceAria")
              }
              onClick={() => {
                setOpen(false);
                onCloseFolder();
              }}
            >
              <X className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="min-w-0 flex-1">{t("workspace.close")}</span>
            </Button>
          )}

          {!fsSupported && (
            <div
              id="workspace-fs-unsupported-hint"
              className="mt-1 rounded-lg bg-foreground/4 px-2.5 py-2 text-[11.5px] leading-relaxed text-muted-foreground"
            >
              {t("workspace.fsUnsupportedHint")}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
});
