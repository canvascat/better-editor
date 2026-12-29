// 零依赖强类型命令注册表（Phase 1 微内核基础设施）

import type { OutlineDockSource } from "../app/outlineDockController";
import type { OutlineDock, SidebarOptions, SidebarPane } from "../ui/sidebarState";
import type { SettingsTab } from "../ui/types";

export type CommandHandler<Args extends unknown[] = [], Result = void> = (...args: Args) => Result;

export interface AppCommandMap {
  // 文件与标签
  "file.newTab": () => void;
  "file.closeActiveTab": () => Promise<void>;
  "file.closeTab": (id: string) => Promise<void>;
  "file.activateTab": (id: string) => void;
  "file.save": () => Promise<boolean>;
  "file.saveAs": () => Promise<boolean>;
  "file.openByPath": (filePath: string) => Promise<unknown>;
  "file.openMdxExample": () => void;
  "file.print": () => Promise<void>;

  // 工作区
  "workspace.pickFolder": () => Promise<void>;
  "workspace.createBrowser": () => Promise<void>;
  "workspace.openWelcome": () => Promise<void>;
  "workspace.exportBrowserToLocal": () => Promise<void>;
  "workspace.openCloud": () => void;
  "workspace.closeFolder": () => void;
  "workspace.openRecent": (id: string) => Promise<void>;
  "workspace.removeRecent": (id: string) => Promise<void>;
  "workspace.refreshRecent": () => Promise<void>;

  // 视图与排版
  "view.toggleSidebar": (force?: boolean, persist?: boolean) => void;
  "view.switchSidebarPane": (pane: SidebarPane, opts?: SidebarOptions) => void;
  "view.setOutlineDock": (target: OutlineDock, source?: OutlineDockSource) => void;
  "view.toggleSplit": (force?: boolean) => void;
  "view.toggleSource": () => void;
  "view.toggleImmersive": (animate?: boolean) => void;
  "view.togglePeek": () => void;
  "view.setImmersiveWing": (wing: "mist" | "desk", persist?: boolean) => void;
  "view.resetSplitRatio": () => void;
  "view.setFocusMode": (on: boolean) => void;
  "view.setTypewriterMode": (on: boolean) => void;
  "view.stepFontSize": (deltaSteps: number) => void;
  "view.resetFontSize": () => void;
  "view.toggleFullWidth": (force?: boolean) => void;
  "view.resetWidths": () => void;
  "view.toggleLightDark": () => void;
  "view.resetAppearance": () => void;

  // 编辑与检索
  "edit.cnTypography": () => void;
  "edit.copyMarkdown": () => Promise<void>;
  "edit.openFind": () => void;

  // 弹窗
  "dialog.openCmdPalette": (query?: string) => void;
  "dialog.openPublish": (tab: "wechat" | "card" | "export", seedText?: string) => void;
  "dialog.openSettings": (tab?: SettingsTab) => Promise<void>;
  "dialog.openHelp": () => void;
  "dialog.openHistory": () => Promise<void>;
  "dialog.openUpdate": (force?: boolean) => Promise<void>;
}

// oxlint-disable-next-line typescript/no-explicit-any
export type AnyCommandHandler = (...args: any[]) => any;

export interface CommandRegistry<TMap extends { [K in keyof TMap]: AnyCommandHandler }> {
  register<K extends keyof TMap>(id: K, handler: TMap[K]): () => void;
  registerMany(handlers: Partial<TMap>): () => void;
  execute<K extends keyof TMap>(id: K, ...args: Parameters<TMap[K]>): ReturnType<TMap[K]>;
  tryExecute<K extends keyof TMap>(
    id: K,
    ...args: Parameters<TMap[K]>
  ): ReturnType<TMap[K]> | undefined;
  has<K extends keyof TMap>(id: K): boolean;
  list(): (keyof TMap)[];
  clear(): void;
}

export type AppCommands = CommandRegistry<AppCommandMap>;

export function createCommandRegistry<
  TMap extends { [K in keyof TMap]: AnyCommandHandler },
>(): CommandRegistry<TMap> {
  const handlers = new Map<keyof TMap, (...args: unknown[]) => unknown>();

  const register = <K extends keyof TMap>(id: K, handler: TMap[K]): (() => void) => {
    const fn = handler as (...args: unknown[]) => unknown;
    handlers.set(id, fn);
    return () => {
      // 仅移除当前注册的同一函数引用，避免旧 dispose 误删后来覆盖的新 handler
      if (handlers.get(id) === fn) handlers.delete(id);
    };
  };

  const registerMany = (batch: Partial<TMap>): (() => void) => {
    const disposers: Array<() => void> = [];
    for (const key of Object.keys(batch) as (keyof TMap)[]) {
      const fn = batch[key];
      if (fn) disposers.push(register(key, fn));
    }
    return () => {
      for (const dispose of disposers) dispose();
    };
  };

  const execute = <K extends keyof TMap>(
    id: K,
    ...args: Parameters<TMap[K]>
  ): ReturnType<TMap[K]> => {
    const fn = handlers.get(id);
    if (!fn) throw new Error(`Command not registered: ${String(id)}`);
    return fn(...args) as ReturnType<TMap[K]>;
  };

  const tryExecute = <K extends keyof TMap>(
    id: K,
    ...args: Parameters<TMap[K]>
  ): ReturnType<TMap[K]> | undefined => {
    const fn = handlers.get(id);
    if (!fn) return undefined;
    return fn(...args) as ReturnType<TMap[K]>;
  };

  return {
    register,
    registerMany,
    execute,
    tryExecute,
    has: (id) => handlers.has(id),
    list: () => Array.from(handlers.keys()),
    clear: () => {
      handlers.clear();
    },
  };
}
