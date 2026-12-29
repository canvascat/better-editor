// F1 帮助速查：分组数据与弹窗入口（UI 由 src/components/HelpDialog.tsx 承载）

import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import { t } from "../i18n";
import { bridge } from "../services/bridge";
import { setHelpDialogOpen } from "../store/dialogStore";
import { type IconName } from "../utils/icons";
import { flushReactUpdate } from "./reactMount";
import type { SidebarOptions, SidebarPane } from "./sidebarState";
import type { SettingsTab } from "./types";

export type HelpGroup = "write" | "focus" | "publish" | "efficiency";

export interface HelpDialogDeps {
  showToast: (message: string) => void;
  toggleSourceMode: () => void;
  toggleSplitPane: (force?: boolean) => void;
  toggleImmersive: () => void;
  togglePeek: () => void;
  openFindBar: () => void;
  setFocusMode: (on: boolean) => void;
  isFocusMode: () => boolean;
  setTypewriterMode: (on: boolean) => void;
  isTypewriterMode: () => boolean;
  stepEditorFontSize: (delta: number) => void;
  runCnTypography: () => void;
  toggleSidebar: (force?: boolean, persist?: boolean) => void;
  toggleEditorFullWidth: () => void;
  openPublishDialog: (tab: "wechat" | "card" | "export") => void;
  openSettingsDialog: (tab?: SettingsTab) => Promise<void>;
  createTab: () => void;
  switchSidebarPane: (pane: SidebarPane, opts?: SidebarOptions) => void;
  openCmdPalette: (query?: string) => void;
  openHistoryDialog: () => void;
  openUpdateDialog: (force?: boolean) => Promise<void>;
  openWelcomeWorkspace?: () => Promise<void> | void;
}

export interface HelpCard {
  icon: IconName;
  name: string;
  desc: string;
  kbd?: string;
  /** 双语搜索关键词（保证英文模式下搜中文词也能命中） */
  keywords?: string;
  /** 一键直达动作 */
  try?: () => void;
  tryLabel?: string;
}

let deps: HelpDialogDeps | null = null;

function d(): HelpDialogDeps {
  if (!deps) throw new Error("帮助弹窗尚未初始化");
  return deps;
}

export function getHelpDeps(): HelpDialogDeps | null {
  return deps;
}

export function initHelpDialog(next: HelpDialogDeps): void {
  deps = next;
}

export function closeHelpDialog(): void {
  flushReactUpdate(() => {
    setHelpDialogOpen(false);
  });
}

export function getHelpGroups(): Record<HelpGroup, HelpCard[]> {
  const fsSupported = bridge.isFsApiSupported();
  return {
    write: [
      {
        icon: "edit",
        name: t("help.card.wysiwyg.name"),
        desc: t("help.card.wysiwyg.desc"),
        keywords: "所见即所得 排版 wysiwyg live edit",
      },
      {
        icon: "plus",
        name: t("help.card.slash.name"),
        desc: t("help.card.slash.desc"),
        kbd: "/",
        keywords: "斜杠 插入 菜单 slash block",
      },
      {
        icon: "layout",
        name: t("help.card.mermaid.name"),
        desc: t("help.card.mermaid.desc"),
        keywords: "mermaid 图表 公式 流程图 时序图 diagram math svg png",
      },
      {
        icon: "card",
        name: t("help.card.mdx.name"),
        desc: t("help.card.mdx.desc"),
        keywords: "mdx 组件 卡片 选项卡 component",
        try: () => {
          closeHelpDialog();
          void d().openSettingsDialog("writing");
        },
        tryLabel: t("help.tryGoSettings"),
      },
      {
        icon: "h3",
        name: t("help.card.heading.name"),
        desc: t("help.card.heading.desc"),
        kbd: "Ctrl/⌘+Alt+1～6",
        keywords: "标题 heading h1 h2 h3 h4 h5 h6",
      },
      {
        icon: "bold",
        name: t("help.card.bubble.name"),
        desc: t("help.card.bubble.desc"),
        keywords: "选中 浮条 加粗 斜体 toolbar bubble bold italic",
      },
      {
        icon: "table",
        name: t("help.card.table.name"),
        desc: t("help.card.table.desc"),
        keywords: "表格 行 列 table",
      },
      {
        icon: "code",
        name: t("help.card.pasteMd.name"),
        desc: t("help.card.pasteMd.desc"),
        keywords: "粘贴 markdown paste plain text",
      },
      {
        icon: "image",
        name: t("help.card.image.name"),
        desc: fsSupported ? t("help.card.image.desc") : t("help.card.image.descCloud"),
        keywords: "图片 粘贴 缩放 image screenshot resize",
      },
      {
        icon: "code",
        name: t("help.card.source.name"),
        desc: t("help.card.source.desc"),
        kbd: "Ctrl+/",
        keywords: "源码 markdown source raw",
        try: () => {
          closeHelpDialog();
          d().toggleSourceMode();
        },
        tryLabel: t("help.tryDefault"),
      },
      {
        icon: "split",
        name: t("help.card.split.name"),
        desc: t("help.card.split.desc"),
        kbd: "Ctrl+\\",
        keywords: "分屏 预览 split preview",
        try: () => {
          closeHelpDialog();
          d().toggleSplitPane(true);
        },
        tryLabel: t("help.tryDefault"),
      },
      {
        icon: "search",
        name: t("help.card.find.name"),
        desc: t("help.card.find.desc"),
        kbd: "Ctrl+F",
        keywords: "查找 替换 find replace search",
        try: () => {
          closeHelpDialog();
          d().openFindBar();
        },
        tryLabel: t("help.tryDefault"),
      },
    ],
    focus: [
      {
        icon: "layout",
        name: t("help.card.immersive.name"),
        desc: t("help.card.immersive.desc"),
        kbd: "F11",
        keywords: "沉浸 模式 immersive",
        try: () => {
          closeHelpDialog();
          d().toggleImmersive();
        },
      },
      {
        icon: "file",
        name: t("help.card.outline.name"),
        desc: t("help.card.outline.desc"),
        kbd: "Ctrl+J",
        keywords: "大纲 目录 outline toc",
        try: () => {
          closeHelpDialog();
          d().togglePeek();
        },
      },
      {
        icon: "focus",
        name: t("help.card.focus.name"),
        desc: t("help.card.focus.desc"),
        keywords: "专注 focus",
        try: () => {
          closeHelpDialog();
          d().setFocusMode(!d().isFocusMode());
        },
        tryLabel: t("help.tryDefault"),
      },
      {
        icon: "typewriter",
        name: t("help.card.typewriter.name"),
        desc: t("help.card.typewriter.desc"),
        keywords: "打字机 typewriter",
        try: () => {
          closeHelpDialog();
          d().setTypewriterMode(!d().isTypewriterMode());
        },
        tryLabel: t("help.tryDefault"),
      },
      {
        icon: "typography",
        name: t("help.card.zoom.name"),
        desc: t("help.card.zoom.desc"),
        kbd: t("help.card.zoom.kbd"),
        keywords: "字号 缩放 zoom font size",
        try: () => {
          closeHelpDialog();
          d().stepEditorFontSize(1);
        },
        tryLabel: t("help.tryZoom"),
      },
      {
        icon: "check",
        name: t("help.card.cnTypo.name"),
        desc: t("help.card.cnTypo.desc"),
        kbd: "Alt+Shift+T",
        keywords: "中文 排版 空格 typography cjk",
        try: () => {
          closeHelpDialog();
          d().runCnTypography();
        },
        tryLabel: t("help.tryDefault"),
      },
      {
        icon: "sidebar",
        name: t("help.card.sidebar.name"),
        desc: fsSupported ? t("help.card.sidebar.desc") : t("help.card.sidebar.descCloud"),
        kbd: "Ctrl+B",
        keywords: "侧栏 文件树 大纲 sidebar outline",
        try: () => {
          closeHelpDialog();
          d().toggleSidebar();
        },
        tryLabel: t("help.tryOpen"),
      },
      {
        icon: "layout",
        name: t("help.card.width.name"),
        desc: t("help.card.width.desc"),
        keywords: "侧栏 写作偏好 版心 宽度 width",
        try: () => {
          closeHelpDialog();
          d().toggleEditorFullWidth();
        },
        tryLabel: t("help.tryFullWidth"),
      },
    ],
    publish: [
      {
        icon: "publish",
        name: t("help.card.publish.name"),
        desc: t("help.card.publish.desc"),
        kbd: "Ctrl+Shift+C",
        keywords: "一稿多发 公众号 知乎 掘金 publish wechat zhihu",
        try: () => {
          closeHelpDialog();
          d().openPublishDialog("wechat");
        },
        tryLabel: t("help.tryOpen"),
      },
      {
        icon: "card",
        name: t("help.card.card.name"),
        desc: t("help.card.card.desc"),
        keywords: "金句 卡片 图文 zip card quote",
        try: () => {
          closeHelpDialog();
          d().openPublishDialog("card");
        },
        tryLabel: t("help.tryOpen"),
      },
      {
        icon: "file",
        name: t("help.card.export.name"),
        desc: t("help.card.export.desc"),
        keywords: "导出 word docx html epub pdf markdown export",
        try: () => {
          closeHelpDialog();
          d().openPublishDialog("export");
        },
        tryLabel: t("help.tryOpen"),
      },
      {
        icon: "file",
        name: t("help.card.print.name"),
        desc: t("help.card.print.desc"),
        kbd: "Ctrl/⌘+P",
        keywords: "打印 pdf print",
      },
      {
        icon: "copy",
        name: t("help.card.copy.name"),
        desc: t("help.card.copy.desc"),
        kbd: "Ctrl+Alt+C",
        keywords: "复制 markdown copy",
      },
    ],
    efficiency: [
      {
        icon: "settings",
        name: t("help.card.settings.name"),
        desc: t("help.card.settings.desc"),
        kbd: "Ctrl+,",
        keywords: "设置 settings preferences",
        try: () => {
          closeHelpDialog();
          void d().openSettingsDialog();
        },
        tryLabel: t("help.tryOpen"),
      },
      {
        icon: "file",
        name: t("help.card.cloud.name"),
        desc: t("help.card.cloud.desc"),
        keywords: "云端 github gitee webdav cloud repo",
      },
      {
        icon: "code",
        name: t("help.card.customCss.name"),
        desc: t("help.card.customCss.desc"),
        keywords: "自定义 css 主题 theme",
        try: () => {
          closeHelpDialog();
          void d().openSettingsDialog("appearance");
        },
        tryLabel: t("help.tryGoSettings"),
      },
      {
        icon: "refresh",
        name: t("help.card.cssReset.name"),
        desc: t("help.card.cssReset.desc"),
        kbd: "Ctrl+Alt+Shift+0",
        keywords: "css 急救 重置 reset",
      },
      {
        icon: "filePlus",
        name: t("help.card.tabs.name"),
        desc: t("help.card.tabs.desc"),
        kbd: "Alt+N / Alt+W",
        keywords: "标签页 tab",
        try: () => {
          closeHelpDialog();
          d().createTab();
        },
        tryLabel: t("help.tryNew"),
      },
      {
        icon: "search",
        name: t("help.card.wsSearch.name"),
        desc: t("help.card.wsSearch.desc"),
        kbd: "Ctrl+Shift+F",
        keywords: "搜索 文件夹 工作区 search workspace",
        try: () => {
          closeHelpDialog();
          d().toggleSidebar(true, false);
          d().switchSidebarPane("search", { persist: false, autoFocus: true });
        },
        tryLabel: t("help.tryDefault"),
      },
      {
        icon: "command",
        name: t("help.card.cmd.name"),
        desc: t("help.card.cmd.desc"),
        kbd: "Ctrl+K / Ctrl+Shift+P",
        keywords: "命令面板 command palette",
        try: () => {
          closeHelpDialog();
          d().openCmdPalette();
        },
        tryLabel: t("help.tryOpen"),
      },
      {
        icon: "history",
        name: t("help.card.history.name"),
        desc: t("help.card.history.desc"),
        keywords: "时光机 历史 快照 history version",
        try: () => {
          closeHelpDialog();
          d().openHistoryDialog();
        },
        tryLabel: t("help.tryOpen"),
      },
      {
        icon: "file",
        name: t("help.card.welcome.name"),
        desc: t("help.card.welcome.desc"),
        keywords: "欢迎使用 内置 文档 welcome docs",
        try: () => {
          closeHelpDialog();
          void d().openWelcomeWorkspace?.();
        },
        tryLabel: t("help.tryOpen"),
      },
      {
        icon: "palette",
        name: t("help.card.skins.name"),
        desc: t("help.card.skins.desc"),
        kbd: "Ctrl+Shift+D",
        keywords: "皮肤 主题 skin theme",
        try: () => {
          closeHelpDialog();
          d().openCmdPalette(t("help.skinSearchQuery"));
        },
        tryLabel: t("help.trySkin"),
      },
      {
        icon: "external",
        name: t("help.card.pwaUpdate.name"),
        desc: t("help.card.pwaUpdate.desc"),
        keywords: "离线 安装 更新 pwa update",
        try: () => {
          closeHelpDialog();
          void d().openUpdateDialog(true);
        },
        tryLabel: t("help.tryCheckUpdate"),
      },
    ],
  };
}

export function openHelpDialog(): void {
  ensureAppDialogsMounted();
  flushReactUpdate(() => {
    setHelpDialogOpen(true);
  });
}

export function bindHelpDialogEvents(): void {
  // React 帮助弹窗自行绑定事件，保留空导出兼容既有调用
}
