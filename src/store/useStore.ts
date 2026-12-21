import { useSyncExternalStore } from "react";
import type { StoreApi } from "./createStore";
import { dialogStore, type DialogState } from "./dialogStore";
import { settingsStore, type SettingsState } from "./settingsStore";
import { tabsStore, type TabsState } from "./tabsStore";
import { viewStore, type ViewState } from "./viewStore";
import { workspaceStore, type WorkspaceState } from "./workspaceStore";

export function useStore<S extends object, T>(store: StoreApi<S>, selector: (state: S) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState()),
  );
}

export function useSettingsStore<T>(selector: (state: SettingsState) => T): T {
  return useStore(settingsStore, selector);
}

export function useViewStore<T>(selector: (state: ViewState) => T): T {
  return useStore(viewStore, selector);
}

export function useTabsStore<T>(selector: (state: TabsState) => T): T {
  return useStore(tabsStore, selector);
}

export function useWorkspaceStore<T>(selector: (state: WorkspaceState) => T): T {
  return useStore(workspaceStore, selector);
}

export function useDialogStore<T>(selector: (state: DialogState) => T): T {
  return useStore(dialogStore, selector);
}
