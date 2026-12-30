import type { DiagramFrame } from "../services/mermaid";
import type { CustomThemeMeta, PendingWorkspaceInfo } from "../services/bridge";
import type { PublishPlatform, PublishThemeKey } from "../services/publish";
import type { UpdateInfo } from "../services/updater";
import type { SkinId } from "../styles/skins";
import type { SettingsTab } from "../ui/types";
import { createStore } from "./createStore";

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  primaryText: string;
  secondaryText?: string;
  cancelText?: string;
  danger?: boolean;
  onCompare?: () => void;
}

export interface InputDialogOptions {
  title: string;
  label: string;
  value: string;
  placeholder?: string;
  validate?: (val: string) => string | null;
}

export type ConfirmChoice = "primary" | "secondary" | "cancel";

export interface UpdateDialogState {
  checking: boolean;
  busy: boolean;
  info: UpdateInfo | null;
}

export interface ProgressDialogState {
  open: boolean;
  title: string;
  percent: number;
  text: string;
}

export interface ConflictDialogState {
  open: boolean;
  title: string;
  oldText: string;
  newText: string;
  onLoad: (() => void) | null;
  onClose?: (() => void) | null;
}

export interface HistorySnapEntry {
  ts: number;
  size: number;
}

export interface HistoryDialogState {
  open: boolean;
  busy: boolean;
  snaps: HistorySnapEntry[];
  selectedTs: number | null;
  identical: boolean;
  diffData: { oldText: string; newText: string } | null;
  statusMessage: string;
}

export type PublishTab = "wechat" | "card" | "export";

export interface PublishDialogState {
  open: boolean;
  tab: PublishTab;
  platform: PublishPlatform;
  themeKey: PublishThemeKey;
  previewWidth: "desktop" | "mobile";
  previewHtml: string;
  previewLoading: boolean;
  cardText: string;
  cardAuthor: string;
  cardSkin: SkinId;
  openSeq: number;
}

export type CssStatusLevel = "ok" | "warn" | "error";

export interface SettingsDialogState {
  open: boolean;
  tab: SettingsTab;
  appVersion: string;
  customThemes: CustomThemeMeta[];
  cssStatusLevel: CssStatusLevel;
  cssStatusMessage: string;
  themeHintLevel: CssStatusLevel;
  themeHintMessage: string;
  openSeq: number;
  customCssResetSeq: number;
}

export interface CmdPaletteState {
  open: boolean;
  initialQuery: string;
  openSeq: number;
}

export interface TreeContextMenuState {
  open: boolean;
  mode: "context" | "dropdown";
  anchorEl: HTMLElement | null;
  targetDir: string;
  itemPath: string | null;
  itemKind: "file" | "dir" | null;
}

export interface DiagramViewerState {
  open: boolean;
  frame: DiagramFrame | null;
  bgColor?: string;
  title?: string;
  owner?: object | symbol;
  openSeq: number;
}

export interface WorkspaceRestoreDialogState {
  open: boolean;
  workspace: PendingWorkspaceInfo | null;
  busy: boolean;
  onResume: (() => Promise<void>) | null;
  onPickOther: (() => Promise<void>) | null;
}

export interface DialogState {
  confirm: {
    options: ConfirmDialogOptions;
    resolve: (choice: ConfirmChoice) => void;
  } | null;
  input: {
    options: InputDialogOptions;
    resolve: (value: string | null) => void;
  } | null;
  helpOpen: boolean;
  changelogOpen: boolean;
  cloudWorkspaceOpen: boolean;
  update: UpdateDialogState;
  progress: ProgressDialogState;
  conflict: ConflictDialogState;
  history: HistoryDialogState;
  cmd: CmdPaletteState;
  publish: PublishDialogState;
  settings: SettingsDialogState;
  diagramViewer: DiagramViewerState;
  workspaceRestore: WorkspaceRestoreDialogState;
  treeMenu: TreeContextMenuState;
}

function createInitialDialogState(): DialogState {
  return {
    confirm: null,
    input: null,
    helpOpen: false,
    changelogOpen: false,
    cloudWorkspaceOpen: false,
    update: {
      checking: false,
      busy: false,
      info: null,
    },
    progress: {
      open: false,
      title: "",
      percent: 0,
      text: "",
    },
    conflict: {
      open: false,
      title: "",
      oldText: "",
      newText: "",
      onLoad: null,
    },
    history: {
      open: false,
      busy: false,
      snaps: [],
      selectedTs: null,
      identical: false,
      diffData: null,
      statusMessage: "",
    },
    cmd: {
      open: false,
      initialQuery: "",
      openSeq: 0,
    },
    publish: {
      open: false,
      tab: "wechat",
      platform: "wechat",
      themeKey: "blue",
      previewWidth: "desktop",
      previewHtml: "",
      previewLoading: false,
      cardText: "",
      cardAuthor: "",
      cardSkin: "porcelain",
      openSeq: 0,
    },
    settings: {
      open: false,
      tab: "appearance",
      appVersion: "",
      customThemes: [],
      cssStatusLevel: "ok",
      cssStatusMessage: "输入后防抖 220ms 实时生效并保存；写坏了可按 Ctrl+Alt+Shift+0 一键重置",
      themeHintLevel: "ok",
      themeHintMessage: "主题叠加在当前基础皮肤之上，可随时切回内置皮肤。",
      openSeq: 0,
      customCssResetSeq: 0,
    },
    diagramViewer: {
      open: false,
      frame: null,
      openSeq: 0,
    },
    workspaceRestore: {
      open: false,
      workspace: null,
      busy: false,
      onResume: null,
      onPickOther: null,
    },
    treeMenu: {
      open: false,
      mode: "context",
      anchorEl: null,
      targetDir: "",
      itemPath: null,
      itemKind: null,
    },
  };
}

export const dialogStore = createStore<DialogState>(createInitialDialogState);

export function openConfirmModal(options: ConfirmDialogOptions): Promise<ConfirmChoice> {
  if (dialogStore.getState().confirm) return Promise.resolve("cancel");
  return new Promise<ConfirmChoice>((resolve) => {
    dialogStore.setState({ confirm: { options, resolve } });
  });
}

export function settleConfirmModal(choice: ConfirmChoice): void {
  const current = dialogStore.getState().confirm;
  if (!current) return;
  dialogStore.setState({ confirm: null });
  current.resolve(choice);
}

export function openInputModal(options: InputDialogOptions): Promise<string | null> {
  if (dialogStore.getState().input) {
    settleInputModal(null);
  }
  return new Promise<string | null>((resolve) => {
    dialogStore.setState({ input: { options, resolve } });
  });
}

export function settleInputModal(value: string | null): void {
  const current = dialogStore.getState().input;
  if (!current) return;
  dialogStore.setState({ input: null });
  current.resolve(value);
}

export function setHelpDialogOpen(helpOpen: boolean): void {
  dialogStore.setState({ helpOpen });
}

export function setChangelogDialogOpen(changelogOpen: boolean): void {
  dialogStore.setState({ changelogOpen });
}

export function setCloudWorkspaceOpen(cloudWorkspaceOpen: boolean): void {
  dialogStore.setState({ cloudWorkspaceOpen });
}

export function setUpdateDialogState(patch: Partial<UpdateDialogState>): void {
  dialogStore.setState((state) => ({
    update: { ...state.update, ...patch },
  }));
}

export function setProgressDialogState(patch: Partial<ProgressDialogState>): void {
  dialogStore.setState((state) => ({
    progress: { ...state.progress, ...patch },
  }));
}

export function closeProgressDialog(): void {
  dialogStore.setState({
    progress: { open: false, title: "", percent: 0, text: "" },
  });
}

export function setConflictDialogState(patch: Partial<ConflictDialogState>): void {
  dialogStore.setState((state) => ({
    conflict: { ...state.conflict, ...patch },
  }));
}

export function closeConflictDialog(invokeClose = true): void {
  const prev = dialogStore.getState().conflict;
  dialogStore.setState({
    conflict: { open: false, title: "", oldText: "", newText: "", onLoad: null, onClose: null },
  });
  if (invokeClose) prev.onClose?.();
}

export function setHistoryDialogState(patch: Partial<HistoryDialogState>): void {
  dialogStore.setState((state) => ({
    history: { ...state.history, ...patch },
  }));
}

export function closeHistoryDialog(): void {
  dialogStore.setState((state) => ({
    history: {
      ...state.history,
      open: false,
      busy: false,
      selectedTs: null,
      identical: false,
      diffData: null,
      statusMessage: "",
    },
  }));
}

export function openCmdPaletteModal(initialQuery = ""): void {
  dialogStore.setState((state) => ({
    cmd: { open: true, initialQuery, openSeq: state.cmd.openSeq + 1 },
  }));
}

export function closeCmdPaletteModal(): void {
  dialogStore.setState((state) => ({
    cmd: { ...state.cmd, open: false },
  }));
}

export function setPublishDialogState(patch: Partial<PublishDialogState>): void {
  dialogStore.setState((state) => ({
    publish: { ...state.publish, ...patch },
  }));
}

export function closePublishDialogState(): void {
  dialogStore.setState((state) => ({
    publish: { ...state.publish, open: false, previewHtml: "", previewLoading: false },
  }));
}

export function setSettingsDialogState(patch: Partial<SettingsDialogState>): void {
  dialogStore.setState((state) => ({
    settings: { ...state.settings, ...patch },
  }));
}

export function closeSettingsDialogState(): void {
  dialogStore.setState((state) => ({
    settings: { ...state.settings, open: false },
  }));
}

export function openDiagramViewerState(input: {
  frame: DiagramFrame;
  bgColor?: string;
  title?: string;
  owner?: object | symbol;
}): void {
  dialogStore.setState((state) => ({
    diagramViewer: {
      open: true,
      frame: input.frame,
      bgColor: input.bgColor,
      title: input.title,
      owner: input.owner,
      openSeq: state.diagramViewer.openSeq + 1,
    },
  }));
}

export function closeDiagramViewerState(): void {
  dialogStore.setState((state) => ({
    diagramViewer: {
      ...state.diagramViewer,
      open: false,
      frame: null,
      bgColor: undefined,
      title: undefined,
      owner: undefined,
    },
  }));
}

export function closeDiagramViewerIfOwnerState(owner: object | symbol): void {
  const current = dialogStore.getState().diagramViewer;
  if (!current.open || current.owner !== owner) return;
  closeDiagramViewerState();
}

export function openWorkspaceRestoreModal(input: {
  workspace: PendingWorkspaceInfo;
  onResume: () => Promise<void>;
  onPickOther: () => Promise<void>;
}): void {
  dialogStore.setState({
    workspaceRestore: {
      open: true,
      workspace: input.workspace,
      busy: false,
      onResume: input.onResume,
      onPickOther: input.onPickOther,
    },
  });
}

export function setWorkspaceRestoreBusy(busy: boolean): void {
  dialogStore.setState((state) => ({
    workspaceRestore: { ...state.workspaceRestore, busy },
  }));
}

export function closeWorkspaceRestoreModal(): void {
  dialogStore.setState({
    workspaceRestore: {
      open: false,
      workspace: null,
      busy: false,
      onResume: null,
      onPickOther: null,
    },
  });
}

export function setTreeContextMenuState(patch: Partial<TreeContextMenuState>): void {
  dialogStore.setState((state) => ({
    treeMenu: { ...state.treeMenu, ...patch },
  }));
}

export function resetTreeContextMenuState(): void {
  dialogStore.setState({
    treeMenu: {
      open: false,
      mode: "context",
      anchorEl: null,
      targetDir: "",
      itemPath: null,
      itemKind: null,
    },
  });
}

export function isConfirmOrInputDialogOpen(): boolean {
  const { confirm, input } = dialogStore.getState();
  return Boolean(confirm || input);
}

export function hasOpenModalDialog(ignoreDialogId?: string): boolean {
  const {
    confirm,
    input,
    helpOpen,
    cloudWorkspaceOpen,
    progress,
    conflict,
    history,
    cmd,
    publish,
    settings,
    diagramViewer,
    workspaceRestore,
  } = dialogStore.getState();
  if (
    confirm ||
    input ||
    helpOpen ||
    cloudWorkspaceOpen ||
    progress.open ||
    (conflict.open && ignoreDialogId !== "conflict-dialog") ||
    history.open ||
    cmd.open ||
    publish.open ||
    settings.open ||
    diagramViewer.open ||
    workspaceRestore.open
  ) {
    return true;
  }
  const openDomDialogs = document.querySelectorAll('dialog[open], [role="dialog"][data-open]');
  for (const el of openDomDialogs) {
    if (ignoreDialogId && el.id === ignoreDialogId) continue;
    return true;
  }
  return false;
}
