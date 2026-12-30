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
import { useI18n, type LocalePreference, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  bridge,
  isImageHostConfigured,
  normalizeImageHostSettings,
  wasSettingsLoadFailed,
} from "@/services/bridge";
import type { SettingsDialogState } from "@/store/dialogStore";
import { useDialogStore, useSettingsStore } from "@/store/useStore";
import {
  SKINS,
  getSkinDesc,
  getSkinDisplayName,
  getSkinOptionLabel,
  getSkinSecondaryName,
  migrateSkinId,
  type SkinId,
} from "@/styles/skins";
import { openChangelogDialog } from "@/ui/changelog";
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
  handleLocaleChange,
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
  getShortcutCategoryLabel,
  getShortcutDescription,
  getShortcutLabel,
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
  labelKey: MessageKey;
  icon: typeof Contrast;
  dividerBefore?: boolean;
}

const SETTINGS_TABS: SettingsNavItem[] = [
  { id: "appearance", labelKey: "settings.tab.appearance", icon: Contrast },
  { id: "writing", labelKey: "settings.tab.writing", icon: SlidersHorizontal },
  { id: "image-host", labelKey: "settings.tab.imageHost", icon: CloudUpload },
  { id: "shortcuts", labelKey: "settings.tab.shortcuts", icon: Keyboard },
  { id: "about", labelKey: "settings.tab.about", icon: Info, dividerBefore: true },
];

const TAB_LABEL_KEYS: Record<SettingsTab, MessageKey> = {
  appearance: "settings.tab.appearance",
  writing: "settings.tab.writing",
  "image-host": "settings.tab.imageHost",
  shortcuts: "settings.tab.shortcuts",
  about: "settings.tab.about",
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

function buildSearchableSettings(
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
): SearchableSetting[] {
  return [
    {
      id: "skin",
      title: t("settings.skin.title"),
      description: t("settings.skin.searchDesc"),
      keywords: "皮肤 主题 颜色 浅色 深色 skin theme",
      tab: "appearance",
      elementId: "set-sec-skin",
    },
    {
      id: "follow-system",
      title: t("settings.skin.followSystem"),
      description: t("settings.skin.followSystemSearchDesc"),
      keywords: "深浅色 暗黑 自动 夜间 跟随系统 dark light system",
      tab: "appearance",
      elementId: "set-theme-follow-system",
    },
    {
      id: "light-skin",
      title: t("settings.skin.lightSkin"),
      description: t("settings.skin.lightSkinSearchDesc"),
      keywords: "浅色 皮肤 日间 light theme",
      tab: "appearance",
      elementId: "set-light-skin",
    },
    {
      id: "dark-skin",
      title: t("settings.skin.darkSkin"),
      description: t("settings.skin.darkSkinSearchDesc"),
      keywords: "深色 暗黑 皮肤 夜间 dark theme",
      tab: "appearance",
      elementId: "set-dark-skin",
    },
    {
      id: "locale",
      title: t("settings.lang.title"),
      description: t("settings.lang.description"),
      keywords: t("settings.lang.keywords"),
      tab: "appearance",
      elementId: "set-locale",
    },
    {
      id: "ui-font",
      title: t("settings.fonts.ui"),
      description: t("settings.fonts.uiSearchDesc"),
      keywords: "字体 界面 菜单 font ui",
      tab: "appearance",
      elementId: "set-ui-font",
    },
    {
      id: "editor-font",
      title: t("settings.fonts.editor"),
      description: t("settings.fonts.editorSearchDesc"),
      keywords: "字体 编辑器 正文 预览 font editor",
      tab: "appearance",
      elementId: "set-editor-font",
    },
    {
      id: "code-font",
      title: t("settings.fonts.code"),
      description: t("settings.fonts.codeSearchDesc"),
      keywords: "字体 代码 等宽 font mono code",
      tab: "appearance",
      elementId: "set-code-font",
    },
    {
      id: "font-size",
      title: t("settings.typo.fontSizeDialog"),
      description: t("settings.typo.fontSizeSearchDesc"),
      keywords: "字体 字号 大小 font size",
      tab: "appearance",
      elementId: "set-font-size",
    },
    {
      id: "line-height",
      title: t("settings.typo.lineHeightDialog"),
      description: t("settings.typo.lineHeightSearchDesc"),
      keywords: "行距 行高 排版 间距 line height",
      tab: "appearance",
      elementId: "set-sec-layout",
    },
    {
      id: "editor-width",
      title: t("settings.typo.widthDialog"),
      description: t("settings.typo.widthSearchDesc"),
      keywords: "版心 宽度 居中 窄 宽 width",
      tab: "appearance",
      elementId: "set-editor-width",
    },
    {
      id: "full-width",
      title: t("settings.typo.fullWidth"),
      description: t("settings.typo.fullWidthDesc"),
      keywords: "全宽 铺满 宽屏 full width",
      tab: "appearance",
      elementId: "set-editor-full-width",
    },
    {
      id: "custom-theme",
      title: t("settings.advanced.customThemeTitle"),
      description: t("settings.advanced.customThemeSearchDesc"),
      keywords: "自定义 css 主题 导入 导出 模板 theme",
      tab: "appearance",
      elementId: "set-theme-select",
      openFold: true,
    },
    {
      id: "custom-css",
      title: t("settings.advanced.customCssTitle"),
      description: t("settings.advanced.customCssSearchDesc"),
      keywords: "自定义 css 样式 代码 强调色 背景色 底色 style",
      tab: "appearance",
      elementId: "set-custom-css",
      openFold: true,
    },
    {
      id: "focus-mode",
      title: t("settings.writing.focusMode"),
      description: t("settings.writing.focusModeDesc"),
      keywords: "专注 淡化 段落 focus",
      tab: "writing",
      elementId: "set-focus-mode",
    },
    {
      id: "typewriter-mode",
      title: t("settings.writing.typewriterMode"),
      description: t("settings.writing.typewriterModeDesc"),
      keywords: "打字机 居中 输入行 typewriter",
      tab: "writing",
      elementId: "set-typewriter-mode",
    },
    {
      id: "immersive-wing",
      title: t("settings.writing.wing"),
      description: t("settings.writing.wingSearchDesc"),
      keywords: "沉浸 两翼 晨雾 书案 氛围 immersive wing mist desk",
      tab: "writing",
      elementId: "set-sec-writing-env",
    },
    {
      id: "show-publish",
      title: t("settings.writing.showPublish"),
      description: t("settings.writing.showPublishDesc"),
      keywords: "顶栏 发布 导出 按钮 隐藏 显示 publish export",
      tab: "writing",
      elementId: "set-show-publish",
    },
    {
      id: "reading-time",
      title: t("settings.writing.showReadingTime"),
      description: t("settings.writing.showReadingTimeSearchDesc"),
      keywords: "底栏 状态栏 阅读时间 分钟 字数 reading time",
      tab: "writing",
      elementId: "set-show-reading-time",
    },
    {
      id: "soft-line-breaks",
      title: t("settings.writing.softBreaks"),
      description: t("settings.writing.softBreaksSearchDesc"),
      keywords: "回车 换行 软换行 typora markdown line break",
      tab: "writing",
      elementId: "set-soft-line-breaks",
    },
    {
      id: "enable-mdx",
      title: t("settings.writing.enableMdx"),
      description: t("settings.writing.enableMdxSearchDesc"),
      keywords: "mdx jsx 组件 卡片 选项卡 折叠 徽章 示例 component",
      tab: "writing",
      elementId: "set-enable-mdx",
    },
    {
      id: "restore-session",
      title: t("settings.writing.restoreSession"),
      description: t("settings.writing.restoreSessionLocalDesc"),
      keywords: "启动 会话 恢复 上次 标签 文件夹 restore session",
      tab: "writing",
      elementId: "set-restore-session",
    },
    {
      id: "auto-save",
      title: t("settings.writing.autoSave"),
      description: t("settings.writing.autoSaveDesc"),
      keywords: "自动 保存 落盘 草稿 auto save",
      tab: "writing",
      elementId: "set-auto-save",
    },
    {
      id: "cloud-auto-save",
      title: t("settings.writing.cloudAutoSave"),
      description: t("settings.writing.cloudAutoSaveSearchDesc"),
      keywords: "云端 github gitee webdav 自动 保存 提交 推送 间隔 cloud auto save",
      tab: "writing",
      elementId: "set-cloud-auto-save",
    },
    {
      id: "asset-dir",
      title: t("settings.writing.assetDir"),
      description: t("settings.writing.assetDirSearchDesc"),
      keywords: "图片 保存 目录 附件 assets image",
      tab: "writing",
      elementId: "asset-dir-heading",
    },
    {
      id: "image-host",
      title: t("settings.tab.imageHost"),
      description: t("settings.imageHost.searchDesc"),
      keywords: "图床 外链 上传 github s3 r2 oss cos minio image host",
      tab: "image-host",
      elementId: "set-pane-image-host",
    },
    {
      id: "check-update",
      title: t("settings.about.checkUpdateSearchTitle"),
      description: t("settings.about.checkUpdateSearchDesc"),
      keywords: "版本 更新 检查 升级 version update",
      tab: "about",
      elementId: "btn-check-update",
    },
    {
      id: "changelog",
      title: t("settings.about.changelogTitle"),
      description: t("settings.about.changelogDesc"),
      keywords: "更新日志 版本 变更 记录 发布 changelog release notes history",
      tab: "about",
      elementId: "btn-about-changelog",
    },
    {
      id: "auto-update",
      title: t("settings.about.autoUpdate"),
      description: t("settings.about.autoUpdateSearchDesc"),
      keywords: "自动 更新 静默 检查 auto update",
      tab: "about",
      elementId: "set-auto-update",
    },
    {
      id: "local-data",
      title: t("settings.about.dataSearchTitle"),
      description: t("settings.about.dataSearchDesc"),
      keywords: "本地 数据 离线 隐私 主题 导出 local data offline theme",
      tab: "about",
      elementId: "btn-about-open-themes",
    },
    {
      id: "opensource",
      title: t("settings.about.ossSection"),
      description: t("settings.about.ossSearchDesc"),
      keywords: "开源 github star 反馈 issue 分享 推荐 关于 about",
      tab: "about",
      elementId: "btn-about-github-star",
    },
    ...SHORTCUT_DEFS.map((def): SearchableSetting => {
      const label = getShortcutLabel(def.id);
      return {
        id: `shortcut-${def.id}`,
        title: t("settings.shortcuts.searchPrefix", { label }),
        description: def.displayOnly
          ? formatShortcutCombo(def.displayOnly)
          : def.defaultCombo
            ? formatShortcutCombo(def.defaultCombo)
            : t("settings.shortcuts.searchUnset"),
        keywords: `快捷键 shortcut ${def.label} ${label} ${def.defaultCombo} ${def.altDefaultCombo ?? ""} ${def.displayOnly ?? ""}`,
        tab: "shortcuts",
        elementId: `set-shortcut-${def.id}`,
      };
    }),
  ];
}

const SET_PANE_CLASS = "set-pane flex flex-col gap-5";
const NO_CUSTOM_THEME_VALUE = "__none__";
const SET_PAGE_TITLE_CLASS =
  "m-0 text-[18px] leading-tight font-semibold tracking-tight text-[var(--ui-heading)]";
const SET_FOLD_GROUP_CLASS = "set-group px-4 py-3.5";
const MUTED_TIP_CLASS = "muted-tip m-0 text-[12px] leading-[1.55] text-[var(--ui-muted)]";
const STATUS_LEVEL_CLASS =
  "[&.ok]:text-[var(--ui-muted)] [&.warn]:text-[var(--ui-warn)] [&.error]:font-medium [&.error]:text-[var(--ui-danger)]";

const CSS_SNIPPET_BUTTONS: { key: string; labelKey: MessageKey }[] = [
  { key: "accent", labelKey: "settings.advanced.snippetAccent" },
  { key: "line-height", labelKey: "settings.advanced.snippetLineHeight" },
  { key: "bg", labelKey: "settings.advanced.snippetBg" },
  { key: "minimal-chrome", labelKey: "settings.advanced.snippetMinimal" },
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
  const { t, locale, preference } = useI18n();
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
      ? t("settings.writing.imageHostS3Summary", { bucket: imageHostCfg.s3.bucket })
      : t("settings.writing.imageHostGhSummary", { repo: imageHostCfg.github.repo })
    : t("settings.writing.imageHostUnsetSummary");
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
    const all = buildSearchableSettings(t);
    if (fsSupported) return all;
    return all
      .filter((item) => item.id !== "auto-save" && item.id !== "shortcut-openFolder")
      .map((item) =>
        item.id === "restore-session"
          ? {
              ...item,
              description: t("settings.writing.restoreSessionCloudDesc"),
            }
          : item,
      );
    // locale changes invalidate translated search items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fsSupported, locale, t]);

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
          setShortcutError(t("settings.shortcuts.needMod"));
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
  }, [recordingId, setRecordingId, settings.customShortcuts, t]);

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
        {t("settings.title")}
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
            placeholder={t("settings.searchPlaceholder")}
            aria-label={t("settings.searchAria")}
            className="h-8 rounded-lg border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] pr-2.5 pl-8 text-[12.5px] shadow-none placeholder:text-[var(--ui-muted)]"
          />
        </div>

        <nav
          role="tablist"
          aria-label={t("settings.navAria")}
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
                  <span className="truncate">{t(tab.labelKey)}</span>
                </button>
              </div>
            );
          })}
        </nav>

        <div className="mt-auto px-2 pt-3 text-[11px] leading-relaxed text-[var(--ui-muted)] max-sm:hidden">
          <p className="m-0">{t("settings.navHint")}</p>
          <p className="m-0 opacity-80">{t("settings.navHintCss")}</p>
        </div>
      </aside>

      {/* 右侧内容画布 */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ui-sheet)]">
        <DialogClose
          className="absolute top-3.5 right-3.5 z-10 inline-flex size-7 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--ui-border)_75%,transparent)] bg-[var(--ui-card)]/90 text-[var(--ui-muted)] shadow-xs transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35"
          aria-label={t("common.close")}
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
                <h2 className={SET_PAGE_TITLE_CLASS}>{t("settings.searchResults")}</h2>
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
                          <span>{t(TAB_LABEL_KEYS[item.tab])}</span>
                          <ChevronRight className="size-3.5 opacity-60" aria-hidden="true" />
                        </span>
                      </button>
                    ))}
                  </SettingsGroupCard>
                ) : (
                  <div className="rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] px-4 py-8 text-center text-[13px] text-[var(--ui-muted)]">
                    {t("settings.searchEmpty")}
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
              <h2 className={SET_PAGE_TITLE_CLASS}>{t("settings.tab.appearance")}</h2>

              <section className={SETTINGS_SECTION_CLASS} aria-labelledby="set-sec-skin">
                <h3 id="set-sec-skin" className={SETTINGS_SECTION_TITLE_CLASS}>
                  {t("settings.skin.section")}
                </h3>
                <div className="flex flex-col gap-3">
                  <div className={SETTINGS_CARD_CLASS}>
                    <div className="p-4">
                      <div className="mb-2.5 flex items-baseline justify-between gap-2">
                        <span className="text-[13.5px] font-normal text-[var(--ui-text)]">
                          {t("settings.skin.title")}
                        </span>
                        <small className="text-[11.5px] text-[var(--ui-muted)]">
                          {t("settings.skin.desc")}
                        </small>
                      </div>
                      <div className="skin-cards grid grid-cols-3 gap-2.5">
                        {SKINS.map((s) => {
                          const active = !settings.customThemeId && activeSkin === s.id;
                          const secondaryName = getSkinSecondaryName(s, locale);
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
                              <span
                                className="skin-thumb mb-1.5 flex h-14 w-full overflow-hidden rounded-sm border shadow-xs"
                                style={{
                                  backgroundColor: s.preview.bg,
                                  borderColor: s.preview.border,
                                }}
                                aria-hidden="true"
                              >
                                <span
                                  className="w-[26%] shrink-0 border-r"
                                  style={{
                                    backgroundColor: s.preview.panel,
                                    borderColor: s.preview.border,
                                  }}
                                />
                                <span className="flex flex-1 flex-col justify-center gap-1.5 px-2.5">
                                  <span
                                    className="block h-1 w-1/2 rounded-full"
                                    style={{ backgroundColor: s.preview.accent }}
                                  />
                                  <span
                                    className="block h-[2.5px] w-4/5 rounded-full opacity-55"
                                    style={{ backgroundColor: s.preview.text }}
                                  />
                                  <span
                                    className="block h-[2.5px] w-3/5 rounded-full opacity-30"
                                    style={{ backgroundColor: s.preview.text }}
                                  />
                                </span>
                              </span>
                              <span className="skin-card-info flex min-w-0 flex-col gap-0.5">
                                <span
                                  className={cn(
                                    "skin-card-name flex items-baseline gap-[5px] text-[12.5px] font-semibold text-[var(--ui-text)]",
                                    active && "text-[var(--ui-accent)]",
                                  )}
                                >
                                  {getSkinDisplayName(s, locale)}
                                  {secondaryName && (
                                    <>
                                      {" "}
                                      <small className="skin-card-en text-[10.5px] font-medium text-[var(--ui-muted)]">
                                        {secondaryName}
                                      </small>
                                    </>
                                  )}
                                </span>
                                <small
                                  className={cn(
                                    "text-[11px] text-[var(--ui-muted)]",
                                    active &&
                                      "text-[color-mix(in_srgb,var(--ui-accent)_82%,var(--ui-text))]",
                                  )}
                                >
                                  {getSkinDesc(s)}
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
                      title={t("settings.skin.followSystem")}
                      description={t("settings.skin.followSystemDesc")}
                    />
                    <SettingsRow title={t("settings.skin.lightSkin")} htmlFor="set-light-skin">
                      <Select
                        value={lightSkin}
                        items={lightSkins.map((s) => ({
                          value: s.id,
                          label: getSkinOptionLabel(s, locale),
                        }))}
                        onValueChange={(value) => {
                          if (value != null) setPreferredSkin("light", value);
                        }}
                      >
                        <SelectTrigger id="set-light-skin" value={lightSkin} className="w-[176px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {lightSkins.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {getSkinOptionLabel(s, locale)}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </SettingsRow>
                    <SettingsRow title={t("settings.skin.darkSkin")} htmlFor="set-dark-skin">
                      <Select
                        value={darkSkin}
                        items={darkSkins.map((s) => ({
                          value: s.id,
                          label: getSkinOptionLabel(s, locale),
                        }))}
                        onValueChange={(value) => {
                          if (value != null) setPreferredSkin("dark", value);
                        }}
                      >
                        <SelectTrigger id="set-dark-skin" value={darkSkin} className="w-[176px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {darkSkins.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {getSkinOptionLabel(s, locale)}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </SettingsRow>
                  </div>
                </div>
              </section>

              <SettingsGroupCard title={t("settings.lang.section")} titleId="set-sec-language">
                <SettingsRow
                  title={t("settings.lang.title")}
                  description={t("settings.lang.description")}
                  htmlFor="set-locale"
                >
                  <Select
                    value={preference}
                    items={[
                      { value: "auto", label: t("locale.auto") },
                      { value: "zh-CN", label: t("locale.zh-CN") },
                      { value: "en-US", label: t("locale.en-US") },
                    ]}
                    onValueChange={(value) => {
                      if (value != null) void handleLocaleChange(value as LocalePreference);
                    }}
                  >
                    <SelectTrigger id="set-locale" value={preference} className="w-[176px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="auto">{t("locale.auto")}</SelectItem>
                        <SelectItem value="zh-CN">{t("locale.zh-CN")}</SelectItem>
                        <SelectItem value="en-US">{t("locale.en-US")}</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </SettingsRow>
              </SettingsGroupCard>

              <FontPreferences />

              <TypographyPreferences
                surface="dialog"
                title={t("settings.typo.section")}
                titleId="set-sec-layout"
              />

              <section className={SETTINGS_SECTION_CLASS} aria-labelledby="set-sec-advanced">
                <h3 id="set-sec-advanced" className={SETTINGS_SECTION_TITLE_CLASS}>
                  {t("settings.advanced.section")}
                </h3>
                <details
                  ref={foldRef}
                  className="set-fold group overflow-hidden rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)]"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2.5 px-4 py-3 text-[13.5px] font-normal text-[var(--ui-text)] select-none hover:bg-[color-mix(in_srgb,var(--ui-text)_2.5%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35 [&::-webkit-details-marker]:hidden after:mr-0.5 after:size-[7px] after:flex-none after:-rotate-45 after:border-r-[1.5px] after:border-b-[1.5px] after:border-[var(--ui-muted)] after:transition-transform after:duration-150 after:content-[''] group-open:after:rotate-45">
                    {t("settings.advanced.summary")}
                  </summary>
                  <div className="set-fold-body divide-y divide-[color-mix(in_srgb,var(--ui-border)_68%,transparent)] border-t border-[color-mix(in_srgb,var(--ui-border)_68%,transparent)]">
                    <div className={SET_FOLD_GROUP_CLASS}>
                      <h2 className="m-0 mb-2.5 text-[12.5px] font-medium text-[var(--ui-text2)]">
                        {t("settings.advanced.customThemeTitle")}
                      </h2>
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          value={settings.customThemeId || NO_CUSTOM_THEME_VALUE}
                          items={[
                            {
                              value: NO_CUSTOM_THEME_VALUE,
                              label: t("settings.advanced.noCustomTheme"),
                            },
                            ...dialog.customThemes.map((theme) => ({
                              value: theme.id,
                              label: theme.name,
                            })),
                          ]}
                          onValueChange={(value) => {
                            if (value != null) {
                              handleCustomThemeSelect(value === NO_CUSTOM_THEME_VALUE ? "" : value);
                            }
                          }}
                        >
                          <SelectTrigger
                            id="set-theme-select"
                            value={settings.customThemeId || ""}
                            aria-label={t("settings.advanced.installedThemesAria")}
                            className="min-w-[168px]"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value={NO_CUSTOM_THEME_VALUE}>
                                {t("settings.advanced.noCustomTheme")}
                              </SelectItem>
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
                          {t("settings.advanced.importCss")}
                        </Button>
                        <Button
                          id="btn-theme-template"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleThemeCreateTemplate()}
                        >
                          {t("settings.advanced.newTemplate")}
                        </Button>
                        <Button
                          id="btn-theme-open"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleThemeExport(settings.customThemeId || "")}
                        >
                          {t("settings.advanced.exportThemeCss")}
                        </Button>
                        <Button
                          id="btn-theme-refresh"
                          variant="outline"
                          size="sm"
                          onClick={() => void handleThemeRefresh()}
                        >
                          {t("common.refresh")}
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
                        {t("settings.advanced.customCssTitle")}
                      </h2>
                      <div
                        className="mb-2 flex flex-wrap gap-1.5"
                        role="group"
                        aria-label={t("settings.advanced.snippetGroupAria")}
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
                            {t(btn.labelKey)}
                          </Button>
                        ))}
                      </div>
                      <Textarea
                        id="set-custom-css"
                        ref={customCssRef}
                        className="css-editor min-h-[112px] font-mono text-xs"
                        spellCheck={false}
                        defaultValue={settings.customCss || ""}
                        placeholder={t("settings.advanced.cssPlaceholder")}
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
                            {t("settings.advanced.fillSample")}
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
                            {t("settings.advanced.clearCss")}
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
              <h2 className={SET_PAGE_TITLE_CLASS}>{t("settings.tab.writing")}</h2>

              <WritingModePreferences
                surface="dialog"
                title={t("settings.writing.envSection")}
                titleId="set-sec-writing-env"
                extraRows={
                  <>
                    <SettingsToggle
                      id="set-show-publish"
                      inputRef={showPublishRef}
                      defaultChecked={settings.showPublishButton !== false}
                      title={t("settings.writing.showPublish")}
                      description={t("settings.writing.showPublishDesc")}
                    />
                    <SettingsToggle
                      id="set-show-reading-time"
                      inputRef={showReadingRef}
                      defaultChecked={settings.showReadingTime !== false}
                      title={t("settings.writing.showReadingTime")}
                    />
                    <SettingsToggle
                      id="set-enable-mdx"
                      inputRef={enableMdxRef}
                      defaultChecked={settings.enableMdx !== false}
                      title={t("settings.writing.enableMdx")}
                      description={t("settings.writing.enableMdxDesc")}
                    />
                    <SettingsRow
                      title={t("settings.writing.mdxExample")}
                      description={t("settings.writing.mdxExampleDesc")}
                    >
                      <Button
                        id="btn-open-mdx-example"
                        variant="outline"
                        size="sm"
                        onClick={openMdxExample}
                      >
                        {t("settings.writing.openExample")}
                      </Button>
                    </SettingsRow>
                  </>
                }
              />

              <SettingsGroupCard
                title={t("settings.writing.startupSection")}
                titleId="set-sec-startup"
              >
                <SettingsToggle
                  id="set-restore-session"
                  inputRef={restoreSessionRef}
                  defaultChecked={settings.restoreSession === true}
                  title={t("settings.writing.restoreSession")}
                  description={
                    fsSupported
                      ? t("settings.writing.restoreSessionLocalDesc")
                      : t("settings.writing.restoreSessionCloudDesc")
                  }
                />
              </SettingsGroupCard>

              <SettingsGroupCard title={t("settings.writing.filesSection")} titleId="set-sec-files">
                {!fsSupported && (
                  <div
                    id="set-fs-unsupported-notice"
                    className="flex min-h-[52px] flex-col gap-0.5 px-4 py-3"
                  >
                    <span className="text-[13.5px] font-normal text-[var(--ui-text)]">
                      {t("settings.writing.localUnavailable")}
                    </span>
                    <small className="text-[12px] leading-relaxed text-[var(--ui-muted)]">
                      {t("settings.writing.localUnavailableDesc")}
                    </small>
                  </div>
                )}
                {fsSupported && (
                  <SettingsToggle
                    id="set-auto-save"
                    inputRef={autoSaveRef}
                    defaultChecked={!autoSaveDisabled && settings.autoSave !== false}
                    disabled={autoSaveDisabled}
                    title={t("settings.writing.autoSave")}
                    descriptionId="set-auto-save-hint"
                    description={
                      autoSaveDisabled
                        ? t("settings.writing.autoSaveFailed")
                        : t("settings.writing.autoSaveDesc")
                    }
                  />
                )}
                <SettingsToggle
                  id="set-cloud-auto-save"
                  inputRef={cloudAutoSaveRef}
                  defaultChecked={!autoSaveDisabled && settings.cloudAutoSave === true}
                  disabled={autoSaveDisabled}
                  title={t("settings.writing.cloudAutoSave")}
                  description={t("settings.writing.cloudAutoSaveDesc")}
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
                    {t("settings.writing.cloudInterval")}
                  </Label>
                  <Select
                    value={cloudInterval}
                    items={[
                      { value: "30", label: t("settings.writing.interval30") },
                      { value: "60", label: t("settings.writing.interval60") },
                      { value: "120", label: t("settings.writing.interval120") },
                      { value: "300", label: t("settings.writing.interval300") },
                    ]}
                    onValueChange={(value) => {
                      if (value != null) setCloudAutoSaveIntervalSec(Number(value));
                    }}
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
                        <SelectItem value="30">{t("settings.writing.interval30")}</SelectItem>
                        <SelectItem value="60">{t("settings.writing.interval60")}</SelectItem>
                        <SelectItem value="120">{t("settings.writing.interval120")}</SelectItem>
                        <SelectItem value="300">{t("settings.writing.interval300")}</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <SettingsRow
                  title={t("settings.writing.assetDir")}
                  titleId="asset-dir-heading"
                  description={t("settings.writing.assetDirDesc")}
                  descriptionId="asset-hint"
                >
                  <ToggleGroup aria-labelledby="asset-dir-heading" className="w-fit">
                    <ToggleGroupItem
                      data-asset-mode="per-doc"
                      active={assetMode === "per-doc"}
                      onClick={() => handleAssetModeChange("per-doc")}
                    >
                      {t("settings.writing.assetPerDoc")}
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      data-asset-mode="shared"
                      active={assetMode === "shared"}
                      onClick={() => handleAssetModeChange("shared")}
                    >
                      {t("settings.writing.assetShared")}
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      data-asset-mode="image-host"
                      active={assetMode === "image-host"}
                      onClick={() => handleAssetModeChange("image-host")}
                    >
                      {t("settings.writing.assetImageHost")}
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
                      {t("settings.writing.assetSharedName")}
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
                    {t("settings.writing.gotoImageHost")}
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
              <h2 className={SET_PAGE_TITLE_CLASS}>{t("settings.tab.imageHost")}</h2>
              <SettingsGroupCard>
                <SettingsRow
                  title={t("settings.imageHost.enable")}
                  titleId="set-image-host-enabled-label"
                  description={
                    imageHostReady
                      ? t("settings.imageHost.enableDesc")
                      : t("settings.imageHost.enableUnsetDesc")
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
                <h2 className={SET_PAGE_TITLE_CLASS}>{t("settings.tab.shortcuts")}</h2>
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
                    {t("settings.shortcuts.resetAll")}
                  </Button>
                )}
              </div>

              <p className={MUTED_TIP_CLASS}>{t("settings.shortcuts.tip")}</p>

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
                    title={getShortcutCategoryLabel(cat.id)}
                    titleId={`set-sec-shortcut-${cat.id}`}
                  >
                    {defs.map((def) => {
                      const defLabel = getShortcutLabel(def.id);
                      const defDesc = getShortcutDescription(def.id);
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
                                {defLabel}
                              </span>
                              {defDesc && (
                                <small className="text-[12px] leading-relaxed text-[var(--ui-muted)]">
                                  {defDesc}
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
                      const labelText = effective
                        ? formatShortcutCombo(effective)
                        : t("shortcuts.unset");

                      return (
                        <div
                          key={def.id}
                          id={`set-shortcut-${def.id}`}
                          className="flex min-h-[48px] items-center justify-between gap-4 px-4 py-2.5 max-sm:flex-col max-sm:items-start max-sm:gap-2"
                        >
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="text-[13.5px] font-normal text-[var(--ui-text)]">
                              {defLabel}
                            </span>
                            {defDesc && (
                              <small className="text-[12px] leading-relaxed text-[var(--ui-muted)]">
                                {defDesc}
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
                              {isRecording ? t("settings.shortcuts.recording") : labelText}
                            </Button>
                            {customized && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                data-shortcut-reset={actionId}
                                title={t("settings.shortcuts.resetOneTitle")}
                                aria-label={t("settings.shortcuts.resetOneAria", {
                                  label: defLabel,
                                })}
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
              <h2 className={SET_PAGE_TITLE_CLASS}>{t("settings.tab.about")}</h2>

              <SettingsGroupCard
                title={t("settings.about.updateSection")}
                titleId="set-sec-about-update"
              >
                <SettingsRow
                  title={
                    <span className="inline-flex items-center gap-2">
                      <span>
                        {t("settings.about.versionLabel")}{" "}
                        <strong
                          id="set-version"
                          className="font-medium tabular-nums text-[var(--ui-text2)]"
                        >
                          {dialog.appVersion ? fmtVer(dialog.appVersion) : "—"}
                        </strong>
                      </span>
                      <span className="rounded-md bg-[var(--ui-hover)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ui-muted)]">
                        {t("settings.about.pwaBadge")}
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
                        ? t("settings.about.checking")
                        : (update.info?.message ?? t("settings.about.defaultStatus"))}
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
                      {update.busy ? t("settings.about.applying") : t("settings.about.applyUpdate")}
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
                          <span>{t("settings.about.checkingBtn")}</span>
                        </>
                      ) : update.info ? (
                        t("settings.about.recheck")
                      ) : (
                        t("settings.about.checkUpdate")
                      )}
                    </Button>
                  )}
                </SettingsRow>
                <SettingsRow
                  title={t("settings.about.changelogTitle")}
                  description={t("settings.about.changelogDesc")}
                >
                  <Button
                    id="btn-about-changelog"
                    variant="outline"
                    size="sm"
                    onClick={openChangelogDialog}
                  >
                    {t("settings.about.changelogBtn")}
                  </Button>
                </SettingsRow>
                <SettingsToggle
                  id="set-auto-update"
                  inputRef={autoUpdateRef}
                  defaultChecked={settings.autoCheckUpdate !== false}
                  title={t("settings.about.autoUpdate")}
                  description={t("settings.about.autoUpdateDesc")}
                />
              </SettingsGroupCard>

              <SettingsGroupCard
                title={t("settings.about.dataSection")}
                titleId="set-sec-about-data"
              >
                <SettingsRow
                  title={t("settings.about.localStorage")}
                  description={
                    fsSupported
                      ? t("settings.about.localStorageLocalDesc")
                      : t("settings.about.localStorageCloudDesc")
                  }
                >
                  <Button
                    id="btn-about-open-themes"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleAboutExportTemplate()}
                  >
                    {t("settings.about.exportSampleCss")}
                  </Button>
                </SettingsRow>
              </SettingsGroupCard>

              <SettingsGroupCard title={t("settings.about.ossSection")} titleId="set-sec-about-oss">
                <SettingsRow title={APP_NAME} description={t("settings.about.ossDesc")}>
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
                <SettingsRow
                  title={t("settings.about.shareTitle")}
                  description={t("settings.about.shareDesc")}
                >
                  <Button
                    id="btn-about-share"
                    variant="outline"
                    size="sm"
                    onClick={handleAboutShare}
                  >
                    {t("settings.about.shareBtn")}
                  </Button>
                  <Button
                    id="btn-about-github-issue"
                    variant="outline"
                    size="sm"
                    onClick={handleAboutOpenIssues}
                  >
                    {t("settings.about.issueBtn")}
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
      onOpenChange={(open, eventDetails) => {
        if (!open) {
          if (eventDetails.reason === "escape-key") {
            if (recordingId) {
              eventDetails.cancel();
              setRecordingId(null);
              return;
            }
            if (searchQuery) {
              eventDetails.cancel();
              setSearchQuery("");
              return;
            }
          }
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
