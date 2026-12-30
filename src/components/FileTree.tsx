import { memo, useLayoutEffect, useRef } from "react";
import { ChevronRight, Ellipsis, FileText, Folder, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { bridge, type DirEntryItem } from "@/services/bridge";
import { useWorkspaceStore, type TreeInlineEditState, type WorkspaceDirEntries } from "@/store";
import {
  blurInlineTreeEdit,
  cancelInlineTreeEdit,
  commitInlineTreeEdit,
  getFileTreeEmptyCapabilities,
  handleTreeFileOpen,
  handleTreeFolderToggle,
  handleTreeMoreClick,
  handleTreeRowContextMenu,
  triggerFileTreeEmptyAction,
} from "@/ui/fileTree";
import { dirname, isSamePath } from "@/ui/paths";

function InlineTreeInput({ edit }: { edit: TreeInlineEditState }) {
  const inputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") {
        e.preventDefault();
        void commitInlineTreeEdit(input.value, edit.seq);
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancelInlineTreeEdit(edit.seq);
      }
    };
    const onBlur = () => {
      blurInlineTreeEdit(input.value, edit.seq);
    };
    const onClick = (e: MouseEvent) => e.stopPropagation();

    input.addEventListener("keydown", onKeyDown);
    input.addEventListener("blur", onBlur);
    input.addEventListener("click", onClick);

    input.focus();
    if (edit.kind === "file") {
      const dot = input.value.lastIndexOf(".");
      if (dot > 0) input.setSelectionRange(0, dot);
      else input.select();
    } else {
      input.select();
    }

    return () => {
      input.removeEventListener("keydown", onKeyDown);
      input.removeEventListener("blur", onBlur);
      input.removeEventListener("click", onClick);
    };
  }, [edit.seq, edit.kind]);

  return (
    <Input
      ref={inputRef}
      type="text"
      defaultValue={edit.initialValue}
      placeholder={edit.kind === "file" ? "输入文件名，回车创建…" : "输入文件夹名，回车创建…"}
      className="tree-inline-input h-6 min-w-0 flex-1 rounded-xs border-primary bg-[var(--ui-input-bg)] px-1.5 py-0.5 text-[12.5px] shadow-none"
    />
  );
}

interface TreeNodeSharedProps {
  readOnly: boolean;
  expandedDirs: Set<string>;
  dirCache: Map<string, WorkspaceDirEntries>;
  failedDirs: Set<string>;
  inlineEdit: TreeInlineEditState | null;
  activeFilePath: string | null;
  contextTargetPath: string | null;
  selectedTreePath: string | null;
}

function InlineCreateRow({ edit, depth }: { edit: TreeInlineEditState; depth: number }) {
  const paddingLeft = (edit.kind === "dir" ? 6 : 24) + depth * 14;
  return (
    <li
      data-depth={depth}
      className="tree-inline-row flex list-none items-center gap-1.5 py-0.5 pr-2"
      style={{ paddingLeft }}
    >
      {edit.kind === "dir" && (
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
      {edit.kind === "dir" ? (
        <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      ) : (
        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
      <InlineTreeInput edit={edit} />
    </li>
  );
}

function TreeBranch({
  dir,
  depth,
  shared,
}: {
  dir: string;
  depth: number;
  shared: TreeNodeSharedProps;
}) {
  const entries = shared.dirCache.get(dir);
  const failed = shared.failedDirs.has(dir);
  const creatingHere =
    shared.inlineEdit?.mode === "create" && isSamePath(shared.inlineEdit.targetPath, dir);

  if (failed && !entries) {
    return (
      <li
        className="list-none py-2 pr-2 text-xs text-muted-foreground"
        style={{ paddingLeft: 6 + depth * 14 }}
      >
        <div>暂时打不开这个文件夹</div>
        <div className="mt-0.5 opacity-80">请检查连接，或重新选择文件夹</div>
      </li>
    );
  }

  return (
    <>
      {creatingHere && shared.inlineEdit && (
        <InlineCreateRow edit={shared.inlineEdit} depth={depth} />
      )}
      {entries?.dirs.map((item) => (
        <FileTreeFolder key={item.path} item={item} parentDir={dir} depth={depth} shared={shared} />
      ))}
      {entries?.files.map((file) => (
        <FileTreeFile key={file.path} file={file} parentDir={dir} depth={depth} shared={shared} />
      ))}
    </>
  );
}

function FileTreeFolder({
  item,
  parentDir,
  depth,
  shared,
}: {
  item: DirEntryItem;
  parentDir: string;
  depth: number;
  shared: TreeNodeSharedProps;
}) {
  const { t } = useI18n();
  const expanded = shared.expandedDirs.has(item.path);
  const isCtxTarget = Boolean(
    shared.contextTargetPath && isSamePath(shared.contextTargetPath, item.path),
  );
  const isSelected = Boolean(
    shared.selectedTreePath && isSamePath(shared.selectedTreePath, item.path),
  );
  const isRenaming =
    shared.inlineEdit?.mode === "rename" &&
    shared.inlineEdit.kind === "dir" &&
    isSamePath(shared.inlineEdit.targetPath, item.path);
  const moreLabel = t("sidebar.itemMoreActions", { name: item.name });

  if (isRenaming && shared.inlineEdit) {
    return (
      <li
        tabIndex={-1}
        data-path={item.path}
        data-kind="dir"
        data-dir={parentDir}
        data-depth={depth}
        aria-selected={isSelected}
        className={cn("list-none", isCtxTarget && "ctx-target")}
      >
        <div
          className="flex min-h-[31px] items-center gap-1.5 pr-2"
          style={{ paddingLeft: 6 + depth * 14 }}
        >
          <ChevronRight
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
              expanded && "rotate-90",
            )}
            aria-hidden="true"
          />
          {expanded ? (
            <FolderOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <InlineTreeInput edit={shared.inlineEdit} />
        </div>
      </li>
    );
  }

  return (
    <li
      tabIndex={-1}
      data-path={item.path}
      data-kind="dir"
      data-dir={parentDir}
      data-depth={depth}
      aria-selected={isSelected}
      className={cn("list-none", isCtxTarget && "ctx-target")}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleTreeFolderToggle(item.path);
      }}
      onContextMenu={() => handleTreeRowContextMenu(item.path, item.path, "dir")}
    >
      <Collapsible open={expanded} onOpenChange={(next) => handleTreeFolderToggle(item.path, next)}>
        <div className="group/tree-row relative flex items-center">
          <CollapsibleTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                title={item.path}
                style={{ paddingLeft: 6 + depth * 14 }}
                className={cn(
                  "h-auto min-h-[31px] w-full min-w-0 flex-1 justify-start gap-1.5 rounded-sm px-2 py-1 text-[12.5px] font-normal text-foreground hover:bg-accent",
                  !shared.readOnly && "pr-7",
                  isCtxTarget &&
                    "bg-accent text-accent-foreground ring-1 ring-inset ring-primary/40",
                )}
              />
            }
          >
            <ChevronRight
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
                expanded && "rotate-90",
              )}
              aria-hidden="true"
            />
            {expanded ? (
              <FolderOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <span className="tree-name min-w-0 flex-1 truncate text-left">{item.name}</span>
          </CollapsibleTrigger>
          {!shared.readOnly && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-tree-more={item.path}
              aria-label={moreLabel}
              aria-haspopup="menu"
              title={moreLabel}
              className={cn(
                "tree-more-btn absolute right-1 size-[22px] p-0 text-muted-foreground opacity-0 transition-opacity group-hover/tree-row:opacity-100 group-focus-within/tree-row:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 max-[610px]:opacity-75 [@media(hover:none),(pointer:coarse)]:opacity-75",
                isCtxTarget && "opacity-100",
              )}
              onClick={(e) => {
                e.stopPropagation();
                handleTreeMoreClick(e.currentTarget, item.path, item.path, "dir");
              }}
            >
              <Ellipsis className="size-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
        <CollapsibleContent>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            <TreeBranch dir={item.path} depth={depth + 1} shared={shared} />
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

function FileTreeFile({
  file,
  parentDir,
  depth,
  shared,
}: {
  file: DirEntryItem;
  parentDir: string;
  depth: number;
  shared: TreeNodeSharedProps;
}) {
  const { t } = useI18n();
  const isCurrent = Boolean(shared.activeFilePath && isSamePath(shared.activeFilePath, file.path));
  const isCtxTarget = Boolean(
    shared.contextTargetPath && isSamePath(shared.contextTargetPath, file.path),
  );
  const isSelected = Boolean(
    shared.selectedTreePath && isSamePath(shared.selectedTreePath, file.path),
  );
  const isRenaming =
    shared.inlineEdit?.mode === "rename" &&
    shared.inlineEdit.kind === "file" &&
    isSamePath(shared.inlineEdit.targetPath, file.path);
  const moreLabel = t("sidebar.itemMoreActions", { name: file.name });

  if (isRenaming && shared.inlineEdit) {
    return (
      <li
        tabIndex={-1}
        data-path={file.path}
        data-kind="file"
        data-dir={parentDir}
        data-depth={depth}
        aria-selected={isSelected}
        className={cn(
          "group/tree-row relative flex list-none items-center",
          isCurrent && "current",
          isCtxTarget && "ctx-target",
        )}
      >
        <div
          className="flex min-h-[31px] w-full items-center gap-1.5 pr-2"
          style={{ paddingLeft: 24 + depth * 14 }}
        >
          <FileText
            className={cn("size-4 shrink-0", isCurrent ? "text-primary" : "text-muted-foreground")}
            aria-hidden="true"
          />
          <InlineTreeInput edit={shared.inlineEdit} />
        </div>
      </li>
    );
  }

  return (
    <li
      tabIndex={-1}
      data-path={file.path}
      data-kind="file"
      data-dir={parentDir}
      data-depth={depth}
      aria-selected={isSelected}
      className={cn(
        "group/tree-row relative flex list-none items-center",
        isCurrent && "current",
        isCtxTarget && "ctx-target",
      )}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleTreeFileOpen(file.path);
      }}
      onContextMenu={() => handleTreeRowContextMenu(dirname(file.path), file.path, "file")}
    >
      <Button
        variant="ghost"
        size="sm"
        title={file.path}
        aria-current={isCurrent ? "page" : undefined}
        style={{ paddingLeft: 24 + depth * 14 }}
        className={cn(
          "h-auto min-h-[31px] w-full min-w-0 flex-1 justify-start gap-1.5 rounded-sm px-2 py-1 text-[12.5px] font-normal text-foreground hover:bg-accent",
          !shared.readOnly && "pr-7",
          isCurrent &&
            "bg-sheet font-semibold text-foreground shadow-[0_0_0_1px_var(--ui-sheet-edge),0_2px_4px_var(--ui-hover)] hover:bg-sheet",
          isCtxTarget &&
            !isCurrent &&
            "bg-accent text-accent-foreground ring-1 ring-inset ring-primary/40",
          isCtxTarget && isCurrent && "ring-1 ring-primary/55",
        )}
        onClick={() => handleTreeFileOpen(file.path)}
      >
        <FileText
          className={cn("size-4 shrink-0", isCurrent ? "text-primary" : "text-muted-foreground")}
          aria-hidden="true"
        />
        <span className="tree-name min-w-0 flex-1 truncate text-left">{file.name}</span>
      </Button>
      {!shared.readOnly && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          data-tree-more={file.path}
          aria-label={moreLabel}
          aria-haspopup="menu"
          title={moreLabel}
          className={cn(
            "tree-more-btn absolute right-1 size-[22px] p-0 text-muted-foreground opacity-0 transition-opacity group-hover/tree-row:opacity-100 group-focus-within/tree-row:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 max-[610px]:opacity-75 [@media(hover:none),(pointer:coarse)]:opacity-75",
            isCtxTarget && "opacity-100",
          )}
          onClick={(e) => {
            e.stopPropagation();
            handleTreeMoreClick(e.currentTarget, dirname(file.path), file.path, "file");
          }}
        >
          <Ellipsis className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    </li>
  );
}

export const FileTree = memo(function FileTree() {
  const { t } = useI18n();
  const workspaceDir = useWorkspaceStore((s) => s.workspaceDir);
  const readOnly = useWorkspaceStore((s) => s.workspaceReadOnly);
  const expandedDirs = useWorkspaceStore((s) => s.expandedDirs);
  const dirCache = useWorkspaceStore((s) => s.dirCache);
  const failedDirs = useWorkspaceStore((s) => s.treeFailedDirs);
  const inlineEdit = useWorkspaceStore((s) => s.treeInlineEdit);
  const activeFilePath = useWorkspaceStore((s) => s.treeActiveFilePath);
  const contextTargetPath = useWorkspaceStore((s) => s.treeContextTargetPath);
  const selectedTreePath = useWorkspaceStore((s) => s.selectedTreePath);
  // 订阅 depsVersion 以在 initFileTree 注入可选回调后更新空态入口
  useWorkspaceStore((s) => s.treeDepsVersion);

  if (!workspaceDir) {
    const fsSupported = bridge.isFsApiSupported();
    const { canCreateBrowser, canOpenCloud } = getFileTreeEmptyCapabilities();
    return (
      <ul id="file-tree" className="tree-list m-0 flex flex-1 list-none flex-col gap-0.5 p-1.5">
        <li className="flex flex-1 list-none">
          <Empty className="my-auto gap-3 px-2.5 py-6">
            <EmptyHeader className="gap-1.5">
              <EmptyMedia variant="icon">
                <Folder aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>{fsSupported ? "从这里开始写作" : "本地文件夹暂不可用"}</EmptyTitle>
              <EmptyDescription className="text-xs leading-relaxed">
                {fsSupported
                  ? "创建浏览器内工作区实时保存，或打开本地文件夹"
                  : "当前浏览器仍可创建浏览器内工作区实时保存，或连接云端仓库。"}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="gap-1.5">
              {canCreateBrowser && (
                <Button
                  id="btn-empty-create-workspace"
                  variant="outline"
                  size="sm"
                  className="ws-open-btn w-full justify-center"
                  title="创建浏览器内工作区，实时保存，无需连接本地文件夹"
                  onClick={() => triggerFileTreeEmptyAction("create-browser")}
                >
                  创建工作区
                </Button>
              )}
              {fsSupported ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="ws-open-btn w-full justify-center"
                  title="打开本地文件夹 (Ctrl+O / Alt+O)"
                  onClick={() => triggerFileTreeEmptyAction("pick-folder")}
                >
                  打开本地文件夹
                </Button>
              ) : (
                canOpenCloud && (
                  <Button
                    id="btn-empty-open-cloud"
                    variant="outline"
                    size="sm"
                    className="ws-open-btn w-full justify-center"
                    title="连接 GitHub / Gitee / WebDAV 云端笔记仓库"
                    onClick={() => triggerFileTreeEmptyAction("open-cloud")}
                  >
                    连接云端仓库
                  </Button>
                )
              )}
            </EmptyContent>
          </Empty>
        </li>
      </ul>
    );
  }

  const rootEntries = dirCache.get(workspaceDir);
  const rootFailed = failedDirs.has(workspaceDir);
  const creatingAtRoot =
    inlineEdit?.mode === "create" && isSamePath(inlineEdit.targetPath, workspaceDir);
  const isEmptyRoot =
    Boolean(rootEntries) &&
    !rootEntries!.dirs.length &&
    !rootEntries!.files.length &&
    !rootFailed &&
    !creatingAtRoot;

  if (isEmptyRoot) {
    return (
      <ul id="file-tree" className="tree-list m-0 flex flex-1 list-none flex-col gap-0.5 p-1.5">
        <li className="flex flex-1 list-none">
          <Empty className="my-auto gap-3 px-2.5 py-6">
            <EmptyHeader className="gap-1.5">
              <EmptyMedia variant="icon">
                <FolderOpen aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>这里还没有 Markdown 文件</EmptyTitle>
              <EmptyDescription className="text-xs leading-relaxed">
                可以新建一篇笔记
              </EmptyDescription>
            </EmptyHeader>
            {!readOnly && (
              <EmptyContent>
                <Button
                  id="btn-empty-new-file"
                  variant="outline"
                  size="sm"
                  className="ws-open-btn w-full justify-center"
                  onClick={() => triggerFileTreeEmptyAction("new-file")}
                >
                  {t("sidebar.newFile")}
                </Button>
              </EmptyContent>
            )}
          </Empty>
        </li>
      </ul>
    );
  }

  const shared: TreeNodeSharedProps = {
    readOnly,
    expandedDirs,
    dirCache,
    failedDirs,
    inlineEdit,
    activeFilePath,
    contextTargetPath,
    selectedTreePath,
  };

  return (
    <ul id="file-tree" className="tree-list m-0 flex flex-1 list-none flex-col gap-0.5 p-1.5">
      <TreeBranch dir={workspaceDir} depth={0} shared={shared} />
    </ul>
  );
});
