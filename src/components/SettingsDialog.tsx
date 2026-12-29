import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  CloudUpload,
  Contrast,
  Info,
  Keyboard,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import { APP_NAME } from "@/appInfo";
import { ImageHostSettingsPanel } from "@/components/ImageHostSettingsPanel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import {
  bridge,
  isImageHostConfigured,
  normalizeImageHostSettings,
  wasSettingsLoadFailed,
} from "@/services/bridge";
import type { SettingsDialogState } from "@/store/dialogStore";
import { useDialogStore, useSettingsStore } from "@/store/useStore";
import { SKINS, migrateSkinId, type SkinId } from "@/styles/skins";
import {
  assetDirectoryError,
  closeSettingsDialog,
  handleAboutExportTemplate,
  handleAboutOpenIssues,
  handleAboutOpenRepo,
  handleAboutShare,
  handleAssetModeChange,
  handleAssetNameCommit,
  handleAutoUpdateChange,
  handleCheckUpdateClick,
  handleCustomThemeSelect,
  handleRestoreSessionChange,
  handleShowPublishChange,
  handleThemeCreateTemplate,
  handleThemeExport,
  handleThemeFollowSystemChange,
  handleThemeImport,
  handleThemeRefresh,
  openMdxExample,
  resetAllCustomShortcuts,
  resetCustomShortcut,
  setAutoSave,
  setCloudAutoSave,
  setCloudAutoSaveIntervalSec,
  setCustomShortcut,
  setEnableMdx,
  setReadingTime,
  switchSettingsTab,
} from "@/ui/settingsDialog";
import {
  SHORTCUT_CATEGORIES,
  SHORTCUT_DEFS,
  eventToShortcutCombo,
  formatShortcutCombo,
  getEffectiveShortcut,
  hasAnyCustomShortcut,
  isShortcutCustomized,
  validateRecordedShortcut,
  type CustomizableShortcutId,
} from "@/ui/shortcuts";
import {
  SETTINGS_CARD_CLASS,
  SETTINGS_SECTION_CLASS,
  SETTINGS_SECTION_TITLE_CLASS,
  SettingsGroupCard,
  SettingsRow,
  SettingsToggle,
} from "./SettingsPrimitives";
import { FontPreferences } from "./FontPreferences";
import { TypographyPreferences, WritingModePreferences } from "./WritingPreferences";
import {
  applySampleCustomCss,
  applySkin,
  clearCustomCss,
  insertCustomCssSnippet,
  normalizeDarkSkin,
  normalizeLightSkin,
  scheduleCustomCssInput,
  setPreferredSkin,
} from "@/ui/skinEngine";
import type { SettingsTab } from "@/ui/types";
import { fmtVer, triggerApplyPwaUpdate } from "@/ui/updateDialog";

interface SettingsNavItem {
  id: SettingsTab;
  label: string;
  icon: typeof Contrast;
  dividerBefore?: boolean;
}

const SETTINGS_TABS: SettingsNavItem[] = [
  { id: "appearance", label: "外观与主题", icon: Contrast },
  { id: "writing", label: "写作与文件", icon: SlidersHorizontal },
  { id: "image-host", label: "图床服务", icon: CloudUpload },
  { id: "shortcuts", label: "快捷键", icon: Keyboard },
  { id: "about", label: "更新与关于", icon: Info, dividerBefore: true },
];

const TAB_LABELS: Record<SettingsTab, string> = {
  appearance: "外观与主题",
  writing: "写作与文件",
  "image-host": "图床服务",
  shortcuts: "快捷键",
  about: "更新与关于",
};

interface SearchableSetting {
  id: string;
  title: string;
  description: string;
  keywords: string;
  tab: SettingsTab;
  elementId: string;
  openFold?: boolean;
}

const SEARCHABLE_SETTINGS: SearchableSetting[] = [
  {
    id: "skin",
    title: "精选皮肤",
    description: "6 套原生质感主题（青瓷、笺纸、刊物、午夜、黑曜、暮色）",
    keywords: "皮肤 主题 颜色 浅色 深色 skin theme",
    tab: "appearance",
    elementId: "set-sec-skin",
  },
  {
    id: "follow-system",
    title: "跟随系统深浅色自动切换",
    description: "开启后会随操作系统外观在首选浅色与深色皮肤间切换",
    keywords: "深浅色 暗黑 自动 夜间 跟随系统 dark light",
    tab: "appearance",
    elementId: "set-theme-follow-system",
  },
  {
    id: "light-skin",
    title: "首选浅色皮肤",
    description: "系统处于浅色外观时自动使用的皮肤",
    keywords: "浅色 皮肤 日间 light",
    tab: "appearance",
    elementId: "set-light-skin",
  },
  {
    id: "dark-skin",
    title: "首选深色皮肤",
    description: "系统处于深色外观时自动使用的皮肤",
    keywords: "深色 暗黑 皮肤 夜间 dark",
    tab: "appearance",
    elementId: "set-dark-skin",
  },
  {
    id: "ui-font",
    title: "界面字体",
    description: "菜单、侧栏和设置中心使用的字体，默认跟随主题",
    keywords: "字体 界面 菜单 font ui",
    tab: "appearance",
    elementId: "set-ui-font",
  },
  {
    id: "editor-font",
    title: "编辑器字体",
    description: "正文、预览、导出和打印使用的字体，默认跟随主题",
    keywords: "字体 编辑器 正文 预览 font editor",
    tab: "appearance",
    elementId: "set-editor-font",
  },
  {
    id: "code-font",
    title: "代码字体",
    description: "代码块、源码和导出代码使用的等宽字体，默认跟随主题",
    keywords: "字体 代码 等宽 font mono code",
    tab: "appearance",
    elementId: "set-code-font",
  },
  {
    id: "font-size",
    title: "编辑区默认字号",
    description: "调整正文文字大小（12px – 28px）",
    keywords: "字体 字号 大小 font size",
    tab: "appearance",
    elementId: "set-font-size",
  },
  {
    id: "line-height",
    title: "正文默认行距",
    description: "紧凑 1.65 / 标准 1.82 / 宽松 2.0",
    keywords: "行距 行高 排版 间距 line height",
    tab: "appearance",
    elementId: "set-sec-layout",
  },
  {
    id: "editor-width",
    title: "正文版心宽度",
    description: "调整阅读区最大宽度（560px – 1600px）",
    keywords: "版心 宽度 居中 窄 宽 width",
    tab: "appearance",
    elementId: "set-editor-width",
  },
  {
    id: "full-width",
    title: "铺满全宽",
    description: "看宽表格或大屏阅读时推荐",
    keywords: "全宽 铺满 宽屏 full width",
    tab: "appearance",
    elementId: "set-editor-full-width",
  },
  {
    id: "custom-theme",
    title: "自定义 CSS 主题",
    description: "导入、导出或新建外部 .css 主题文件",
    keywords: "自定义 css 主题 导入 导出 模板 theme",
    tab: "appearance",
    elementId: "set-theme-select",
    openFold: true,
  },
  {
    id: "custom-css",
    title: "附加自定义 CSS",
    description: "直接编写自定义样式覆盖界面与排版细节",
    keywords: "自定义 css 样式 代码 强调色 背景色 底色 style",
    tab: "appearance",
    elementId: "set-custom-css",
    openFold: true,
  },
  {
    id: "focus-mode",
    title: "专注模式",
    description: "淡化当前段落以外的文字",
    keywords: "专注 淡化 段落 focus",
    tab: "writing",
    elementId: "set-focus-mode",
  },
  {
    id: "typewriter-mode",
    title: "打字机模式",
    description: "让输入行保持在屏幕中央",
    keywords: "打字机 居中 输入行 typewriter",
    tab: "writing",
    elementId: "set-typewriter-mode",
  },
  {
    id: "immersive-wing",
    title: "沉浸两翼",
    description: "在晨雾与书案两种沉浸留白氛围间切换",
    keywords: "沉浸 两翼 晨雾 书案 氛围",
    tab: "writing",
    elementId: "set-sec-writing-env",
  },
  {
    id: "show-publish",
    title: "在顶栏显示「发布 / 导出」按钮",
    description: "隐藏后仍可按 Ctrl+Shift+C 或 Ctrl+K 随时打开发布工作台",
    keywords: "顶栏 发布 导出 按钮 隐藏 显示",
    tab: "writing",
    elementId: "set-show-publish",
  },
  {
    id: "reading-time",
    title: "在底栏显示预计阅读时间",
    description: "控制状态栏是否展示预计阅读分钟数",
    keywords: "底栏 状态栏 阅读时间 分钟 字数",
    tab: "writing",
    elementId: "set-show-reading-time",
  },
  {
    id: "soft-line-breaks",
    title: "单回车直接换行",
    description: "和 Typora 一样，段落里按一次回车就换行显示",
    keywords: "回车 换行 软换行 typora markdown",
    tab: "writing",
    elementId: "set-soft-line-breaks",
  },
  {
    id: "enable-mdx",
    title: "启用 MDX 组件支持",
    description: "在 .mdx 文档中实时渲染内置组件并提供快捷插入，关闭后按普通 Markdown 打开",
    keywords: "mdx jsx 组件 卡片 选项卡 折叠 徽章 示例 component",
    tab: "writing",
    elementId: "set-enable-mdx",
  },
  {
    id: "restore-session",
    title: "启动时恢复上次会话",
    description: "记住关闭前打开的文件夹与文档标签，下次启动自动回到上次位置",
    keywords: "启动 会话 恢复 上次 标签 文件夹",
    tab: "writing",
    elementId: "set-restore-session",
  },
  {
    id: "auto-save",
    title: "自动保存",
    description: "停笔 2 秒后自动保存，未命名文档只保留草稿",
    keywords: "自动 保存 落盘 草稿 auto save",
    tab: "writing",
    elementId: "set-auto-save",
  },
  {
    id: "cloud-auto-save",
    title: "云端仓库自动保存",
    description: "默认手动 Ctrl+S 提交，开启后可按设定间隔自动推送到 GitHub / Gitee / WebDAV",
    keywords: "云端 github gitee webdav 自动 保存 提交 推送 间隔 cloud auto save",
    tab: "writing",
    elementId: "set-cloud-auto-save",
  },
  {
    id: "asset-dir",
    title: "图片保存方式",
    description: "按文档分开、同目录共用或直传图床外链",
    keywords: "图片 保存 目录 附件 assets",
    tab: "writing",
    elementId: "asset-dir-heading",
  },
  {
    id: "image-host",
    title: "图床服务",
    description: "配置 GitHub 仓库或 S3 兼容对象存储（R2 / OSS / COS / MinIO）",
    keywords: "图床 外链 上传 github s3 r2 oss cos minio image host",
    tab: "image-host",
    elementId: "set-pane-image-host",
  },
  {
    id: "check-update",
    title: "版本与检查更新",
    description: "查看当前版本号并手动检查 GitHub Releases 更新",
    keywords: "版本 更新 检查 升级 version update",
    tab: "about",
    elementId: "btn-check-update",
  },
  {
    id: "auto-update",
    title: "启动后自动静默检查更新",
    description: "不会弹窗打断写作，只静默核验 GitHub Releases",
    keywords: "自动 更新 静默 检查",
    tab: "about",
    elementId: "set-auto-update",
  },
  {
    id: "local-data",
    title: "本地数据与主题",
    description: "完全离线、零遥测，导出主题示例 .css",
    keywords: "本地 数据 离线 隐私 主题 导出",
    tab: "about",
    elementId: "btn-about-open-themes",
  },
  {
    id: "opensource",
    title: "开源与支持",
    description: "去 GitHub 点颗 Star、推荐给朋友或反馈问题",
    keywords: "开源 github star 反馈 issue 分享 推荐 关于",
    tab: "about",
    elementId: "btn-about-github-star",
  },
  ...SHORTCUT_DEFS.map((def): SearchableSetting => ({
    id: `shortcut-${def.id}`,
    title: `快捷键：${def.label}`,
    description: def.displayOnly
      ? formatShortcutCombo(def.displayOnly)
      : def.defaultCombo
        ? formatShortcutCombo(def.defaultCombo)
        : "未设置（可自定义）",
    keywords: `快捷键 shortcut ${def.label} ${def.defaultCombo} ${def.altDefaultCombo ?? ""} ${def.displayOnly ?? ""}`,
    tab: "shortcuts",
    elementId: `set-shortcut-${def.id}`,
  })),
];

const SET_PANE_CLASS = "set-pane flex flex-col gap-5";
const NO_CUSTOM_THEME_VALUE = "__none__";
const SET_PAGE_TITLE_CLASS =
  "m-0 text-[18px] leading-tight font-semibold tracking-tight text-[var(--ui-heading)]";
const SET_FOLD_GROUP_CLASS = "set-group px-4 py-3.5";
const MUTED_TIP_CLASS = "muted-tip m-0 text-[12px] leading-[1.55] text-[var(--ui-muted)]";
const STATUS_LEVEL_CLASS =
  "[&.ok]:text-[var(--ui-muted)] [&.warn]:text-[var(--ui-warn)] [&.error]:font-medium [&.error]:text-[var(--ui-danger)]";

const CSS_SNIPPET_BUTTONS: { key: string; label: string }[] = [
  { key: "accent", label: "+ 改强调色" },
  { key: "line-height", label: "+ 改行距字距" },
  { key: "bg", label: "+ 改画布底色" },
  { key: "minimal-chrome", label: "+ 隐藏顶栏多余按钮" },
];

// 独立于 Dialog 外壳挂载，确保 Radix Portal 渲染完成后再执行 useLayoutEffect 绑定原生 ref 与事件
function SettingsDialogBody({
  dialog,
  searchQuery,
  setSearchQuery,
  recordingId,
  setRecordingId,
}: {
  dialog: SettingsDialogState;
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  recordingId: CustomizableShortcutId | null;
  setRecordingId: (id: CustomizableShortcutId | null) => void;
}) {
  const settings = useSettingsStore((s) => s.settings);
  const update = useDialogStore((s) => s.update);
  const fsSupported = bridge.isFsApiSupported();
  const [shortcutError, setShortcutError] = useState("");

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const foldRef = useRef<HTMLDetailsElement | null>(null);

  const activeSkin: SkinId = migrateSkinId(document.documentElement.dataset.skin || settings.skin);
  const lightSkin = normalizeLightSkin(settings.lightSkin);
  const darkSkin = normalizeDarkSkin(settings.darkSkin);
  const followSystem = settings.themeMode === "system";
  const assetMode = settings.assetDirMode ?? "per-doc";
  const imageHostCfg = normalizeImageHostSettings(settings.imageHost);
  const imageHostReady = isImageHostConfigured(imageHostCfg);
  const imageHostSummary = imageHostReady
    ? imageHostCfg.kind === "s3"
      ? `当前使用 S3 对象存储 · ${imageHostCfg.s3.bucket}`
      : `当前使用 GitHub · ${imageHostCfg.github.repo}`
    : "尚未完成配置，插入图片前请先前往「图床服务」填写";
  const autoSaveDisabled = wasSettingsLoadFailed();

  const followRef = useRef<HTMLInputElement | null>(null);
  const customCssRef = useRef<HTMLTextAreaElement | null>(null);
  const showPublishRef = useRef<HTMLInputElement | null>(null);
  const showReadingRef = useRef<HTMLInputElement | null>(null);
  const enableMdxRef = useRef<HTMLInputElement | null>(null);
  const autoSaveRef = useRef<HTMLInputElement | null>(null);
  const cloudAutoSaveRef = useRef<HTMLInputElement | null>(null);
  const restoreSessionRef = useRef<HTMLInputElement | null>(null);
  const assetNameRef = useRef<HTMLInputElement | null>(null);
  const assetErrorRef = useRef<HTMLParagraphElement | null>(null);
  const autoUpdateRef = useRef<HTMLInputElement | null>(null);
  const cloudInterval = String(settings.cloudAutoSaveIntervalSec ?? 60);

  const searchableSettings = useMemo(() => {
    if (fsSupported) return SEARCHABLE_SETTINGS;
    return SEARCHABLE_SETTINGS.filter(
      (item) => item.id !== "auto-save" && item.id !== "shortcut-openFolder",
    ).map((item) =>
      item.id === "restore-session"
        ? {
            ...item,
            description: "记住关闭前打开的云端仓库与文档标签，下次启动自动回到上次位置",
          }
        : item,
    );
  }, [fsSupported]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const searchResults = useMemo(() => {
    if (!trimmedQuery) return [];
    return searchableSettings.filter(
      (item) =>
        item.title.toLowerCase().includes(trimmedQuery) ||
        item.description.toLowerCase().includes(trimmedQuery) ||
        item.keywords.toLowerCase().includes(trimmedQuery),
    );
  }, [searchableSettings, trimmedQuery]);

  const validateAssetInput = useCallback(() => {
    const field = assetNameRef.current;
    const errEl = assetErrorRef.current;
    if (!field) return true;
    const error = assetDirectoryError(field.value);
    if (errEl) errEl.textContent = error;
    field.setCustomValidity(error);
    field.setAttribute("aria-invalid", String(Boolean(error)));
    return !error;
  }, []);

  // 重新打开弹窗时清空上次搜索词与快捷键录制态
  useLayoutEffect(() => {
    setSearchQuery("");
    setRecordingId(null);
    setShortcutError("");
  }, [dialog.openSeq, setSearchQuery, setRecordingId]);

  // 快捷键录制捕获监听
  useEffect(() => {
    if (!recordingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (e.key === "Escape") {
        setRecordingId(null);
        setShortcutError("");
        return;
      }
      if ((e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setCustomShortcut(recordingId, "");
        setRecordingId(null);
        setShortcutError("");
        return;
      }

      const combo = eventToShortcutCombo(e);
      if (!combo) {
        if (!["Control", "Meta", "Alt", "Shift", "OS"].includes(e.key)) {
          setShortcutError("请包含 Ctrl / ⌘ / Alt 修饰键，或使用 F1–F12 功能键");
        }
        return;
      }
      const err = validateRecordedShortcut(combo, recordingId, settings.customShortcuts);
      if (err) {
        setShortcutError(err);
        return;
      }
      setCustomShortcut(recordingId, combo);
      setRecordingId(null);
      setShortcutError("");
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingId, setRecordingId, settings.customShortcuts]);

  // 同步非受控表单项属性（兼容外部 store 更新与 jsdom 直接读写 .value/.checked）
  useLayoutEffect(() => {
    if (followRef.current) followRef.current.checked = followSystem;
    if (showPublishRef.current)
      showPublishRef.current.checked = settings.showPublishButton !== false;
    if (showReadingRef.current) showReadingRef.current.checked = settings.showReadingTime !== false;
    if (enableMdxRef.current) enableMdxRef.current.checked = settings.enableMdx !== false;
    if (autoSaveRef.current) {
      autoSaveRef.current.disabled = autoSaveDisabled;
      autoSaveRef.current.checked = !autoSaveDisabled && settings.autoSave !== false;
    }
    if (cloudAutoSaveRef.current) {
      cloudAutoSaveRef.current.disabled = autoSaveDisabled;
      cloudAutoSaveRef.current.checked = !autoSaveDisabled && settings.cloudAutoSave === true;
    }
    if (restoreSessionRef.current) {
      restoreSessionRef.current.checked = settings.restoreSession === true;
    }
    if (autoUpdateRef.current) {
      autoUpdateRef.current.checked = settings.autoCheckUpdate !== false;
    }
  }, [
    followSystem,
    settings.showPublishButton,
    settings.showReadingTime,
    settings.enableMdx,
    settings.autoSave,
    settings.cloudAutoSave,
    settings.restoreSession,
    settings.autoCheckUpdate,
    autoSaveDisabled,
  ]);

  // 仅在弹窗打开或重置外观时回填自定义 CSS，避免输入过程中被覆盖
  useLayoutEffect(() => {
    if (customCssRef.current) customCssRef.current.value = settings.customCss || "";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog.openSeq, dialog.customCssResetSeq]);

  // 打开弹窗或切换图片目录模式时同步共用文件夹名与校验状态
  useLayoutEffect(() => {
    if (assetNameRef.current) assetNameRef.current.value = settings.assetDirName || "assets";
    validateAssetInput();
  }, [dialog.openSeq, assetMode, settings.assetDirName, validateAssetInput]);

  // 使用 useLayoutEffect 绑定原生 change/input 监听，确保 jsdom 派发事件即时响应
  useLayoutEffect(() => {
    const cleanups: Array<() => void> = [];
    const listen = <T extends HTMLElement>(
      el: T | null,
      event: string,
      handler: (e: Event) => void,
    ) => {
      if (!el) return;
      el.addEventListener(event, handler);
      cleanups.push(() => el.removeEventListener(event, handler));
    };

    listen(followRef.current, "change", () =>
      handleThemeFollowSystemChange(Boolean(followRef.current?.checked)),
    );
    listen(customCssRef.current, "input", () => {
      if (customCssRef.current) scheduleCustomCssInput(customCssRef.current.value);
    });
    listen(showPublishRef.current, "change", () =>
      handleShowPublishChange(Boolean(showPublishRef.current?.checked)),
    );
    listen(showReadingRef.current, "change", () =>
      setReadingTime(Boolean(showReadingRef.current?.checked)),
    );
    listen(enableMdxRef.current, "change", () =>
      setEnableMdx(Boolean(enableMdxRef.current?.checked)),
    );
    listen(autoSaveRef.current, "change", () => setAutoSave(Boolean(autoSaveRef.current?.checked)));
    listen(cloudAutoSaveRef.current, "change", () =>
      setCloudAutoSave(Boolean(cloudAutoSaveRef.current?.checked)),
    );
    listen(restoreSessionRef.current, "change", () =>
      handleRestoreSessionChange(Boolean(restoreSessionRef.current?.checked)),
    );
    listen(assetNameRef.current, "input", () => {
      validateAssetInput();
    });
    listen(assetNameRef.current, "change", () => {
      const field = assetNameRef.current;
      if (!field) return;
      const err = handleAssetNameCommit(field.value);
      if (err) {
        if (assetErrorRef.current) assetErrorRef.current.textContent = err;
        field.setCustomValidity(err);
        field.setAttribute("aria-invalid", "true");
        return;
      }
      field.value = field.value.trim() || "assets";
      if (assetErrorRef.current) assetErrorRef.current.textContent = "";
      field.setCustomValidity("");
      field.setAttribute("aria-invalid", "false");
    });
    listen(autoUpdateRef.current, "change", () =>
      handleAutoUpdateChange(Boolean(autoUpdateRef.current?.checked)),
    );

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [validateAssetInput]);

  const handleNavClick = (tabId: SettingsTab) => {
    setSearchQuery("");
    setRecordingId(null);
    setShortcutError("");
    switchSettingsTab(tabId);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const handleSearchResultClick = (item: SearchableSetting) => {
    setSearchQuery("");
    setRecordingId(null);
    setShortcutError("");
    switchSettingsTab(item.tab);
    if (item.openFold && foldRef.current) {
      foldRef.current.open = true;
    }
    requestAnimationFrame(() => {
      const target = document.getElementById(item.elementId);
      if (!target) return;
      target.scrollIntoView?.({ block: "center" });
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLButtonElement
      ) {
        target.focus?.();
      }
    });
  };

  const lightSkins = SKINS.filter((s) => s.tone === "light");
  const darkSkins = SKINS.filter((s) => s.tone === "dark");
  const isSearching = trimmedQuery.length > 0;

  return (
    <>
      <DialogTitle id="settings-title" className="sr-only">
        设置中心
      </DialogTitle>

      {/* 左侧导航栏 */}
      <aside className="flex w-[216px] shrink-0 flex-col border-r border-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_62%,var(--ui-card))] p-3 select-none max-sm:w-full max-sm:border-r-0 max-sm:border-b">
        <div className="relative mb-3">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--ui-muted)]"
            aria-hidden="true"
          />
          <Input
            id="set-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && searchQuery) {
                e.preventDefault();
                e.stopPropagation();
                e.nativeEvent.stopPropagation();
                e.nativeEvent.stopImmediatePropagation();
                setSearchQuery("");
              }
            }}
            placeholder="搜索设置"
            aria-label="搜索设置"
            className="h-8 rounded-lg border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] pr-2.5 pl-8 text-[12.5px] shadow-none placeholder:text-[var(--ui-muted)]"
          />
        </div>

        <nav
          role="tablist"
          aria-label="设置分类"
          aria-orientation="vertical"
          className="flex flex-1 flex-col gap-0.5 max-sm:flex-row max-sm:overflow-x-auto"
        >
          {SETTINGS_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = !isSearching && dialog.tab === tab.id;
            return (
              <div key={tab.id} className="contents">
                {tab.dividerBefore && (
                  <div
                    aria-hidden="true"
                    className="my-1.5 border-t border-[color-mix(in_srgb,var(--ui-border)_62%,transparent)] max-sm:hidden"
                  />
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-set={tab.id}
                  className={cn(
                    "settab flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35 max-sm:w-auto",
                    active
                      ? "active bg-[color-mix(in_srgb,var(--ui-text)_8%,transparent)] font-medium text-[var(--ui-heading)]"
                      : "font-normal text-[var(--ui-text2)] hover:bg-[color-mix(in_srgb,var(--ui-text)_4%,transparent)] hover:text-[var(--ui-text)]",
                  )}
                  onClick={() => handleNavClick(tab.id)}
                >
                  <Icon
                    className="size-[15px] shrink-0 opacity-80"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <span className="truncate">{tab.label}</span>
                </button>
              </div>
            );
          })}
        </nav>

        <div className="mt-auto px-2 pt-3 text-[11px] leading-relaxed text-[var(--ui-muted)] max-sm:hidden">
          <p className="m-0">设置即时保存 · Ctrl+, 打开</p>
          <p className="m-0 opacity-80">CSS 急救：Ctrl+Alt+Shift+0</p>
        </div>
      </aside>

      {/* 右侧内容画布 */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ui-sheet)]">
        <DialogClose
          className="absolute top-3.5 right-3.5 z-10 inline-flex size-7 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--ui-border)_75%,transparent)] bg-[var(--ui-card)]/90 text-[var(--ui-muted)] shadow-xs transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35"
          aria-label="关闭"
        >
          <X className="size-3.5" aria-hidden="true" />
        </DialogClose>

        <div
          ref={scrollRef}
          className="settings-body min-h-0 flex-1 overflow-y-auto px-8 pt-7 pb-9 max-sm:px-4 max-sm:pt-5"
        >
          <div className="mx-auto flex w-full max-w-[580px] flex-col gap-5">
            {isSearching && (
              <section id="set-search-results" className="flex flex-col gap-4">
                <h2 className={SET_PAGE_TITLE_CLASS}>搜索结果</h2>
                {searchResults.length > 0 ? (
                  <SettingsGroupCard>
                    {searchResults.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        data-search-result={item.id}
                        onClick={() => handleSearchResultClick(item)}
                        className="flex w-full cursor-pointer items-center justify-between gap-4 bg-transparent px-4 py-3 text-left transition-colors hover:bg-[color-mix(in_srgb,var(--ui-text)_3%,transparent)] focus-visible:outline-none focus-visible:bg-[color-mix(in_srgb,var(--ui-text)_5%,transparent)]"
                      >
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-[13.5px] font-normal text-[var(--ui-text)]">
                            {item.title}
                          </span>
                          <small className="truncate text-[12px] text-[var(--ui-muted)]">
                            {item.description}
                          </small>
                        </span>
                        <span className="flex shrink-0 items-center gap-1 text-[11.5px] text-[var(--ui-muted)]">
                          <span>{TAB_LABELS[item.tab]}</span>
                          <ChevronRight className="size-3.5 opacity-60" aria-hidden="true" />
                        </span>
                      </button>
                    ))}
                  </SettingsGroupCard>
                ) : (
                  <div className="rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] px-4 py-8 text-center text-[13px] text-[var(--ui-muted)]">
                    未找到匹配的设置项
                  </div>
                )}
              </section>
            )}

            {/* 三个面板在弹窗打开期间保持挂载，便于任意入口直接访问控件 */}
            <section
              id="set-pane-appearance"
              className={cn(
                SET_PANE_CLASS,
                (isSearching || dialog.tab !== "appearance") && "hidden",
              )}
            >
              <h2 className={SET_PAGE_TITLE_CLASS}>外观与主题</h2>

              <section className={SETTINGS_SECTION_CLASS} aria-labelledby="set-sec-skin">
                <h3 id="set-sec-skin" className={SETTINGS_SECTION_TITLE_CLASS}>
                  皮肤与明暗
                </h3>
                <div className="flex flex-col gap-3">
                  <div className={SETTINGS_CARD_CLASS}>
                    <div className="p-4">
                      <div className="mb-2.5 flex items-baseline justify-between gap-2">
                        <span className="text-[13.5px] font-normal text-[var(--ui-text)]">
                          精选皮肤
                        </span>
                        <small className="text-[11.5px] text-[var(--ui-muted)]">
                          6 套原生质感主题
                        </small>
                      </div>
                      <div className="skin-cards grid grid-cols-3 gap-2.5">
                        {SKINS.map((s) => {
                          const active = !settings.customThemeId && activeSkin === s.id;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              className={cn(
                                "skin-card group flex cursor-pointer flex-col gap-0.5 rounded-[var(--ui-radius-md)] border border-[var(--ui-border)] bg-[var(--ui-card)] px-[9px] pt-2 pb-[9px] text-left text-[var(--ui-text)] transition-[border-color,background-color,box-shadow,scale] duration-150 hover:border-[var(--ui-border2)] hover:bg-[var(--ui-hover)]",
                                active &&
                                  "active border-[var(--ui-accent)] bg-[var(--ui-accent-soft)] text-[var(--ui-accent)] shadow-[0_0_0_1px_color-mix(in_srgb,var(--ui-accent)_42%,transparent)]",
                              )}
                              data-skin-card={s.id}
                              onClick={() => applySkin(s.id)}
                            >
                              <span className="skin-thumb" aria-hidden="true">
                                <span className="st-top" />
                                <span className="st-body">
                                  <span className="st-side" />
                                  <span className="st-page">
                                    <span className="st-h" />
                                    <span className="st-l" />
                                    <span className="st-l short" />
                                  </span>
                                </span>
                              </span>
                              <span className="skin-card-info flex min-w-0 flex-col gap-0.5">
                                <span
                                  className={cn(
                                    "skin-card-name flex items-baseline gap-[5px] text-[12.5px] font-semibold text-[var(--ui-text)]",
                                    active && "text-[var(--ui-accent)]",
                                  )}
                                >
                                  {s.name}{" "}
                                  <small className="skin-card-en text-[10.5px] font-medium text-[var(--ui-muted)]">
                                    {s.enName}
                                  </small>
                                </span>
                                <small
                                  className={cn(
                                    "text-[11px] text-[var(--ui-muted)]",
                                    active &&
                                      "text-[color-mix(in_srgb,var(--ui-accent)_82%,var(--ui-text))]",
                                  )}
                                >
                                  {s.desc}
                                </small>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className={SETTINGS_CARD_CLASS}>
                    <SettingsToggle
                      id="set-theme-follow-system"
                      inputRef={followRef}
                      compact
                      defaultChecked={followSystem}
                      title="跟随系统深浅色自动切换"
                      description="开启后会随操作系统外观在下方首选浅色与深色皮肤间切换"
                    />
                    <SettingsRow title="首选浅色皮肤" htmlFor="set-light-skin">
                      <Select
                        value={lightSkin}
                        onValueChange={(value) => setPreferredSkin("light", value)}
                      >
                        <SelectTrigger id="set-light-skin" value={lightSkin} className="w-[176px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {lightSkins.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {s.name} · {s.enName}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </SettingsRow>
                    <SettingsRow title="首选深色皮肤" htmlFor="set-dark-skin">
                      <Select
                        value={darkSkin}
                        onValueChange={(value) => setPreferredSkin("dark", value)}
                      >
                        <SelectTrigger id="set-dark-skin" value={darkSkin} className="w-[176px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {darkSkins.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {s.name} · {s.enName}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </SettingsRow>
                  </div>
                </div>
              </section>

              <FontPreferences />

              <TypographyPreferences surface="dialog" title="排版与版心" titleId="set-sec-layout" />

              <section className={SETTINGS_SECTION_CLASS} aria-labelledby="set-sec-advanced">
                <h3 id="set-sec-advanced" className={SETTINGS_SECTION_TITLE_CLASS}>
                  高级
                </h3>
                <details
                  ref={foldRef}
                  className="set-fold group overflow-hidden rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)]"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2.5 px-4 py-3 text-[13.5px] font-normal text-[var(--ui-text)] select-none hover:bg-[color-mix(in_srgb,var(--ui-text)_2.5%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35 [&::-webkit-details-marker]:hidden after:mr-0.5 after:size-[7px] after:flex-none after:-rotate-45 after:border-r-[1.5px] after:border-b-[1.5px] after:border-[var(--ui-muted)] after:transition-transform after:duration-150 after:content-[''] group-open:after:rotate-45">
                    自定义 CSS 主题与样式
                  </summary>
                  <div className="set-fold-body divide-y divide-[color-mix(in_srgb,var(--ui-border)_68%,transparent)] border-t border-[color-mix(in_srgb,var(--ui-border)_68%,transparent)]">
                    <div className={SET_FOLD_GROUP_CLASS}>
                      <h2 className="m-0 mb-2.5 text-[12.5px] font-medium text-[var(--ui-text2)]">
                        自定义 CSS 主题
                      </h2>
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          value={settings.customThemeId || NO_CUSTOM_THEME_VALUE}
                          onValueChange={(value) =>
                            handleCustomThemeSelect(value === NO_CUSTOM_THEME_VALUE ? "" : value)
                          }
                        >
                          <SelectTrigger
                            id="set-theme-select"
                            value={settings.customThemeId || ""}
                            aria-label="已安装主题"
                            className="min-w-[168px]"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value={NO_CUSTOM_THEME_VALUE}>不使用外部主题</SelectItem>
                              {dialog.customThemes.map((theme) => (
                                <SelectItem key={theme.id} value={theme.id}>
                                  {theme.name}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        <Button
                          id="btn-theme-import"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleThemeImport()}
                        >
                          导入 .css
                        </Button>
                        <Button
                          id="btn-theme-template"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleThemeCreateTemplate()}
                        >
                          新建示例模板
                        </Button>
                        <Button
                          id="btn-theme-open"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleThemeExport(settings.customThemeId || "")}
                        >
                          导出主题 .css
                        </Button>
                        <Button
                          id="btn-theme-refresh"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleThemeRefresh()}
                        >
                          刷新
                        </Button>
                      </div>
                      <p
                        id="set-theme-hint"
                        className={cn(
                          "mt-2",
                          MUTED_TIP_CLASS,
                          STATUS_LEVEL_CLASS,
                          dialog.themeHintLevel,
                        )}
                      >
                        {dialog.themeHintMessage}
                      </p>
                    </div>

                    <div className={SET_FOLD_GROUP_CLASS}>
                      <h2 className="m-0 mb-2.5 text-[12.5px] font-medium text-[var(--ui-text2)]">
                        附加自定义 CSS
                      </h2>
                      <div
                        className="mb-2 flex flex-wrap gap-1.5"
                        role="group"
                        aria-label="插入常用 CSS 代码片段"
                      >
                        {CSS_SNIPPET_BUTTONS.map((btn) => (
                          <Button
                            key={btn.key}
                            variant="outline"
                            size="sm"
                            className="css-snippet-btn h-6 px-2 text-[11px]"
                            data-css-snippet={btn.key}
                            onClick={() => {
                              const ta = customCssRef.current;
                              if (!ta) return;
                              const next = insertCustomCssSnippet(btn.key, ta.value);
                              if (next === null) return;
                              ta.value = next;
                              ta.focus();
                              ta.scrollTop = ta.scrollHeight;
                            }}
                          >
                            {btn.label}
                          </Button>
                        ))}
                      </div>
                      <Textarea
                        id="set-custom-css"
                        ref={customCssRef}
                        className="css-editor min-h-[112px] font-mono text-xs"
                        spellCheck={false}
                        defaultValue={settings.customCss || ""}
                        placeholder="在这里输入自定义样式，或点击上方按钮插入示例。"
                      />
                      <div className="set-actions mt-2.5 flex items-center justify-between gap-2.5">
                        <p
                          id="set-custom-css-status"
                          className={cn(
                            "css-status min-h-[18px] min-w-0 flex-1 transition-colors duration-150",
                            MUTED_TIP_CLASS,
                            STATUS_LEVEL_CLASS,
                            dialog.cssStatusLevel,
                          )}
                          role="status"
                          aria-live="polite"
                        >
                          {dialog.cssStatusMessage}
                        </p>
                        <div className="set-actions-btns flex shrink-0 gap-1.5">
                          <Button
                            id="btn-custom-css-sample"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              const ta = customCssRef.current;
                              if (!ta) return;
                              const next = applySampleCustomCss(ta.value);
                              if (next !== null) ta.value = next;
                            }}
                          >
                            填入示例
                          </Button>
                          <Button
                            id="btn-custom-css-clear"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              if (customCssRef.current) customCssRef.current.value = "";
                              clearCustomCss();
                            }}
                          >
                            清空 CSS
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                </details>
              </section>
            </section>

            <section
              id="set-pane-writing"
              className={cn(SET_PANE_CLASS, (isSearching || dialog.tab !== "writing") && "hidden")}
            >
              <h2 className={SET_PAGE_TITLE_CLASS}>写作与文件</h2>

              <WritingModePreferences
                surface="dialog"
                title="编辑与阅读"
                titleId="set-sec-writing-env"
                extraRows={
                  <>
                    <SettingsToggle
                      id="set-show-publish"
                      inputRef={showPublishRef}
                      defaultChecked={settings.showPublishButton !== false}
                      title="在顶栏显示「发布 / 导出」按钮"
                      description="隐藏后仍可按 Ctrl+Shift+C 或 Ctrl+K 随时打开发布工作台"
                    />
                    <SettingsToggle
                      id="set-show-reading-time"
                      inputRef={showReadingRef}
                      defaultChecked={settings.showReadingTime !== false}
                      title="在底栏显示预计阅读时间"
                    />
                    <SettingsToggle
                      id="set-enable-mdx"
                      inputRef={enableMdxRef}
                      defaultChecked={settings.enableMdx !== false}
                      title="启用 MDX 组件支持"
                      description="在 .mdx 文档中实时渲染内置组件，并提供 / 斜杠与 Ctrl+K 快捷插入；关闭后按普通 Markdown 打开。"
                    />
                    <SettingsRow
                      title="MDX 示例文档"
                      description="打开独立的示例文档，体验内置组件与语法效果"
                    >
                      <Button
                        id="btn-open-mdx-example"
                        variant="outline"
                        size="sm"
                        onClick={openMdxExample}
                      >
                        打开示例
                      </Button>
                    </SettingsRow>
                  </>
                }
              />

              <SettingsGroupCard title="启动与关闭" titleId="set-sec-startup">
                <SettingsToggle
                  id="set-restore-session"
                  inputRef={restoreSessionRef}
                  defaultChecked={settings.restoreSession === true}
                  title="启动时恢复上次会话"
                  description={
                    fsSupported
                      ? "记住关闭前打开的文件夹与文档标签，下次启动自动回到上次位置"
                      : "记住关闭前打开的云端仓库与文档标签，下次启动自动回到上次位置"
                  }
                />
              </SettingsGroupCard>

              <SettingsGroupCard title="文件与图片" titleId="set-sec-files">
                {!fsSupported && (
                  <div
                    id="set-fs-unsupported-notice"
                    className="flex min-h-[52px] flex-col gap-0.5 px-4 py-3"
                  >
                    <span className="text-[13.5px] font-normal text-[var(--ui-text)]">
                      本地文件夹暂不可用
                    </span>
                    <small className="text-[12px] leading-relaxed text-[var(--ui-muted)]">
                      当前浏览器不支持直接读写本地文件夹，已隐藏本地文件编辑功能。如需编辑本地文件，请使用桌面端
                      Chrome / Edge；当前仍可连接云端仓库或导出文档。
                    </small>
                  </div>
                )}
                {fsSupported && (
                  <SettingsToggle
                    id="set-auto-save"
                    inputRef={autoSaveRef}
                    defaultChecked={!autoSaveDisabled && settings.autoSave !== false}
                    disabled={autoSaveDisabled}
                    title="自动保存"
                    descriptionId="set-auto-save-hint"
                    description={
                      autoSaveDisabled
                        ? "设置读取失败，本次已暂停自动保存"
                        : "停笔 2 秒后自动保存，未命名文档只保留草稿"
                    }
                  />
                )}
                <SettingsToggle
                  id="set-cloud-auto-save"
                  inputRef={cloudAutoSaveRef}
                  defaultChecked={!autoSaveDisabled && settings.cloudAutoSave === true}
                  disabled={autoSaveDisabled}
                  title="云端仓库自动保存"
                  description="默认按 Ctrl+S 手动提交；开启后停笔满设定间隔自动提交推送"
                />
                <div
                  id="set-cloud-auto-save-row"
                  className={cn(
                    "flex items-center justify-between gap-4 px-4 py-3 max-sm:flex-col max-sm:items-start max-sm:gap-2",
                    (!settings.cloudAutoSave || autoSaveDisabled) && "hidden",
                  )}
                >
                  <Label
                    htmlFor="set-cloud-auto-save-interval"
                    className="text-[13px] font-normal text-[var(--ui-text2)]"
                  >
                    云端自动保存间隔
                  </Label>
                  <Select
                    value={cloudInterval}
                    onValueChange={(value) => setCloudAutoSaveIntervalSec(Number(value))}
                  >
                    <SelectTrigger
                      id="set-cloud-auto-save-interval"
                      value={cloudInterval}
                      className="w-[176px]"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="30">30 秒</SelectItem>
                        <SelectItem value="60">1 分钟（推荐）</SelectItem>
                        <SelectItem value="120">2 分钟</SelectItem>
                        <SelectItem value="300">5 分钟</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <SettingsRow
                  title="图片保存方式"
                  titleId="asset-dir-heading"
                  description="仅对新插入的图片生效，不影响已有图片链接。"
                  descriptionId="asset-hint"
                >
                  <ToggleGroup aria-labelledby="asset-dir-heading" className="w-fit">
                    <ToggleGroupItem
                      data-asset-mode="per-doc"
                      active={assetMode === "per-doc"}
                      onClick={() => handleAssetModeChange("per-doc")}
                    >
                      按文档分开
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      data-asset-mode="shared"
                      active={assetMode === "shared"}
                      onClick={() => handleAssetModeChange("shared")}
                    >
                      同目录共用
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      data-asset-mode="image-host"
                      active={assetMode === "image-host"}
                      onClick={() => handleAssetModeChange("image-host")}
                    >
                      图床外链
                    </ToggleGroupItem>
                  </ToggleGroup>
                </SettingsRow>
                <div
                  id="set-asset-shared"
                  className={cn("px-4 py-3", assetMode !== "shared" && "hidden")}
                >
                  <div className="flex items-center justify-between gap-4 max-sm:flex-col max-sm:items-start max-sm:gap-2">
                    <Label
                      htmlFor="set-asset-name"
                      className="text-[13px] font-normal text-[var(--ui-text2)]"
                    >
                      共用文件夹名
                    </Label>
                    <Input
                      id="set-asset-name"
                      ref={assetNameRef}
                      type="text"
                      defaultValue={settings.assetDirName || "assets"}
                      placeholder="assets"
                      aria-describedby="set-asset-error asset-hint"
                      className="h-8 w-[190px] max-sm:w-full"
                    />
                  </div>
                  <p
                    id="set-asset-error"
                    ref={assetErrorRef}
                    className="input-error m-0 mt-1.5 min-h-4 text-right text-[12px] text-[var(--ui-danger)] empty:hidden max-sm:text-left"
                    role="alert"
                  />
                </div>
                <div
                  id="set-asset-image-host"
                  className={cn(
                    "flex items-center justify-between gap-4 px-4 py-3 max-sm:flex-col max-sm:items-start max-sm:gap-2",
                    assetMode !== "image-host" && "hidden",
                  )}
                >
                  <span className="text-[12.5px] text-[var(--ui-text2)]">{imageHostSummary}</span>
                  <Button
                    id="btn-goto-image-host-tab"
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => switchSettingsTab("image-host")}
                  >
                    前往图床服务配置
                  </Button>
                </div>
              </SettingsGroupCard>
            </section>

            <section
              id="set-pane-image-host"
              className={cn(
                SET_PANE_CLASS,
                (isSearching || dialog.tab !== "image-host") && "hidden",
              )}
            >
              <h2 className={SET_PAGE_TITLE_CLASS}>图床服务</h2>
              <SettingsGroupCard>
                <SettingsRow
                  title="插入图片时直传图床"
                  titleId="set-image-host-enabled-label"
                  description={
                    imageHostReady
                      ? "开启后，粘贴或拖入图片将直接上传到下方图床并插入外链；关闭则改回本地目录保存。"
                      : "请先在下方填写并保存图床配置，完成后即可开启。"
                  }
                >
                  <Switch
                    id="set-image-host-enabled"
                    aria-labelledby="set-image-host-enabled-label"
                    checked={assetMode === "image-host"}
                    onCheckedChange={(on) => handleAssetModeChange(on ? "image-host" : "per-doc")}
                  />
                </SettingsRow>
              </SettingsGroupCard>
              <SettingsGroupCard>
                <div className="p-4">
                  <ImageHostSettingsPanel value={settings.imageHost} openSeq={dialog.openSeq} />
                </div>
              </SettingsGroupCard>
            </section>

            <section
              id="set-pane-shortcuts"
              className={cn(
                SET_PANE_CLASS,
                (isSearching || dialog.tab !== "shortcuts") && "hidden",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
                <h2 className={SET_PAGE_TITLE_CLASS}>快捷键</h2>
                {hasAnyCustomShortcut(settings.customShortcuts) && (
                  <Button
                    id="btn-reset-all-shortcuts"
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      resetAllCustomShortcuts();
                      setRecordingId(null);
                      setShortcutError("");
                    }}
                  >
                    恢复全部默认
                  </Button>
                )}
              </div>

              <p className={MUTED_TIP_CLASS}>
                点击右侧按键即可录制自定义快捷键；录制中按 Esc 取消、按 Backspace 清除绑定。
              </p>

              {shortcutError && (
                <p
                  id="set-shortcut-error"
                  role="alert"
                  className="m-0 rounded-xl border border-[color-mix(in_srgb,var(--ui-danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--ui-danger)_8%,transparent)] px-3.5 py-2 text-[12px] text-[var(--ui-danger)]"
                >
                  {shortcutError}
                </p>
              )}

              {SHORTCUT_CATEGORIES.map((cat) => {
                const defs = SHORTCUT_DEFS.filter(
                  (d) => d.category === cat.id && (fsSupported || d.id !== "openFolder"),
                );
                return (
                  <SettingsGroupCard
                    key={cat.id}
                    title={cat.label}
                    titleId={`set-sec-shortcut-${cat.id}`}
                  >
                    {defs.map((def) => {
                      if (!def.customizable) {
                        const display = def.displayOnly
                          ? formatShortcutCombo(def.displayOnly)
                          : def.altDefaultCombo
                            ? `${formatShortcutCombo(def.defaultCombo)} / ${formatShortcutCombo(def.altDefaultCombo)}`
                            : formatShortcutCombo(def.defaultCombo);
                        return (
                          <div
                            key={def.id}
                            id={`set-shortcut-${def.id}`}
                            className="flex min-h-[48px] items-center justify-between gap-4 px-4 py-2.5 max-sm:flex-col max-sm:items-start max-sm:gap-2"
                          >
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="text-[13.5px] font-normal text-[var(--ui-text)]">
                                {def.label}
                              </span>
                              {def.description && (
                                <small className="text-[12px] leading-relaxed text-[var(--ui-muted)]">
                                  {def.description}
                                </small>
                              )}
                            </div>
                            <Kbd className="shrink-0 text-[var(--ui-muted)]">{display}</Kbd>
                          </div>
                        );
                      }

                      const actionId = def.id as CustomizableShortcutId;
                      const isRecording = recordingId === actionId;
                      const effective = getEffectiveShortcut(actionId, settings.customShortcuts);
                      const customized = isShortcutCustomized(actionId, settings.customShortcuts);
                      const labelText = effective ? formatShortcutCombo(effective) : "未设置";

                      return (
                        <div
                          key={def.id}
                          id={`set-shortcut-${def.id}`}
                          className="flex min-h-[48px] items-center justify-between gap-4 px-4 py-2.5 max-sm:flex-col max-sm:items-start max-sm:gap-2"
                        >
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="text-[13.5px] font-normal text-[var(--ui-text)]">
                              {def.label}
                            </span>
                            {def.description && (
                              <small className="text-[12px] leading-relaxed text-[var(--ui-muted)]">
                                {def.description}
                              </small>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5 max-sm:w-full max-sm:justify-end">
                            <Button
                              type="button"
                              variant={isRecording ? "secondary" : "outline"}
                              size="sm"
                              data-shortcut-action={actionId}
                              aria-pressed={isRecording}
                              className="min-w-[84px] font-kbd tabular-nums"
                              onClick={() => {
                                setShortcutError("");
                                setRecordingId(isRecording ? null : actionId);
                              }}
                            >
                              {isRecording ? "按下快捷键…" : labelText}
                            </Button>
                            {customized && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                data-shortcut-reset={actionId}
                                title="恢复默认快捷键"
                                aria-label={`恢复「${def.label}」默认快捷键`}
                                onClick={() => {
                                  resetCustomShortcut(actionId);
                                  setRecordingId(null);
                                  setShortcutError("");
                                }}
                              >
                                <RotateCcw className="size-3.5" aria-hidden="true" />
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </SettingsGroupCard>
                );
              })}
            </section>

            <section
              id="set-pane-about"
              className={cn(SET_PANE_CLASS, (isSearching || dialog.tab !== "about") && "hidden")}
            >
              <h2 className={SET_PAGE_TITLE_CLASS}>更新与关于</h2>

              <SettingsGroupCard title="应用与更新" titleId="set-sec-about-update">
                <SettingsRow
                  title={
                    <span className="inline-flex items-center gap-2">
                      <span>
                        版本{" "}
                        <strong
                          id="set-version"
                          className="font-medium tabular-nums text-[var(--ui-text2)]"
                        >
                          {dialog.appVersion ? fmtVer(dialog.appVersion) : "—"}
                        </strong>
                      </span>
                      <span className="rounded-md bg-[var(--ui-hover)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ui-muted)]">
                        离线 PWA
                      </span>
                    </span>
                  }
                  description={
                    <span
                      className={cn(
                        !update.checking && update.info?.hasUpdate && "text-[var(--ui-accent)]",
                      )}
                    >
                      {update.checking
                        ? "正在核对最新离线版本…"
                        : (update.info?.message ?? "离线缓存就绪，可随时检查在线更新。")}
                    </span>
                  }
                  descriptionId="set-update-status"
                >
                  {update.info?.hasUpdate ? (
                    <Button
                      id="btn-apply-update"
                      size="sm"
                      disabled={update.busy}
                      onClick={triggerApplyPwaUpdate}
                    >
                      {update.busy ? "正在应用更新…" : "刷新并更新"}
                    </Button>
                  ) : (
                    <Button
                      id="btn-check-update"
                      variant="outline"
                      size="sm"
                      disabled={update.checking || update.busy}
                      onClick={handleCheckUpdateClick}
                    >
                      {update.checking ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                          <span>检查中…</span>
                        </>
                      ) : update.info ? (
                        "重新检查"
                      ) : (
                        "检查更新"
                      )}
                    </Button>
                  )}
                </SettingsRow>
                <SettingsToggle
                  id="set-auto-update"
                  inputRef={autoUpdateRef}
                  defaultChecked={settings.autoCheckUpdate !== false}
                  title="启动后自动静默检查更新"
                  description="不会弹窗打断写作，发现新版本后在底部版本号亮起提示"
                />
              </SettingsGroupCard>

              <SettingsGroupCard title="本地数据与主题" titleId="set-sec-about-data">
                <SettingsRow
                  title="本地离线存储"
                  description={
                    fsSupported
                      ? "完全离线、零遥测。文档保存在授权的本地文件夹中，设置、草稿、历史版本与自定义主题保存在浏览器本地存储（IndexedDB / localStorage），不上传到任何服务器。"
                      : "完全离线、零遥测。当前浏览器不支持直接读写本地文件夹（需桌面端 Chrome / Edge）；设置、草稿、历史版本与自定义主题保存在浏览器本地存储中，不上传到任何服务器。"
                  }
                >
                  <Button
                    id="btn-about-open-themes"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleAboutExportTemplate()}
                  >
                    导出主题示例 .css
                  </Button>
                </SettingsRow>
              </SettingsGroupCard>

              <SettingsGroupCard title="开源与支持" titleId="set-sec-about-oss">
                <SettingsRow
                  title={APP_NAME}
                  description="采用 GPL-3.0 开源协议、完全免费无广告。如果它帮你省下了写文档和读 AI 报告的时间，欢迎去 GitHub 点一颗 Star 支持作者持续迭代。"
                >
                  <Button
                    id="btn-about-github-star"
                    variant="outline"
                    size="sm"
                    onClick={handleAboutOpenRepo}
                  >
                    <Star className="size-3.5" aria-hidden="true" />
                    <span>GitHub Star</span>
                  </Button>
                </SettingsRow>
                <SettingsRow title="分享与反馈" description="欢迎推荐给朋友或提交改进想法与 Issue">
                  <Button
                    id="btn-about-share"
                    variant="outline"
                    size="sm"
                    onClick={handleAboutShare}
                  >
                    复制推荐给朋友
                  </Button>
                  <Button
                    id="btn-about-github-issue"
                    variant="outline"
                    size="sm"
                    onClick={handleAboutOpenIssues}
                  >
                    提建议 / 反馈问题
                  </Button>
                </SettingsRow>
              </SettingsGroupCard>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}

export function SettingsDialog() {
  const settingsDialog = useDialogStore((s) => s.settings);
  const [searchQuery, setSearchQuery] = useState("");
  const [recordingId, setRecordingId] = useState<CustomizableShortcutId | null>(null);

  return (
    <Dialog
      open={settingsDialog.open}
      onOpenChange={(open) => {
        if (!open) {
          setRecordingId(null);
          closeSettingsDialog();
        }
      }}
    >
      <DialogContent
        id="settings-dialog"
        hideClose
        aria-labelledby="settings-title"
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => {
          if (recordingId) {
            e.preventDefault();
            setRecordingId(null);
            return;
          }
          if (searchQuery) {
            e.preventDefault();
            setSearchQuery("");
          }
        }}
        className="flex h-[min(85vh,700px)] w-[min(880px,94vw)] max-w-[880px] flex-row gap-0 overflow-hidden rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-sheet)] p-0 shadow-[var(--ui-shadow-lg)] max-sm:flex-col"
      >
        <SettingsDialogBody
          dialog={settingsDialog}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          recordingId={recordingId}
          setRecordingId={setRecordingId}
        />
      </DialogContent>
    </Dialog>
  );
}
