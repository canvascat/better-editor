// 设置中心（外观 / 写作 / 关于）

import { normalizeLocalePreference, setLocale, t, type LocalePreference } from "../i18n";
import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import {
  bridge,
  isImageHostConfigured,
  normalizeImageHostSettings,
  wasSettingsLoadFailed,
  type AppSettings,
  type ImageHostSettings,
} from "../services/bridge";
import {
  applyUserFonts,
  FontListError,
  normalizeFontChoice,
  type FontRole,
} from "../services/fonts";
import {
  closeSettingsDialogState,
  dialogStore,
  setSettingsDialogState,
} from "../store/dialogStore";
import { formatFontSizeLabel } from "../store/settingsStore";
import { setStatusMetrics } from "../store/viewStore";
import { getSkinMeta } from "../styles/skins";
import { copyProjectRecommendation, openProjectRepo, PROJECT_ISSUES_URL } from "./projectShare";
import { flushReactUpdate } from "./reactMount";
import {
  activateCustomTheme,
  applyShowPublishButton,
  clearCustomTheme,
  evaluateCustomCssStatus,
  getCustomThemes,
  getDefaultCssStatus,
  getDefaultThemeHint,
  refreshCustomThemes,
  renderSettingsThemeOptions,
  setThemeMode,
  syncSkinUi,
} from "./skinEngine";
import { getShortcutDef, type CustomizableShortcutId } from "./shortcuts";
import type { SettingsTab } from "./types";
import { checkUpdatesInline } from "./updateDialog";

export interface SettingsDialogDeps {
  isLargeFile?: () => boolean;
  getSettings: () => AppSettings;
  patchSettings?: (patch: Partial<AppSettings>) => void;
  onAutoSaveChange: () => void;
  onSoftLineBreaksChange?: (on: boolean) => void;
  onEnableMdxChange?: (on: boolean) => void;
  onOpenMdxExample?: () => void;
  onFocusModeChange?: (on: boolean) => void;
  onTypewriterModeChange?: (on: boolean) => void;
  onRestoreSessionChange: (on: boolean) => void;
  showToast: (msg: string) => void;
  // 字号 / 行距 / 版心仍由 main 持有
  getEditorFontSize: () => number;
  applyEditorFontSize: (size: number, opts?: { toast?: boolean }) => void;
  stepEditorFontSize?: (deltaSteps: number) => void;
  resetEditorFontSize: () => void;
  formatFontSizeLabel: (size: number) => string;
  getEditorLineHeight: () => number;
  applyEditorLineHeight: (lh: number, opts?: { toast?: boolean }) => void;
  getEditorWidth: () => number;
  applyEditorWidth: (px: number, opts?: { fullWidth?: boolean; persist?: boolean }) => void;
  getDefaultEditorWidth: () => number;
  // 沉浸两翼偏好
  setImmersiveWing: (wing: "mist" | "desk") => void;
}

let deps: SettingsDialogDeps | null = null;

function d(): SettingsDialogDeps {
  if (!deps) throw new Error("设置中心尚未初始化");
  return deps;
}

export function initSettingsDialog(next: SettingsDialogDeps): void {
  deps = next;
}

export function applyShowReadingTime(show: boolean): void {
  const visible = show && !deps?.isLargeFile?.();
  setStatusMetrics({ showReadTime: visible });
}

function writeSettings(patch: Partial<AppSettings>) {
  if (d().patchSettings) d().patchSettings!(patch);
  else Object.assign(d().getSettings(), patch);
}

function savePreference(patch: Partial<AppSettings>) {
  writeSettings(patch);
  void bridge.settingsSet(patch).catch(() => d().showToast("没能保存设置，请重试"));
}

function flushIfOpen(fn: () => void): void {
  if (dialogStore.getState().settings.open) {
    flushReactUpdate(fn);
  } else {
    fn();
  }
}

export function syncSoftLineBreaksControls(on: boolean): void {
  const inp = document.getElementById("set-soft-line-breaks") as HTMLInputElement | null;
  if (inp) inp.checked = on;
  document.getElementById("btn-soft-line-breaks")?.setAttribute("aria-checked", String(on));
}

export function setSoftLineBreaks(on: boolean): void {
  d().onSoftLineBreaksChange?.(on);
}

export function setEnableMdx(on: boolean): void {
  d().onEnableMdxChange?.(on);
}

export function openMdxExample(): void {
  closeSettingsDialog();
  d().onOpenMdxExample?.();
}

export function handleFocusModeChange(on: boolean): void {
  deps?.onFocusModeChange?.(on);
}

export function handleTypewriterModeChange(on: boolean): void {
  deps?.onTypewriterModeChange?.(on);
}

export function setReadingTime(show: boolean) {
  applyShowReadingTime(show);
  flushIfOpen(() => savePreference({ showReadingTime: show }));
}

export function setAutoSave(on: boolean) {
  if (wasSettingsLoadFailed()) {
    d().showToast("设置读取失败，本次已暂停自动保存");
    return;
  }
  flushIfOpen(() => savePreference({ autoSave: on }));
  d().onAutoSaveChange();
}

export function setCloudAutoSave(on: boolean) {
  if (wasSettingsLoadFailed()) {
    d().showToast("设置读取失败，本次已暂停自动保存");
    return;
  }
  flushIfOpen(() => savePreference({ cloudAutoSave: on }));
  d().onAutoSaveChange();
}

export function setCloudAutoSaveIntervalSec(sec: number) {
  const clamped = Math.min(600, Math.max(15, Math.round(sec) || 60));
  flushIfOpen(() => savePreference({ cloudAutoSaveIntervalSec: clamped }));
  d().onAutoSaveChange();
}

export function setCustomShortcut(id: CustomizableShortcutId, combo: string): void {
  const prev = d().getSettings().customShortcuts ?? {};
  const next: Record<string, string> = { ...prev };
  const def = getShortcutDef(id);
  if (def && combo === def.defaultCombo) {
    delete next[id];
  } else {
    next[id] = combo;
  }
  flushIfOpen(() => savePreference({ customShortcuts: next }));
}

export function resetCustomShortcut(id: CustomizableShortcutId): void {
  const prev = d().getSettings().customShortcuts;
  if (!prev || !(id in prev)) return;
  const next: Record<string, string> = { ...prev };
  delete next[id];
  flushIfOpen(() => savePreference({ customShortcuts: next }));
}

export function resetAllCustomShortcuts(): void {
  flushIfOpen(() => savePreference({ customShortcuts: {} }));
}

export function assetDirectoryError(raw: string): string {
  const name = raw.trim();
  // 拦截文件夹名中的路径符号与控制字符
  // oxlint-disable-next-line no-control-regex
  if (/[\\/:<>"|?*\x00-\x1f\x7f-\x9f]|\.\./.test(raw)) return t("settings.writing.assetErrChars");
  if (!name) return "";
  if (/[. ]$/.test(raw) || name.endsWith(".")) return t("settings.writing.assetErrTrailing");
  if (/\.assets$/i.test(name)) return t("settings.writing.assetErrSuffix");
  if (/^(con|nul|prn|aux|(?:com|lpt)[1-9¹²³])$/i.test(name.split(".")[0].trimEnd()))
    return t("settings.writing.assetErrReserved");
  return "";
}

let cachedAppVersion = "";

export function setCachedAppVersion(v: string): void {
  cachedAppVersion = v;
  setSettingsDialogState({ appVersion: v });
}

// ---------- 设置中心 ----------
export function switchSettingsTab(name: SettingsTab): void {
  flushReactUpdate(() => {
    setSettingsDialogState({ tab: name });
  });
}

export function closeSettingsDialog(): void {
  flushReactUpdate(() => {
    closeSettingsDialogState();
  });
}

export function syncSettingsDialog(): void {
  const settings = d().getSettings();
  syncSkinUi();
  renderSettingsThemeOptions();
  const check = evaluateCustomCssStatus(settings.customCss || "");
  const prev = dialogStore.getState().settings;
  const patch = {
    cssStatusLevel: check.level,
    cssStatusMessage: check.level === "ok" ? getDefaultCssStatus() : check.message,
    ...(prev.themeHintLevel === "ok" ? { themeHintMessage: getDefaultThemeHint() } : {}),
    appVersion: cachedAppVersion,
  };
  if (prev.open) {
    flushReactUpdate(() => setSettingsDialogState(patch));
  } else {
    setSettingsDialogState(patch);
  }
}

export async function handleLocaleChange(pref: LocalePreference): Promise<void> {
  const normalized = normalizeLocalePreference(pref);
  flushIfOpen(() => savePreference({ locale: normalized }));
  await setLocale(normalized);
  if (dialogStore.getState().settings.open) {
    flushReactUpdate(() => {
      syncSettingsDialog();
    });
  }
}

export async function openSettingsDialog(tab: SettingsTab = "appearance"): Promise<void> {
  ensureAppDialogsMounted();
  const settings = d().getSettings();
  syncSkinUi();
  renderSettingsThemeOptions();
  const check = evaluateCustomCssStatus(settings.customCss || "");
  const prevSettings = dialogStore.getState().settings;
  flushReactUpdate(() => {
    setSettingsDialogState({
      open: true,
      tab,
      cssStatusLevel: check.level,
      cssStatusMessage: check.level === "ok" ? getDefaultCssStatus() : check.message,
      ...(prevSettings.themeHintLevel === "ok" ? { themeHintMessage: getDefaultThemeHint() } : {}),
      appVersion: cachedAppVersion,
      openSeq: prevSettings.openSeq + 1,
    });
  });
  if (!cachedAppVersion) {
    cachedAppVersion = await bridge.getAppVersion();
    flushReactUpdate(() => {
      setSettingsDialogState({ appVersion: cachedAppVersion });
    });
  }
}

// ---------- 交互动作 ----------
export function handleThemeFollowSystemChange(on: boolean): void {
  if (on) {
    setThemeMode("system");
  } else {
    const tone = getSkinMeta(document.documentElement.dataset.skin || d().getSettings().skin).tone;
    setThemeMode(tone);
  }
}

export function formatSettingsFontSize(size: number): string {
  return deps ? deps.formatFontSizeLabel(size) : formatFontSizeLabel(size);
}

const FONT_SETTING_KEYS: Record<FontRole, "uiFont" | "editorFont" | "codeFont"> = {
  ui: "uiFont",
  editor: "editorFont",
  code: "codeFont",
};

export function handleFontChoice(role: FontRole, value: string): void {
  const key = FONT_SETTING_KEYS[role];
  const next = normalizeFontChoice(value);
  savePreference({ [key]: next });
  applyUserFonts({ ...d().getSettings(), [key]: next });
}

export function notifyFontListError(err: unknown): void {
  if (err instanceof FontListError) d().showToast(err.message);
  else d().showToast("没能读取本机字体列表");
}

export function handleEditorFontSizeInput(size: number): void {
  flushReactUpdate(() => d().applyEditorFontSize(size, { toast: false }));
}

export function handleEditorFontSizeStep(deltaSteps: number): void {
  flushReactUpdate(() => deps?.stepEditorFontSize?.(deltaSteps));
}

export function handleEditorFontSizeReset(): void {
  flushReactUpdate(() => d().resetEditorFontSize());
}

export function handleEditorLineHeightSelect(lh: number): void {
  flushReactUpdate(() => d().applyEditorLineHeight(lh, { toast: false }));
}

export function handleEditorWidthInput(px: number, fullWidth?: boolean): void {
  flushReactUpdate(() => d().applyEditorWidth(px, { persist: false, fullWidth }));
}

export function handleEditorWidthCommit(px: number, fullWidth?: boolean): void {
  flushReactUpdate(() => d().applyEditorWidth(px, { fullWidth }));
}

export function handleEditorWidthPreset(px: number): void {
  flushReactUpdate(() => d().applyEditorWidth(px, { fullWidth: false }));
}

export function handleEditorWidthReset(): void {
  flushReactUpdate(() => d().applyEditorWidth(d().getDefaultEditorWidth(), { fullWidth: false }));
  d().showToast("正文版心已恢复默认");
}

export function handleEditorFullWidthChange(on: boolean): void {
  flushReactUpdate(() => d().applyEditorWidth(d().getEditorWidth(), { fullWidth: on }));
  d().showToast(on ? "正文已铺满全宽" : "已恢复原来的版心");
}

export function handleCustomThemeSelect(id: string): void {
  if (id) void activateCustomTheme(id);
  else clearCustomTheme();
}

export async function handleThemeImport(): Promise<void> {
  try {
    const meta = await bridge.themesImport();
    if (!meta) return;
    await refreshCustomThemes();
    await activateCustomTheme(meta.id);
    d().showToast(`已导入主题：${meta.name}`);
  } catch (err) {
    d().showToast(`导入主题失败：${String(err)}`);
  }
}

export async function handleThemeCreateTemplate(): Promise<void> {
  try {
    const meta = await bridge.themesCreateTemplate();
    await refreshCustomThemes();
    await activateCustomTheme(meta.id);
    d().showToast(`示例主题已就绪：${meta.name}`);
  } catch (err) {
    d().showToast(`创建示例主题失败：${String(err)}`);
  }
}

export async function handleThemeExport(selectedId?: string): Promise<void> {
  const id = (selectedId || "").trim() || undefined;
  try {
    const saved = await bridge.exportThemeCss(id);
    if (saved) d().showToast(id ? "已导出当前主题 .css 文件" : "已导出主题示例模板 .css");
  } catch (err) {
    d().showToast(`导出主题失败：${String(err)}`);
  }
}

export async function handleThemeRefresh(): Promise<void> {
  await refreshCustomThemes();
  const count = getCustomThemes().length;
  d().showToast(count > 0 ? `已加载 ${count} 个自定义主题` : "暂无自定义主题");
}

export function handleImmersiveWingChange(wing: "mist" | "desk"): void {
  flushReactUpdate(() => d().setImmersiveWing(wing));
}

export function handleShowPublishChange(show: boolean): void {
  applyShowPublishButton(show);
  d().showToast(show ? "已显示顶栏「发布 / 导出」按钮" : "已隐藏顶栏「发布 / 导出」按钮");
}

export function handleRestoreSessionChange(on: boolean): void {
  flushIfOpen(() => d().onRestoreSessionChange(on));
}

export function handleAssetModeChange(mode: "per-doc" | "shared" | "image-host"): void {
  if (mode === "image-host" && !isImageHostConfigured(d().getSettings().imageHost)) {
    switchSettingsTab("image-host");
    d().showToast("请先完成并保存图床配置，再开启图床外链");
    return;
  }
  flushReactUpdate(() => {
    savePreference({ assetDirMode: mode });
  });
}

export function handleImageHostSave(config: ImageHostSettings): void {
  const normalized = normalizeImageHostSettings(config);
  const configured = isImageHostConfigured(normalized);
  const shouldDisable = !configured && d().getSettings().assetDirMode === "image-host";
  flushReactUpdate(() => {
    savePreference(
      shouldDisable
        ? { imageHost: normalized, assetDirMode: "per-doc" }
        : { imageHost: normalized },
    );
  });
  d().showToast(shouldDisable ? "图床配置不完整，已自动关闭图床外链" : "已保存图床配置");
}

export function handleAssetNameCommit(raw: string): string | null {
  const error = assetDirectoryError(raw);
  if (error) {
    d().showToast("文件夹名无效，仍使用原来的图片目录");
    return error;
  }
  const normalized = raw.trim() || "assets";
  flushReactUpdate(() => {
    savePreference({ assetDirName: normalized });
  });
  return null;
}

export function handleAutoUpdateChange(on: boolean): void {
  flushReactUpdate(() => {
    writeSettings({ autoCheckUpdate: on });
  });
  void bridge.settingsSet({ autoCheckUpdate: on });
}

export function handleCheckUpdateClick(): void {
  void checkUpdatesInline(true);
}

export async function handleAboutExportTemplate(): Promise<void> {
  try {
    const saved = await bridge.exportThemeCss();
    if (saved) d().showToast("已导出主题示例模板 .css");
  } catch (err) {
    d().showToast(`导出主题失败：${String(err)}`);
  }
}

export function handleAboutOpenRepo(): void {
  void openProjectRepo();
}

export function handleAboutShare(): void {
  void copyProjectRecommendation(d().showToast);
}

export function handleAboutOpenIssues(): void {
  void bridge.openExternal(PROJECT_ISSUES_URL);
}

/** 保持兼容的初始化入口（交互已迁入 SettingsDialog React 组件） */
export function bindSettingsDialogEvents(): void {
  ensureAppDialogsMounted();
}
