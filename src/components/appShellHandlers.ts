import type { ActiveWorkspaceMeta } from "@/services/bridge";
import { createStore } from "@/store/createStore";
import { useStore } from "@/store/useStore";

export interface AppShellHandlers {
  onActivateTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onExternalPrimary: () => void;
  onExternalDiff: () => void;
  onExternalIgnore: () => void;
  onPickFolder: () => void;
  onCreateBrowserWorkspace: () => void;
  onOpenCloudWorkspace: () => void;
  onCloudWorkspaceConnected: (meta: ActiveWorkspaceMeta) => void;
  onCloseFolder: () => void;
  onOpenRecentWorkspace: (id: string) => void;
  onRemoveRecentWorkspace: (id: string) => void;
  onRefreshRecentWorkspaces: () => void;
  onCloseMobileSidebar: () => void;
}

const noop = () => {};

function createDefaultHandlers(): AppShellHandlers {
  return {
    onActivateTab: noop,
    onCloseTab: noop,
    onExternalPrimary: noop,
    onExternalDiff: noop,
    onExternalIgnore: noop,
    onPickFolder: noop,
    onCreateBrowserWorkspace: noop,
    onOpenCloudWorkspace: noop,
    onCloudWorkspaceConnected: noop,
    onCloseFolder: noop,
    onOpenRecentWorkspace: noop,
    onRemoveRecentWorkspace: noop,
    onRefreshRecentWorkspaces: noop,
    onCloseMobileSidebar: noop,
  };
}

export const appShellHandlersStore = createStore<AppShellHandlers>(createDefaultHandlers);

export function setAppShellHandlers(patch: Partial<AppShellHandlers>): void {
  appShellHandlersStore.setState(patch);
}

export function resetAppShellHandlers(): void {
  appShellHandlersStore.reset();
}

export function useAppShellHandlers(): AppShellHandlers {
  return useStore(appShellHandlersStore, (state) => state);
}
