import type {
  DirEntryItem,
  PendingWorkspaceInfo,
  RecentWorkspaceItem,
  SearchHit,
  WorkspaceKind,
} from "../services/bridge";
import { isPathInside, isSamePath, replacePathPrefix } from "../ui/paths";
import { flushReactUpdate } from "../ui/reactMount";
import { createStore } from "./createStore";

export type WorkspaceSearchStatus =
  | "idle"
  | "searching"
  | "results"
  | "empty"
  | "error"
  | "no-workspace";

export interface WorkspaceSearchState {
  status: WorkspaceSearchStatus;
  query: string;
  /** status === "idle" 时由组件用 t("sidebar.searchIdle") 渲染，自动响应语言切换 */
  metaText: string;
  hits: SearchHit[];
  requestId: number;
}

function createInitialSearchState(): WorkspaceSearchState {
  return {
    status: "idle",
    query: "",
    metaText: "",
    hits: [],
    requestId: 0,
  };
}

export interface WorkspaceDirEntries {
  dirs: DirEntryItem[];
  files: DirEntryItem[];
}

export interface WorkspaceRootMeta {
  id?: string | null;
  name?: string | null;
  kind?: WorkspaceKind | null;
  readOnly?: boolean;
  subtitle?: string | null;
}

export interface TreeInlineEditState {
  mode: "create" | "rename";
  kind: "file" | "dir";
  /** create 时为目标父目录路径；rename 时为目标条目路径 */
  targetPath: string;
  initialValue: string;
  seq: number;
}

export interface WorkspaceState {
  workspaceDir: string | null;
  workspaceName: string | null;
  activeWorkspaceId: string | null;
  workspaceKind: WorkspaceKind | null;
  workspaceReadOnly: boolean;
  workspaceSubtitle: string | null;
  workspaceVersion: number;
  pendingWorkspace: PendingWorkspaceInfo | null;
  recentWorkspaces: RecentWorkspaceItem[];
  workspaceFilesFlat: DirEntryItem[];
  expandedDirs: Set<string>;
  dirCache: Map<string, WorkspaceDirEntries>;
  selectedTreePath: string | null;
  selectedTreeKind: "file" | "dir" | null;
  treeFailedDirs: Set<string>;
  treeInlineEdit: TreeInlineEditState | null;
  treeActiveFilePath: string | null;
  treeContextTargetPath: string | null;
  treeDepsVersion: number;
  search: WorkspaceSearchState;
}

function createInitialWorkspaceState(): WorkspaceState {
  return {
    workspaceDir: null,
    workspaceName: null,
    activeWorkspaceId: null,
    workspaceKind: null,
    workspaceReadOnly: false,
    workspaceSubtitle: null,
    workspaceVersion: 0,
    pendingWorkspace: null,
    recentWorkspaces: [],
    workspaceFilesFlat: [],
    expandedDirs: new Set<string>(),
    dirCache: new Map<string, WorkspaceDirEntries>(),
    selectedTreePath: null,
    selectedTreeKind: null,
    treeFailedDirs: new Set<string>(),
    treeInlineEdit: null,
    treeActiveFilePath: null,
    treeContextTargetPath: null,
    treeDepsVersion: 0,
    search: createInitialSearchState(),
  };
}

export const workspaceStore = createStore<WorkspaceState>(createInitialWorkspaceState);

export function setWorkspaceRoot(
  dir: string | null,
  meta?: string | WorkspaceRootMeta | null,
): number {
  let nextVersion = 0;
  const resolved: WorkspaceRootMeta = typeof meta === "string" ? { id: meta } : meta ? meta : {};
  workspaceStore.setState((state) => {
    nextVersion = state.workspaceVersion + 1;
    return {
      workspaceDir: dir,
      workspaceName: dir === null ? null : (resolved.name ?? null),
      activeWorkspaceId: dir === null ? null : (resolved.id ?? null),
      workspaceKind: dir === null ? null : (resolved.kind ?? "local"),
      workspaceReadOnly: dir === null ? false : Boolean(resolved.readOnly),
      workspaceSubtitle: dir === null ? null : (resolved.subtitle ?? null),
      workspaceVersion: nextVersion,
      pendingWorkspace: null,
      workspaceFilesFlat: [],
      expandedDirs: new Set<string>(),
      dirCache: new Map<string, WorkspaceDirEntries>(),
      selectedTreePath: null,
      selectedTreeKind: null,
      treeFailedDirs: new Set<string>(),
      treeInlineEdit: null,
      treeContextTargetPath: null,
      search: createInitialSearchState(),
    };
  });
  return nextVersion;
}

export function setRecentWorkspaces(recentWorkspaces: RecentWorkspaceItem[]): void {
  workspaceStore.setState({ recentWorkspaces });
}

export function setPendingWorkspaceInfo(pendingWorkspace: PendingWorkspaceInfo | null): void {
  workspaceStore.setState({ pendingWorkspace });
}

export function setWorkspaceFilesFlat(workspaceFilesFlat: DirEntryItem[]): void {
  workspaceStore.setState({ workspaceFilesFlat });
}

export function setTreeSelectionState(
  selectedTreePath: string | null,
  selectedTreeKind: "file" | "dir" | null,
): void {
  workspaceStore.setState({ selectedTreePath, selectedTreeKind });
}

export function setDirExpanded(path: string, expanded: boolean): void {
  workspaceStore.setState((state) => {
    if (state.expandedDirs.has(path) === expanded) return {};
    const next = new Set(state.expandedDirs);
    if (expanded) next.add(path);
    else next.delete(path);
    return { expandedDirs: next };
  });
}

export function toggleDirExpanded(path: string): boolean {
  let expanded = false;
  workspaceStore.setState((state) => {
    const next = new Set(state.expandedDirs);
    if (next.has(path)) {
      next.delete(path);
      expanded = false;
    } else {
      next.add(path);
      expanded = true;
    }
    return { expandedDirs: next };
  });
  return expanded;
}

export function pruneExpandedDirsInside(dirPath: string): void {
  workspaceStore.setState((state) => {
    let changed = false;
    const next = new Set<string>();
    for (const p of state.expandedDirs) {
      if (isPathInside(p, dirPath)) changed = true;
      else next.add(p);
    }
    return changed ? { expandedDirs: next } : {};
  });
}

export function remapExpandedDirsPrefix(oldPrefix: string, newPrefix: string): void {
  workspaceStore.setState((state) => {
    let changed = false;
    const next = new Set<string>();
    for (const p of state.expandedDirs) {
      if (isPathInside(p, oldPrefix)) {
        next.add(replacePathPrefix(p, oldPrefix, newPrefix));
        changed = true;
      } else {
        next.add(p);
      }
    }
    return changed ? { expandedDirs: next } : {};
  });
}

export function setDirCacheEntry(dir: string, entries: WorkspaceDirEntries): void {
  workspaceStore.setState((state) => {
    const next = new Map(state.dirCache);
    next.set(dir, entries);
    return { dirCache: next };
  });
}

export function deleteDirCacheEntry(dir: string): void {
  workspaceStore.setState((state) => {
    if (!state.dirCache.has(dir)) return {};
    const next = new Map(state.dirCache);
    next.delete(dir);
    return { dirCache: next };
  });
}

export function invalidateDirCacheBySamePath(parentDir: string): void {
  workspaceStore.setState((state) => {
    let changed = false;
    const next = new Map(state.dirCache);
    for (const key of next.keys()) {
      if (isSamePath(key, parentDir)) {
        next.delete(key);
        changed = true;
      }
    }
    return changed ? { dirCache: next } : {};
  });
}

export function clearDirCache(): void {
  workspaceStore.setState((state) =>
    state.dirCache.size ? { dirCache: new Map<string, WorkspaceDirEntries>() } : {},
  );
}

export function setTreeFailedDirs(treeFailedDirs: Set<string>): void {
  workspaceStore.setState({ treeFailedDirs });
}

export function setTreeInlineEdit(treeInlineEdit: TreeInlineEditState | null): void {
  workspaceStore.setState({ treeInlineEdit });
}

export function setTreeActiveFilePath(treeActiveFilePath: string | null): void {
  workspaceStore.setState((state) =>
    state.treeActiveFilePath === treeActiveFilePath ? {} : { treeActiveFilePath },
  );
}

export function setTreeContextTargetPath(treeContextTargetPath: string | null): void {
  workspaceStore.setState((state) =>
    state.treeContextTargetPath === treeContextTargetPath ? {} : { treeContextTargetPath },
  );
}

export function bumpTreeDepsVersion(): void {
  workspaceStore.setState((state) => ({ treeDepsVersion: state.treeDepsVersion + 1 }));
}

export function setWorkspaceSearchState(search: WorkspaceSearchState): void {
  flushReactUpdate(() => {
    workspaceStore.setState({ search });
  });
}

export function resetWorkspaceSearchState(): void {
  flushReactUpdate(() => {
    workspaceStore.setState({ search: createInitialSearchState() });
  });
}
