// F1 帮助速查：分组数据与弹窗入口（UI 由 src/components/HelpDialog.tsx 承载）

import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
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

const HELP_GROUPS: Record<HelpGroup, HelpCard[]> = {
  write: [
    {
      icon: "edit",
      name: "真·所见即所得",
      desc: "直接在页面上打字就是最终排版效果，大文档秒开、输入零卡顿，不用切来切去预览。",
    },
    {
      icon: "plus",
      name: "斜杠插入块",
      desc: "在任意空行敲 / 弹出菜单，可插入标题、表格、代码块、公式、流程图、提示框与组件等丰富内容。",
      kbd: "/",
    },
    {
      icon: "layout",
      name: "Mermaid 图表与公式",
      desc: "支持流程图、时序图、甘特图、思维导图等图表与数学公式实时渲染；点击图表可放大预览并单独导出 SVG / PNG。",
    },
    {
      icon: "card",
      name: "MDX 交互组件",
      desc: "在「设置 → 写作与文件」开启后，可直接读写 .mdx 并插入提示框、卡片、步骤条、标签页、折叠面板与二维码。",
      try: () => {
        closeHelpDialog();
        void d().openSettingsDialog("writing");
      },
      tryLabel: "去设置",
    },
    {
      icon: "h3",
      name: "标题级别修改",
      desc: "在普通段落敲 /h1～/h6 可插入或设为对应级别的标题；修改已有标题级别用 Ctrl/⌘+Alt+1～6、命令面板，或在标题开头按 Backspace 逐级退回（H6 一路退到正文）。",
      kbd: "Ctrl/⌘+Alt+1～6",
    },
    {
      icon: "bold",
      name: "选中文字快捷浮条",
      desc: "选中一段文字会浮出小工具条，一键加粗、斜体、删除线、行内代码、插链接或生成金句卡片。",
    },
    {
      icon: "table",
      name: "表格悬浮操作条",
      desc: "鼠标点进表格任意单元格，上方浮现操作条，可增删行列、删表格，编辑就像表格软件一样顺手。",
    },
    {
      icon: "code",
      name: "粘贴 Markdown",
      desc: "粘贴带有标题、列表等标记的 Markdown 时自动排版；用 Ctrl/⌘+Shift+V 保留纯文本。",
    },
    {
      icon: "image",
      name: "图片粘贴与缩放",
      desc: "直接 Ctrl+V 粘贴截图会自动压缩存进当前文件夹；点中图片拖动右下角手柄即可缩放宽度。",
    },
    {
      icon: "code",
      name: "源码视图",
      desc: "在所见即所得和纯 Markdown 源码之间切换，改完切回来立刻渲染。",
      kbd: "Ctrl+/",
      try: () => {
        closeHelpDialog();
        d().toggleSourceMode();
      },
      tryLabel: "试一下",
    },
    {
      icon: "split",
      name: "左右分屏对照",
      desc: "一边写，一边看源码或预览。拖动中线调整左右宽度，双击恢复等宽。选中中线后也能按左右键调整、按回车复位。",
      kbd: "Ctrl+\\",
      try: () => {
        closeHelpDialog();
        d().toggleSplitPane(true);
      },
      tryLabel: "试一下",
    },
    {
      icon: "search",
      name: "页内查找替换",
      desc: "在当前文档里查找关键词，逐个或全部替换为新词。",
      kbd: "Ctrl+F",
      try: () => {
        closeHelpDialog();
        d().openFindBar();
      },
      tryLabel: "试一下",
    },
  ],
  focus: [
    {
      icon: "layout",
      name: "沉浸模式",
      desc: "暂时收起侧栏，保留原来的行宽和分屏。宽屏单栏时，在「写作偏好」里选晨雾或书案。专注和打字机可单独开关。",
      kbd: "F11",
      try: () => {
        closeHelpDialog();
        d().toggleImmersive();
      },
    },
    {
      icon: "file",
      name: "大纲目录",
      desc: "按 Ctrl+J（Mac 用 ⌘J）打开目录。用 ↑ ↓ 选章节或段落，按 Enter 跳转，按 Esc 关闭。",
      kbd: "Ctrl+J",
      try: () => {
        closeHelpDialog();
        d().togglePeek();
      },
    },
    {
      icon: "focus",
      name: "专注模式",
      desc: "只高亮你正在写的那一段，其余内容柔化淡出，连续打字时顶底栏自动调暗，减少干扰。",
      try: () => {
        closeHelpDialog();
        d().setFocusMode(!d().isFocusMode());
      },
      tryLabel: "试一下",
    },
    {
      icon: "typewriter",
      name: "打字机模式",
      desc: "打字时光标所在行始终保持在屏幕中央并轻度高亮，写长文不用低头盯着屏幕最底边。",
      try: () => {
        closeHelpDialog();
        d().setTypewriterMode(!d().isTypewriterMode());
      },
      tryLabel: "试一下",
    },
    {
      icon: "typography",
      name: "自由缩放字号",
      desc: "按住 Ctrl 滚动鼠标滚轮，或按 Ctrl++ / Ctrl+- 实时调节阅读字号，Ctrl+0 一键恢复默认。",
      kbd: "Ctrl+滚轮",
      try: () => {
        closeHelpDialog();
        d().stepEditorFontSize(1);
      },
      tryLabel: "放大试试",
    },
    {
      icon: "check",
      name: "中文排版管家",
      desc: "一键自动修正中英文空格与标点（如「中文English」→「中文 English」），支持 Ctrl+Z 整批撤回。",
      kbd: "Alt+Shift+T",
      try: () => {
        closeHelpDialog();
        d().runCnTypography();
      },
      tryLabel: "试一下",
    },
    {
      icon: "sidebar",
      name: "侧栏 / 大纲",
      desc: "左侧文件树浏览与管理本地笔记，大纲页按标题快速跳转到文档任意位置。",
      kbd: "Ctrl+B",
      try: () => {
        closeHelpDialog();
        d().toggleSidebar();
      },
      tryLabel: "打开",
    },
    {
      icon: "layout",
      name: "侧栏与写作偏好",
      desc: "拖动侧栏右缘调宽，双击复位。点右下角「写作偏好」可调版心、字号和行距。",
      try: () => {
        closeHelpDialog();
        d().toggleEditorFullWidth();
      },
      tryLabel: "试全宽",
    },
  ],
  publish: [
    {
      icon: "publish",
      name: "一稿多发",
      desc: "同一篇文章一键复制成公众号（内联样式+外链脚注）、知乎、掘金的格式，到目标平台直接粘贴。",
      kbd: "Ctrl+Shift+C",
      try: () => {
        closeHelpDialog();
        d().openPublishDialog("wechat");
      },
      tryLabel: "打开",
    },
    {
      icon: "card",
      name: "金句分享卡片",
      desc: "选中文字可生成单张金句卡。也可把整篇文档分页，添加封面和署名，逐页保存或一次下载 ZIP。",
      try: () => {
        closeHelpDialog();
        d().openPublishDialog("card");
      },
      tryLabel: "打开",
    },
    {
      icon: "file",
      name: "免依赖导出",
      desc: "不用装 Pandoc / WPS / Word，直接导出 Word (.docx)、单文件 HTML、EPUB 电子书、Markdown 副本，或通过系统打印保存 PDF。",
      try: () => {
        closeHelpDialog();
        d().openPublishDialog("export");
      },
      tryLabel: "打开",
    },
    {
      icon: "file",
      name: "打印当前文档",
      desc: "自动按当前排版样式与印刷配色打印，图表清晰，源码模式下也能直接使用。",
      kbd: "Ctrl/⌘+P",
    },
    {
      icon: "copy",
      name: "专业复制",
      desc: "代码块右上角一键复制纯代码；选中任意文字按 Ctrl+Alt+C 复制为精确 Markdown。",
      kbd: "Ctrl+Alt+C",
    },
  ],
  efficiency: [
    {
      icon: "settings",
      name: "设置中心",
      desc: "一个地方管理皮肤、跟随系统深浅色、字体选择、字号行距、快捷键自定义、自定义 CSS 主题与更新偏好，随时按 Ctrl+, 打开。",
      kbd: "Ctrl+,",
      try: () => {
        closeHelpDialog();
        void d().openSettingsDialog();
      },
      tryLabel: "打开",
    },
    {
      icon: "file",
      name: "云端笔记仓库",
      desc: "在左上角工作区菜单连接 GitHub、Gitee 与 WebDAV，支持只读浏览与按间隔自动保存，并可快速切换最近工作区。",
    },
    {
      icon: "code",
      name: "自定义 CSS 主题",
      desc: "在设置中心导入 .css 主题文件，或插入代码片段微调外观；写坏了可用命令面板一键重置。",
      try: () => {
        closeHelpDialog();
        void d().openSettingsDialog("appearance");
      },
      tryLabel: "去设置",
    },
    {
      icon: "refresh",
      name: "CSS 急救重置",
      desc: "自定义 CSS 写坏导致界面不可用时，按 Windows Ctrl+Alt+Shift+0 或 macOS ⌘⌥⇧0，无需进设置即可清空外部主题与内联 CSS。",
      kbd: "Ctrl+Alt+Shift+0",
    },
    {
      icon: "filePlus",
      name: "多标签页",
      desc: "顶部可以同时打开多篇文档，点标签切换，标签上的小圆点表示有未保存修改（Alt+N 新建，Alt+W 关闭，避免与浏览器标签页快捷键冲突）。",
      kbd: "Alt+N / Alt+W",
      try: () => {
        closeHelpDialog();
        d().createTab();
      },
      tryLabel: "新建",
    },
    {
      icon: "search",
      name: "搜索整个文件夹",
      desc: "输入关键词后按回车，点击结果就能跳到对应位置。",
      kbd: "Ctrl+Shift+F",
      try: () => {
        closeHelpDialog();
        d().toggleSidebar(true, false);
        d().switchSidebarPane("search", { persist: false, autoFocus: true });
      },
      tryLabel: "试一下",
    },
    {
      icon: "command",
      name: "万能命令面板",
      desc: "所有功能都在这一个框里：输入命令名、文件名或皮肤名（支持实时预览），回车即可执行。",
      kbd: "Ctrl+K / Ctrl+Shift+P",
      try: () => {
        closeHelpDialog();
        d().openCmdPalette();
      },
      tryLabel: "打开",
    },
    {
      icon: "history",
      name: "版本时光机",
      desc: "写作时定期留档，手动保存和关闭时保留最新版本。可以对比改动、一键恢复，也能按 Ctrl+Z 撤回。",
      try: () => {
        closeHelpDialog();
        d().openHistoryDialog();
      },
      tryLabel: "打开",
    },
    {
      icon: "file",
      name: "内置「欢迎使用」文档",
      desc: "打开浏览器内预置的欢迎与排版指南文件夹；即便之前关闭或删过，也能一键重新找回。",
      try: () => {
        closeHelpDialog();
        void d().openWelcomeWorkspace?.();
      },
      tryLabel: "打开",
    },
    {
      icon: "palette",
      name: "6 套精品皮肤切换",
      desc: "青瓷 / 笺纸 / 刊物 / 深靛 / 玄石 / 松烟，支持右下角调色盘悬停预览、一键明暗切换与跟随系统深浅色。",
      kbd: "Ctrl+Shift+D",
      try: () => {
        closeHelpDialog();
        d().openCmdPalette("皮肤");
      },
      tryLabel: "切皮肤",
    },
    {
      icon: "external",
      name: "离线安装与版本更新",
      desc: "支持在 Chrome / Edge 地址栏一键安装到桌面，断网照常写作；点击底部版本号可检查并刷新至最新网页版本。",
      try: () => {
        closeHelpDialog();
        void d().openUpdateDialog(true);
      },
      tryLabel: "检查更新",
    },
  ],
};

export function getHelpGroups(): Record<HelpGroup, HelpCard[]> {
  if (bridge.isFsApiSupported()) return HELP_GROUPS;
  return {
    write: HELP_GROUPS.write.map((card) =>
      card.name === "图片粘贴与缩放"
        ? {
            ...card,
            desc: "直接 Ctrl+V 粘贴截图可嵌入正文或存入已连接的云端仓库；点中图片拖动右下角手柄即可缩放宽度。",
          }
        : card,
    ),
    focus: HELP_GROUPS.focus.map((card) =>
      card.name === "侧栏 / 大纲"
        ? {
            ...card,
            desc: "左侧文件树浏览与管理云端笔记，大纲页按标题快速跳转到文档任意位置。",
          }
        : card,
    ),
    publish: HELP_GROUPS.publish,
    efficiency: HELP_GROUPS.efficiency,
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
