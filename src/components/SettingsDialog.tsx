import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { wasSettingsLoadFailed } from "@/services/bridge";
import type { SettingsDialogState } from "@/store/dialogStore";
import { useDialogStore, useSettingsStore } from "@/store/useStore";
import { SKINS, migrateSkinId, type SkinId } from "@/styles/skins";
import {
  assetDirectoryError,
  closeSettingsDialog,
  formatSettingsFontSize,
  handleAboutExportTemplate,
  handleAboutOpenIssues,
  handleAboutOpenRepo,
  handleAboutShare,
  handleAssetModeChange,
  handleAssetNameCommit,
  handleAutoUpdateChange,
  handleCheckUpdateClick,
  handleCustomThemeSelect,
  handleEditorFontSizeInput,
  handleEditorFontSizeReset,
  handleEditorFullWidthChange,
  handleEditorLineHeightSelect,
  handleEditorWidthCommit,
  handleEditorWidthInput,
  handleEditorWidthReset,
  handleImmersiveWingChange,
  handleLaunchImmersiveChange,
  handleRestoreSessionChange,
  handleShowPublishChange,
  handleThemeCreateTemplate,
  handleThemeExport,
  handleThemeFollowSystemChange,
  handleThemeImport,
  handleThemeRefresh,
  setAutoSave,
  setReadingTime,
  setSoftLineBreaks,
  switchSettingsTab,
} from "@/ui/settingsDialog";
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
import { fmtVer } from "@/ui/updateDialog";

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "appearance", label: "外观与主题" },
  { id: "writing", label: "写作与文件" },
  { id: "about", label: "更新与关于" },
];

const LINE_HEIGHT_PRESETS: { value: number; label: string }[] = [
  { value: 1.65, label: "紧凑 1.65" },
  { value: 1.82, label: "标准 1.82" },
  { value: 2.0, label: "宽松 2.0" },
];

const SET_PANE_CLASS = "set-pane flex flex-col gap-3.5";
const SET_SECTION_CLASS = "set-section flex flex-col gap-2.5";
const SET_SECTION_TITLE_CLASS =
  "set-section-title mx-1 mt-0.5 text-[12.5px] font-semibold tracking-[0.04em] text-[var(--ui-text2)]";
const SET_GROUP_CLASS =
  "set-group rounded-[var(--ui-radius-lg)] bg-[var(--ui-card)] p-3.5 [box-shadow:var(--ui-raised)] [&_h2]:m-0 [&_h2]:mb-2 [&_h2]:text-[12.5px] [&_h2]:font-semibold [&_h2]:text-[var(--ui-text2)]";
const SET_FOLD_GROUP_CLASS =
  "set-group rounded-[var(--ui-radius-lg)] bg-[var(--ui-panel)] p-3.5 shadow-none [&_h2]:m-0 [&_h2]:mb-2 [&_h2]:text-[12.5px] [&_h2]:font-semibold [&_h2]:text-[var(--ui-text2)]";
const FONT_VAL_CLASS =
  "font-val min-w-14 text-right text-[12.5px] text-[var(--ui-text)] tabular-nums";
const MUTED_TIP_CLASS = "muted-tip m-0 text-xs leading-[1.6] text-[var(--ui-text2)]";
const STATUS_LEVEL_CLASS =
  "[&.ok]:text-[var(--ui-muted)] [&.warn]:text-[var(--ui-warn)] [&.error]:font-medium [&.error]:text-[var(--ui-danger)]";

const CSS_SNIPPET_BUTTONS: { key: string; label: string }[] = [
  { key: "accent", label: "+ 改强调色" },
  { key: "line-height", label: "+ 改行距字距" },
  { key: "bg", label: "+ 改画布底色" },
  { key: "minimal-chrome", label: "+ 隐藏顶栏多余按钮" },
];

const WIDTH_LABELS: Record<number, string> = {
  680: "紧凑",
  780: "适中",
  1080: "宽敞",
};

function widthLabel(width: number, fullWidth: boolean): string {
  if (fullWidth) return "全宽";
  return WIDTH_LABELS[width] ?? "自定义";
}

// 视觉与 shadcn Switch 一致，同时保留真实 checkbox 以兼容 .checked / .disabled / 原生 change 事件
function SettingsToggle({
  id,
  inputRef,
  title,
  description,
  descriptionId,
  compact = false,
  defaultChecked,
  disabled,
}: {
  id: string;
  inputRef: RefObject<HTMLInputElement | null>;
  title: string;
  description?: string;
  descriptionId?: string;
  compact?: boolean;
  defaultChecked?: boolean;
  disabled?: boolean;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-border bg-card px-3.5 transition-colors hover:bg-accent/40",
        compact ? "py-2.5" : "py-3",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <strong className="text-[13px] font-medium text-foreground">{title}</strong>
        {description && (
          <small id={descriptionId} className="text-[12px] leading-snug text-muted-foreground">
            {description}
          </small>
        )}
      </span>
      <span className="relative inline-flex shrink-0 items-center">
        <input
          id={id}
          ref={inputRef}
          type="checkbox"
          defaultChecked={defaultChecked}
          disabled={disabled}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="h-5 w-9 rounded-full border border-border bg-secondary transition-colors peer-checked:border-primary peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring/40 peer-disabled:opacity-50"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0.5 h-4 w-4 rounded-full bg-card shadow-xs transition-transform peer-checked:translate-x-4"
        />
      </span>
    </label>
  );
}

// 独立于 Dialog 外壳挂载，确保 Radix Portal 渲染完成后再执行 useLayoutEffect 绑定原生 ref 与事件
function SettingsDialogBody({ dialog }: { dialog: SettingsDialogState }) {
  const settings = useSettingsStore((s) => s.settings);
  const editorFontSize = useSettingsStore((s) => s.editorFontSize);
  const editorLineHeight = useSettingsStore((s) => s.editorLineHeight);
  const editorWidth = useSettingsStore((s) => s.editorWidth);
  const editorFullWidth = useSettingsStore((s) => s.editorFullWidth);

  const activeSkin: SkinId = migrateSkinId(document.documentElement.dataset.skin || settings.skin);
  const lightSkin = normalizeLightSkin(settings.lightSkin);
  const darkSkin = normalizeDarkSkin(settings.darkSkin);
  const followSystem = settings.themeMode === "system";
  const wing = settings.immersiveWing === "desk" ? "desk" : "mist";
  const assetMode = settings.assetDirMode ?? "per-doc";
  const autoSaveDisabled = wasSettingsLoadFailed();

  const followRef = useRef<HTMLInputElement | null>(null);
  const lightSelRef = useRef<HTMLSelectElement | null>(null);
  const darkSelRef = useRef<HTMLSelectElement | null>(null);
  const fontRangeRef = useRef<HTMLInputElement | null>(null);
  const widthRangeRef = useRef<HTMLInputElement | null>(null);
  const fullWidthRef = useRef<HTMLInputElement | null>(null);
  const themeSelRef = useRef<HTMLSelectElement | null>(null);
  const customCssRef = useRef<HTMLTextAreaElement | null>(null);
  const showPublishRef = useRef<HTMLInputElement | null>(null);
  const showReadingRef = useRef<HTMLInputElement | null>(null);
  const softBreaksRef = useRef<HTMLInputElement | null>(null);
  const autoSaveRef = useRef<HTMLInputElement | null>(null);
  const restoreSessionRef = useRef<HTMLInputElement | null>(null);
  const launchImmersiveRef = useRef<HTMLInputElement | null>(null);
  const assetNameRef = useRef<HTMLInputElement | null>(null);
  const assetErrorRef = useRef<HTMLParagraphElement | null>(null);
  const autoUpdateRef = useRef<HTMLInputElement | null>(null);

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

  // 同步非受控表单项属性（兼容外部 store 更新与 jsdom 直接读写 .value/.checked）
  useLayoutEffect(() => {
    if (followRef.current) followRef.current.checked = followSystem;
    if (lightSelRef.current) lightSelRef.current.value = lightSkin;
    if (darkSelRef.current) darkSelRef.current.value = darkSkin;
    if (fontRangeRef.current) fontRangeRef.current.value = String(editorFontSize);
    if (widthRangeRef.current) {
      widthRangeRef.current.value = String(editorWidth);
      widthRangeRef.current.disabled = editorFullWidth;
    }
    if (fullWidthRef.current) fullWidthRef.current.checked = editorFullWidth;
    if (themeSelRef.current) themeSelRef.current.value = settings.customThemeId || "";
    if (showPublishRef.current)
      showPublishRef.current.checked = settings.showPublishButton !== false;
    if (showReadingRef.current) showReadingRef.current.checked = settings.showReadingTime !== false;
    if (softBreaksRef.current) softBreaksRef.current.checked = settings.softLineBreaks !== false;
    if (autoSaveRef.current) {
      autoSaveRef.current.disabled = autoSaveDisabled;
      autoSaveRef.current.checked = !autoSaveDisabled && settings.autoSave !== false;
    }
    if (restoreSessionRef.current) {
      restoreSessionRef.current.checked = settings.restoreSession === true;
    }
    if (launchImmersiveRef.current) {
      launchImmersiveRef.current.checked = settings.launchImmersive === true;
    }
    if (autoUpdateRef.current) {
      autoUpdateRef.current.checked = settings.autoCheckUpdate !== false;
    }
  }, [
    followSystem,
    lightSkin,
    darkSkin,
    editorFontSize,
    editorWidth,
    editorFullWidth,
    settings.customThemeId,
    settings.showPublishButton,
    settings.showReadingTime,
    settings.softLineBreaks,
    settings.autoSave,
    settings.restoreSession,
    settings.launchImmersive,
    settings.autoCheckUpdate,
    autoSaveDisabled,
    dialog.customThemes,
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
    listen(lightSelRef.current, "change", () => {
      if (lightSelRef.current) setPreferredSkin("light", lightSelRef.current.value);
    });
    listen(darkSelRef.current, "change", () => {
      if (darkSelRef.current) setPreferredSkin("dark", darkSelRef.current.value);
    });
    listen(fontRangeRef.current, "input", () => {
      if (fontRangeRef.current) handleEditorFontSizeInput(Number(fontRangeRef.current.value));
    });
    listen(widthRangeRef.current, "input", () => {
      if (widthRangeRef.current) handleEditorWidthInput(Number(widthRangeRef.current.value));
    });
    listen(widthRangeRef.current, "change", () => {
      if (widthRangeRef.current) handleEditorWidthCommit(Number(widthRangeRef.current.value));
    });
    listen(fullWidthRef.current, "change", () =>
      handleEditorFullWidthChange(Boolean(fullWidthRef.current?.checked)),
    );
    listen(themeSelRef.current, "change", () => {
      if (themeSelRef.current) handleCustomThemeSelect(themeSelRef.current.value);
    });
    listen(customCssRef.current, "input", () => {
      if (customCssRef.current) scheduleCustomCssInput(customCssRef.current.value);
    });
    listen(showPublishRef.current, "change", () =>
      handleShowPublishChange(Boolean(showPublishRef.current?.checked)),
    );
    listen(showReadingRef.current, "change", () =>
      setReadingTime(Boolean(showReadingRef.current?.checked)),
    );
    listen(softBreaksRef.current, "change", () =>
      setSoftLineBreaks(Boolean(softBreaksRef.current?.checked)),
    );
    listen(autoSaveRef.current, "change", () => setAutoSave(Boolean(autoSaveRef.current?.checked)));
    listen(restoreSessionRef.current, "change", () =>
      handleRestoreSessionChange(Boolean(restoreSessionRef.current?.checked)),
    );
    listen(launchImmersiveRef.current, "change", () =>
      handleLaunchImmersiveChange(Boolean(launchImmersiveRef.current?.checked)),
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

  const lightSkins = SKINS.filter((s) => s.tone === "light");
  const darkSkins = SKINS.filter((s) => s.tone === "dark");

  return (
    <>
      <DialogHeader className="border-b border-border px-5 py-3.5 pr-12">
        <DialogTitle id="settings-title">设置中心</DialogTitle>
      </DialogHeader>

      <Tabs
        value={dialog.tab}
        onValueChange={(value) => switchSettingsTab(value as SettingsTab)}
        className="px-5 pt-3"
      >
        <TabsList className="w-fit overflow-x-auto">
          {SETTINGS_TABS.map((tab) => {
            const active = dialog.tab === tab.id;
            return (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                data-set={tab.id}
                className={cn("settab", active && "active")}
                onClick={() => switchSettingsTab(tab.id)}
              >
                {tab.label}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      {/* 三个面板在弹窗打开期间保持挂载，便于任意入口直接访问控件 */}
      <div className="settings-body min-h-0 flex-1 overflow-y-auto bg-[var(--ui-panel)] px-[18px] py-4">
        <section
          id="set-pane-appearance"
          className={cn(SET_PANE_CLASS, dialog.tab !== "appearance" && "hidden")}
        >
          <section className={SET_SECTION_CLASS} aria-labelledby="set-sec-skin">
            <h3 id="set-sec-skin" className={SET_SECTION_TITLE_CLASS}>
              皮肤与明暗
            </h3>
            <div className={SET_GROUP_CLASS}>
              <h2>精选皮肤（6 套原生质感主题）</h2>
              <div className="skin-cards grid grid-cols-3 gap-2.5">
                {SKINS.map((s) => {
                  const active = !settings.customThemeId && activeSkin === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={cn(
                        "skin-card group flex cursor-pointer flex-col gap-0.5 rounded-[var(--ui-radius-md)] border border-[var(--ui-border)] bg-[var(--ui-card)] px-[9px] pt-2 pb-[9px] text-left text-[var(--ui-text)] transition-[border-color,background-color,box-shadow,scale] duration-150 hover:border-[var(--ui-border2)] hover:bg-[var(--ui-hover)] hover:[box-shadow:var(--ui-raised)]",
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

            <div className={SET_GROUP_CLASS}>
              <h2>明暗模式与自动切换</h2>
              <SettingsToggle
                id="set-theme-follow-system"
                inputRef={followRef}
                compact
                defaultChecked={followSystem}
                title="跟随系统深浅色自动切换"
                description="开启后会随操作系统外观在下方首选浅色与深色皮肤间切换"
              />
              <div className="theme-auto-picks mt-2 grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-light-skin" className="text-muted-foreground">
                    首选浅色皮肤
                  </Label>
                  <NativeSelect
                    id="set-light-skin"
                    ref={lightSelRef}
                    defaultValue={lightSkin}
                    wrapperClassName="w-full"
                  >
                    {lightSkins.map((s) => (
                      <NativeSelectOption key={s.id} value={s.id}>
                        {s.name} · {s.enName}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="set-dark-skin" className="text-muted-foreground">
                    首选深色皮肤
                  </Label>
                  <NativeSelect
                    id="set-dark-skin"
                    ref={darkSelRef}
                    defaultValue={darkSkin}
                    wrapperClassName="w-full"
                  >
                    {darkSkins.map((s) => (
                      <NativeSelectOption key={s.id} value={s.id}>
                        {s.name} · {s.enName}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              </div>
            </div>

            <div className={SET_GROUP_CLASS}>
              <h2>编辑区默认字号</h2>
              <div className="font-row flex items-center gap-2.5">
                <Slider
                  id="set-font-size"
                  ref={fontRangeRef}
                  min={12}
                  max={28}
                  step={0.5}
                  defaultValue={editorFontSize}
                  className="min-w-0 flex-1"
                  aria-label="编辑区字号"
                />
                <span id="set-font-size-val" className={FONT_VAL_CLASS}>
                  {formatSettingsFontSize(editorFontSize)}
                </span>
                <Button
                  id="btn-font-size-reset"
                  variant="outline"
                  size="sm"
                  onClick={handleEditorFontSizeReset}
                >
                  恢复默认字号
                </Button>
              </div>
            </div>

            <div className={SET_GROUP_CLASS}>
              <h2>正文默认行距</h2>
              <ToggleGroup aria-label="正文默认行距" className="w-fit">
                {LINE_HEIGHT_PRESETS.map((preset) => {
                  const active = Math.abs(preset.value - editorLineHeight) < 0.005;
                  return (
                    <ToggleGroupItem
                      key={preset.value}
                      data-set-lh={String(preset.value)}
                      active={active}
                      onClick={() => handleEditorLineHeightSelect(preset.value)}
                    >
                      {preset.label}
                    </ToggleGroupItem>
                  );
                })}
              </ToggleGroup>
            </div>

            <div className={SET_GROUP_CLASS}>
              <h2>正文版心宽度</h2>
              <div className="font-row flex items-center gap-2.5">
                <Slider
                  id="set-editor-width"
                  ref={widthRangeRef}
                  min={560}
                  max={1600}
                  step={20}
                  defaultValue={editorWidth}
                  disabled={editorFullWidth}
                  className="min-w-0 flex-1"
                  aria-label="正文版心宽度"
                />
                <span id="set-editor-width-val" className={FONT_VAL_CLASS}>
                  {widthLabel(editorWidth, editorFullWidth)}
                </span>
                <Button
                  id="btn-editor-width-reset"
                  variant="outline"
                  size="sm"
                  onClick={handleEditorWidthReset}
                >
                  恢复默认
                </Button>
              </div>
              <SettingsToggle
                id="set-editor-full-width"
                inputRef={fullWidthRef}
                compact
                defaultChecked={editorFullWidth}
                title="铺满全宽"
                description="看宽表格或大屏阅读时推荐"
              />
            </div>

            <details className="set-fold group rounded-[var(--ui-radius-lg)] border border-[var(--ui-border)] bg-[var(--ui-card)] [box-shadow:var(--ui-raised)]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2.5 rounded-[var(--ui-radius-lg)] px-3.5 py-[13px] text-[12.5px] font-semibold tracking-[0.02em] text-[var(--ui-text2)] select-none hover:text-[var(--ui-text)] focus-visible:outline-none focus-visible:[box-shadow:var(--focus-ring)] [&::-webkit-details-marker]:hidden after:mr-0.5 after:size-[7px] after:flex-none after:-rotate-45 after:border-r-[1.5px] after:border-b-[1.5px] after:border-current after:opacity-[0.72] after:transition-transform after:duration-150 after:content-[''] group-open:after:rotate-45">
                高级：自定义 CSS 主题与样式
              </summary>
              <div className="set-fold-body flex flex-col gap-2.5 px-2.5 pb-2.5">
                <div className={SET_FOLD_GROUP_CLASS}>
                  <h2>自定义 CSS 主题</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <NativeSelect
                      id="set-theme-select"
                      ref={themeSelRef}
                      defaultValue={settings.customThemeId || ""}
                      aria-label="已安装主题"
                      wrapperClassName="min-w-[160px]"
                    >
                      <NativeSelectOption value="">不使用外部主题</NativeSelectOption>
                      {dialog.customThemes.map((theme) => (
                        <NativeSelectOption key={theme.id} value={theme.id}>
                          {theme.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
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
                      onClick={() => void handleThemeExport(themeSelRef.current?.value)}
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
                    className={cn(MUTED_TIP_CLASS, STATUS_LEVEL_CLASS, dialog.themeHintLevel)}
                  >
                    {dialog.themeHintMessage}
                  </p>
                </div>

                <div className={SET_FOLD_GROUP_CLASS}>
                  <h2>附加自定义 CSS</h2>
                  <div
                    className="flex flex-wrap gap-1.5"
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
                  <div className="set-actions mt-2 flex items-center justify-between gap-2.5">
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
          className={cn(SET_PANE_CLASS, dialog.tab !== "writing" && "hidden")}
        >
          <section className={SET_SECTION_CLASS} aria-labelledby="set-sec-writing-env">
            <h3 id="set-sec-writing-env" className={SET_SECTION_TITLE_CLASS}>
              编辑与阅读
            </h3>
            <div className={cn(SET_GROUP_CLASS, "wing-choice flex items-center gap-3")}>
              <span>沉浸两翼</span>
              <ToggleGroup aria-label="沉浸两翼" className="w-fit">
                <ToggleGroupItem
                  data-wing="mist"
                  active={wing === "mist"}
                  onClick={() => handleImmersiveWingChange("mist")}
                >
                  晨雾
                </ToggleGroupItem>
                <ToggleGroupItem
                  data-wing="desk"
                  active={wing === "desk"}
                  onClick={() => handleImmersiveWingChange("desk")}
                >
                  书案
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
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
              id="set-soft-line-breaks"
              inputRef={softBreaksRef}
              defaultChecked={settings.softLineBreaks !== false}
              title="单回车直接换行"
              description="和 Typora 一样，段落里按一次回车就换行显示。关闭后按标准 Markdown 合并成一段。富文本里按 Shift+Enter 始终换行。"
            />
            <p className="set-note mx-1 mt-0.5 text-[11.5px] leading-[1.6] text-[var(--ui-muted)]">
              专注模式、打字机模式与侧栏可在状态栏「写作偏好」或顶栏随时切换。
            </p>
          </section>

          <section className={SET_SECTION_CLASS} aria-labelledby="set-sec-startup">
            <h3 id="set-sec-startup" className={SET_SECTION_TITLE_CLASS}>
              启动与关闭
            </h3>
            <SettingsToggle
              id="set-launch-immersive"
              inputRef={launchImmersiveRef}
              defaultChecked={settings.launchImmersive === true}
              title="启动时默认进入沉浸模式"
              description="打开应用后直接隐藏顶栏、底栏与侧栏，按 F11 可随时退出沉浸"
            />
            <SettingsToggle
              id="set-restore-session"
              inputRef={restoreSessionRef}
              defaultChecked={settings.restoreSession === true}
              title="启动时恢复上次会话"
              description="记住关闭前打开的文件夹与文档标签，下次启动自动回到上次位置"
            />
          </section>

          <section className={SET_SECTION_CLASS} aria-labelledby="set-sec-files">
            <h3 id="set-sec-files" className={SET_SECTION_TITLE_CLASS}>
              文件与图片
            </h3>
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
          </section>
          <div className={SET_GROUP_CLASS}>
            <h2 id="asset-dir-heading">图片保存目录</h2>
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
            </ToggleGroup>
            <div
              id="set-asset-shared"
              className={cn(
                "mt-2.5 flex flex-col gap-1.5 text-[var(--ui-text2)]",
                assetMode !== "shared" && "hidden",
              )}
            >
              <Label htmlFor="set-asset-name" className="text-muted-foreground">
                共用文件夹名
              </Label>
              <Input
                id="set-asset-name"
                ref={assetNameRef}
                type="text"
                defaultValue={settings.assetDirName || "assets"}
                placeholder="assets"
                aria-describedby="set-asset-error asset-hint"
                className="max-w-xs"
              />
              <p
                id="set-asset-error"
                ref={assetErrorRef}
                className="input-error m-0 min-h-4 text-xs text-[var(--ui-danger)] empty:hidden"
                role="alert"
              />
            </div>
            <small id="asset-hint" className="mt-2.5 block text-[var(--ui-text2)]">
              仅对新插入的图片生效，不影响已有图片链接。
            </small>
          </div>
        </section>

        <section
          id="set-pane-about"
          className={cn(SET_PANE_CLASS, dialog.tab !== "about" && "hidden")}
        >
          <SettingsToggle
            id="set-auto-update"
            inputRef={autoUpdateRef}
            defaultChecked={settings.autoCheckUpdate !== false}
            title="启动后自动静默检查更新"
            description="不会弹窗打断写作，只静默核验 GitHub Releases"
          />
          <div className="about-row flex items-center justify-between gap-2.5 rounded-[var(--ui-radius-md)] border border-[var(--ui-border)] bg-[var(--ui-card)] px-3 py-[11px] text-[12.5px] text-[var(--ui-text2)] [box-shadow:var(--ui-raised)] [&_strong]:text-[var(--ui-text)] [&_strong]:tabular-nums">
            <span>
              当前版本{" "}
              <strong id="set-version">
                {dialog.appVersion ? fmtVer(dialog.appVersion) : "—"}
              </strong>
            </span>
            <Button
              id="btn-check-update"
              variant="outline"
              size="sm"
              onClick={handleCheckUpdateClick}
            >
              立即检查更新
            </Button>
          </div>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-[13px]">本地数据与主题</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs leading-relaxed text-muted-foreground">
              <p>
                完全离线、零遥测。文档直接保存在你授权的本地文件夹中，设置、草稿、历史版本与自定义主题保存在浏览器本地存储（IndexedDB
                / localStorage），不上传到任何服务器。
              </p>
              <Button
                id="btn-about-open-themes"
                variant="outline"
                size="sm"
                onClick={() => void handleAboutExportTemplate()}
              >
                导出主题示例 .css
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-[13px]">开源与支持</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs leading-relaxed text-muted-foreground">
              <p>
                Blue Editor 采用 MIT 开源协议、完全免费无广告。如果它帮你省下了写文档和读 AI
                报告的时间，欢迎去 GitHub 点一颗 Star 支持作者持续迭代，或提交想法与 Issue。
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  id="btn-about-github-star"
                  variant="outline"
                  size="sm"
                  onClick={handleAboutOpenRepo}
                >
                  <Star className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>去 GitHub 点颗 Star</span>
                </Button>
                <Button id="btn-about-share" variant="outline" size="sm" onClick={handleAboutShare}>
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
              </div>
            </CardContent>
          </Card>
        </section>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border bg-secondary/40 px-5 py-3">
        <span className={MUTED_TIP_CLASS}>
          设置即时保存 · 随时 Ctrl+, 打开 · CSS 写坏可按 Ctrl+Alt+Shift+0 急救
        </span>
        <Button variant="outline" size="sm" onClick={closeSettingsDialog}>
          完成
        </Button>
      </div>
    </>
  );
}

export function SettingsDialog() {
  const settingsDialog = useDialogStore((s) => s.settings);

  return (
    <Dialog
      open={settingsDialog.open}
      onOpenChange={(open) => {
        if (!open) closeSettingsDialog();
      }}
    >
      <DialogContent
        id="settings-dialog"
        aria-labelledby="settings-title"
        aria-describedby={undefined}
        className="flex h-[min(86vh,760px)] w-[min(920px,95vw)] max-w-[920px] flex-col gap-0 overflow-hidden p-0"
      >
        <SettingsDialogBody dialog={settingsDialog} />
      </DialogContent>
    </Dialog>
  );
}
