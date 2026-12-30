// 应用命令集中注册与各 UI 入口薄适配器

import type { AppShellHandlers } from "../components/appShellHandlers";
import { createCommandRegistry, type AppCommandMap, type AppCommands } from "../core/commands";
import type { ActiveWorkspaceMeta } from "../services/bridge";
import type { FindCmdDeps } from "../ui/findAndCmd";
import { openCmdPalette, openFindBar } from "../ui/findAndCmd";
import { openHelpDialog, type HelpDialogDeps } from "../ui/helpDialog";
import { openHistoryDialog } from "../ui/historyDialog";
import { openPublishDialog, printCurrentDocument } from "../ui/publishDialog";
import { openSettingsDialog } from "../ui/settingsDialog";
import { resetCustomAppearance, toggleLightDarkSkin } from "../ui/skinEngine";
import { openUpdateDialog } from "../ui/updateDialog";

export interface AppCommandHandlersDeps {
  createNewTab: () => void;
  closeTab: (id: string) => Promise<void>;
  closeActiveTab: () => Promise<void>;
  activateTab: (id: string) => void;
  saveActiveTab: (saveAs?: boolean) => Promise<boolean>;
  openFileByPath: (filePath: string) => Promise<unknown>;
  openMdxExample: () => void;
  pickFolder: () => Promise<void>;
  createBrowserWorkspace: () => Promise<void>;
  openWelcomeWorkspace: () => Promise<void>;
  exportBrowserWorkspaceToLocal: () => Promise<void>;
  openCloudWorkspace: () => void;
  closeFolder: () => void;
  openRecentWorkspace: (id: string) => Promise<void>;
  removeRecentWorkspace: (id: string) => Promise<void>;
  refreshRecentWorkspaces: () => Promise<void>;
  toggleSidebar: (force?: boolean, persist?: boolean) => void;
  switchSidebarPane: AppCommandMap["view.switchSidebarPane"];
  setOutlineDock: AppCommandMap["view.setOutlineDock"];
  toggleSplitPane: (force?: boolean) => void;
  toggleSourceMode: () => void;
  toggleImmersive: (animate?: boolean) => void;
  togglePeek: () => void;
  setImmersiveWing: AppCommandMap["view.setImmersiveWing"];
  resetSplitRatio: () => void;
  setFocusMode: (on: boolean) => void;
  setTypewriterMode: (on: boolean) => void;
  stepEditorFontSize: (deltaSteps: number) => void;
  resetEditorFontSize: () => void;
  toggleEditorFullWidth: (force?: boolean) => void;
  resetSidebarAndEditorWidths: () => void;
  runCnTypography: () => void;
  copySelectionAsMarkdown: () => Promise<void>;
  onBeforeOpenFind?: () => void;
}

export function createAppCommands(deps: AppCommandHandlersDeps): AppCommands {
  const commands = createCommandRegistry<AppCommandMap>();

  commands.registerMany({
    // 文件与标签
    "file.newTab": () => deps.createNewTab(),
    "file.closeActiveTab": () => deps.closeActiveTab(),
    "file.closeTab": (id) => deps.closeTab(id),
    "file.activateTab": (id) => deps.activateTab(id),
    "file.save": () => deps.saveActiveTab(false),
    "file.saveAs": () => deps.saveActiveTab(true),
    "file.openByPath": (filePath) => deps.openFileByPath(filePath),
    "file.openMdxExample": () => deps.openMdxExample(),
    "file.print": () => printCurrentDocument(),

    // 工作区
    "workspace.pickFolder": () => deps.pickFolder(),
    "workspace.createBrowser": () => deps.createBrowserWorkspace(),
    "workspace.openWelcome": () => deps.openWelcomeWorkspace(),
    "workspace.exportBrowserToLocal": () => deps.exportBrowserWorkspaceToLocal(),
    "workspace.openCloud": () => deps.openCloudWorkspace(),
    "workspace.closeFolder": () => deps.closeFolder(),
    "workspace.openRecent": (id) => deps.openRecentWorkspace(id),
    "workspace.removeRecent": (id) => deps.removeRecentWorkspace(id),
    "workspace.refreshRecent": () => deps.refreshRecentWorkspaces(),

    // 视图与排版
    "view.toggleSidebar": (force, persist) => deps.toggleSidebar(force, persist),
    "view.switchSidebarPane": (pane, opts) => deps.switchSidebarPane(pane, opts),
    "view.setOutlineDock": (target, source) => deps.setOutlineDock(target, source),
    "view.toggleSplit": (force) => deps.toggleSplitPane(force),
    "view.toggleSource": () => deps.toggleSourceMode(),
    "view.toggleImmersive": (animate) => deps.toggleImmersive(animate),
    "view.togglePeek": () => deps.togglePeek(),
    "view.setImmersiveWing": (wing, persist) => deps.setImmersiveWing(wing, persist),
    "view.resetSplitRatio": () => deps.resetSplitRatio(),
    "view.setFocusMode": (on) => deps.setFocusMode(on),
    "view.setTypewriterMode": (on) => deps.setTypewriterMode(on),
    "view.stepFontSize": (deltaSteps) => deps.stepEditorFontSize(deltaSteps),
    "view.resetFontSize": () => deps.resetEditorFontSize(),
    "view.toggleFullWidth": (force) => deps.toggleEditorFullWidth(force),
    "view.resetWidths": () => deps.resetSidebarAndEditorWidths(),
    "view.toggleLightDark": () => toggleLightDarkSkin(),
    "view.resetAppearance": () => resetCustomAppearance(),

    // 编辑与检索
    "edit.cnTypography": () => deps.runCnTypography(),
    "edit.copyMarkdown": () => deps.copySelectionAsMarkdown(),
    "edit.openFind": () => {
      deps.onBeforeOpenFind?.();
      openFindBar();
    },

    // 弹窗
    "dialog.openCmdPalette": (query) => openCmdPalette(query),
    "dialog.openPublish": (tab, seedText) => openPublishDialog(tab, seedText),
    "dialog.openSettings": (tab) => openSettingsDialog(tab),
    "dialog.openHelp": () => openHelpDialog(),
    "dialog.openHistory": () => openHistoryDialog(),
    "dialog.openUpdate": (force) => openUpdateDialog(force),
  });

  return commands;
}

export function buildHelpDialogDeps(
  commands: AppCommands,
  queries: Pick<HelpDialogDeps, "showToast" | "isFocusMode" | "isTypewriterMode">,
): HelpDialogDeps {
  return {
    ...queries,
    toggleSourceMode: () => commands.execute("view.toggleSource"),
    toggleSplitPane: (force) => commands.execute("view.toggleSplit", force),
    toggleImmersive: () => commands.execute("view.toggleImmersive"),
    togglePeek: () => commands.execute("view.togglePeek"),
    openFindBar: () => commands.execute("edit.openFind"),
    setFocusMode: (on) => commands.execute("view.setFocusMode", on),
    setTypewriterMode: (on) => commands.execute("view.setTypewriterMode", on),
    stepEditorFontSize: (delta) => commands.execute("view.stepFontSize", delta),
    runCnTypography: () => commands.execute("edit.cnTypography"),
    toggleSidebar: (force, persist) => commands.execute("view.toggleSidebar", force, persist),
    toggleEditorFullWidth: () => commands.execute("view.toggleFullWidth"),
    openPublishDialog: (tab) => commands.execute("dialog.openPublish", tab),
    openSettingsDialog: (tab) => commands.execute("dialog.openSettings", tab),
    createTab: () => commands.execute("file.newTab"),
    switchSidebarPane: (pane, opts) => commands.execute("view.switchSidebarPane", pane, opts),
    openCmdPalette: (query) => commands.execute("dialog.openCmdPalette", query),
    openHistoryDialog: () => {
      void commands.execute("dialog.openHistory");
    },
    openUpdateDialog: (force) => commands.execute("dialog.openUpdate", force),
    openWelcomeWorkspace: () => commands.execute("workspace.openWelcome"),
  };
}

export type FindCmdHostDeps = Pick<
  FindCmdDeps,
  | "getActiveSourceInput"
  | "getActiveTabId"
  | "isMdxActive"
  | "isSourceMode"
  | "isLargeFile"
  | "prepare"
  | "revision"
  | "getEditorHost"
  | "getSettings"
  | "showToast"
  | "isFocusMode"
  | "isTypewriterMode"
>;

export function buildFindCmdDeps(commands: AppCommands, host: FindCmdHostDeps): FindCmdDeps {
  return {
    ...host,
    openMdxExample: () => commands.execute("file.openMdxExample"),
    toggleImmersive: () => commands.execute("view.toggleImmersive"),
    togglePeek: () => commands.execute("view.togglePeek"),
    setImmersiveWing: (wing) => commands.execute("view.setImmersiveWing", wing),
    resetSplitRatio: () => commands.execute("view.resetSplitRatio"),
    toggleSidebar: (force, persist) => commands.execute("view.toggleSidebar", force, persist),
    setOutlineDock: (target) => commands.execute("view.setOutlineDock", target),
    switchSidebarPane: (pane, opts) => commands.execute("view.switchSidebarPane", pane, opts),
    toggleSplitPane: (force) => commands.execute("view.toggleSplit", force),
    toggleSourceMode: () => commands.execute("view.toggleSource"),
    setFocusMode: (on) => commands.execute("view.setFocusMode", on),
    setTypewriterMode: (on) => commands.execute("view.setTypewriterMode", on),
    stepEditorFontSize: (delta) => commands.execute("view.stepFontSize", delta),
    resetEditorFontSize: () => commands.execute("view.resetFontSize"),
    toggleEditorFullWidth: () => commands.execute("view.toggleFullWidth"),
    resetSidebarAndEditorWidths: () => commands.execute("view.resetWidths"),
    runCnTypography: () => commands.execute("edit.cnTypography"),
    copySelectionAsMarkdown: () => commands.execute("edit.copyMarkdown"),
    openFileByPath: (filePath) => commands.execute("file.openByPath", filePath),
    pickFolder: () => commands.execute("workspace.pickFolder"),
    createBrowserWorkspace: () => commands.execute("workspace.createBrowser"),
    openWelcomeWorkspace: () => commands.execute("workspace.openWelcome"),
    exportBrowserWorkspaceToLocal: () => commands.execute("workspace.exportBrowserToLocal"),
    openCloudWorkspace: () => commands.execute("workspace.openCloud"),
  };
}

export interface AppShellExtraHandlers {
  onExternalPrimary: () => void;
  onExternalDiff: () => void;
  onExternalIgnore: () => void;
  onCloudWorkspaceConnected: (meta: ActiveWorkspaceMeta) => void;
  onCloseMobileSidebar: () => void;
}

export function buildAppShellCommandHandlers(
  commands: AppCommands,
  extra: AppShellExtraHandlers,
): AppShellHandlers {
  return {
    ...extra,
    onActivateTab: (id) => commands.execute("file.activateTab", id),
    onCloseTab: (id) => {
      void commands.execute("file.closeTab", id);
    },
    onPickFolder: () => {
      void commands.execute("workspace.pickFolder");
    },
    onCreateBrowserWorkspace: () => {
      void commands.execute("workspace.createBrowser");
    },
    onOpenCloudWorkspace: () => commands.execute("workspace.openCloud"),
    onCloseFolder: () => commands.execute("workspace.closeFolder"),
    onOpenRecentWorkspace: (id) => {
      void commands.execute("workspace.openRecent", id);
    },
    onRemoveRecentWorkspace: (id) => {
      void commands.execute("workspace.removeRecent", id);
    },
    onRefreshRecentWorkspaces: () => {
      void commands.execute("workspace.refreshRecent");
    },
  };
}
