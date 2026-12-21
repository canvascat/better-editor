import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { wasSettingsLoadFailed } from "@/services/bridge";
import type { SettingsDialogState } from "@/store/dialogStore";
import { useDialogStore, useSettingsStore, useViewStore } from "@/store/useStore";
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
  handleFocusModeChange,
  handleImmersiveWingChange,
  handleRestoreSessionChange,
  handleShowPublishChange,
  handleSidebarChange,
  handleThemeCreateTemplate,
  handleThemeExport,
  handleThemeFollowSystemChange,
  handleThemeImport,
  handleThemeRefresh,
  handleTypewriterModeChange,
  setAutoSave,
  setReadingTime,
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
  { id: "writing", label: "界面与写作" },
  { id: "about", label: "更新与关于" },
];

const LINE_HEIGHT_PRESETS: { value: number; label: string }[] = [
  { value: 1.65, label: "紧凑 1.65" },
  { value: 1.82, label: "标准 1.82" },
  { value: 2.0, label: "宽松 2.0" },
];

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
          className="h-5 w-9 rounded-full bg-input transition-colors peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring/40 peer-disabled:opacity-50"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform peer-checked:translate-x-4"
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
  const focusMode = useViewStore((s) => s.focusMode);
  const typewriterMode = useViewStore((s) => s.typewriterMode);
  const sidebarOpen = useViewStore((s) => s.sidebarOpen);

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
  const focusRef = useRef<HTMLInputElement | null>(null);
  const typewriterRef = useRef<HTMLInputElement | null>(null);
  const sidebarRef = useRef<HTMLInputElement | null>(null);
  const autoSaveRef = useRef<HTMLInputElement | null>(null);
  const restoreSessionRef = useRef<HTMLInputElement | null>(null);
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
    if (focusRef.current) focusRef.current.checked = focusMode;
    if (typewriterRef.current) typewriterRef.current.checked = typewriterMode;
    if (sidebarRef.current) sidebarRef.current.checked = sidebarOpen;
    if (autoSaveRef.current) {
      autoSaveRef.current.disabled = autoSaveDisabled;
      autoSaveRef.current.checked = !autoSaveDisabled && settings.autoSave !== false;
    }
    if (restoreSessionRef.current) {
      restoreSessionRef.current.checked = settings.restoreSession === true;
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
    settings.autoSave,
    settings.restoreSession,
    settings.autoCheckUpdate,
    focusMode,
    typewriterMode,
    sidebarOpen,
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
    listen(focusRef.current, "change", () =>
      handleFocusModeChange(Boolean(focusRef.current?.checked)),
    );
    listen(typewriterRef.current, "change", () =>
      handleTypewriterModeChange(Boolean(typewriterRef.current?.checked)),
    );
    listen(sidebarRef.current, "change", () =>
      handleSidebarChange(Boolean(sidebarRef.current?.checked)),
    );
    listen(autoSaveRef.current, "change", () => setAutoSave(Boolean(autoSaveRef.current?.checked)));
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

  const lightSkins = SKINS.filter((s) => s.tone === "light");
  const darkSkins = SKINS.filter((s) => s.tone === "dark");

  return (
    <>
      <DialogHeader className="border-b border-border px-5 py-3.5 pr-12">
        <DialogTitle id="settings-title">设置中心</DialogTitle>
      </DialogHeader>

      <div className="settings-tabs" role="tablist">
        {SETTINGS_TABS.map((tab) => {
          const active = dialog.tab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              className={cn("settab", active && "active")}
              data-set={tab.id}
              role="tab"
              aria-selected={active}
              onClick={() => switchSettingsTab(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 三个面板在弹窗打开期间保持挂载，便于任意入口直接访问控件 */}
      <div className="settings-body">
        <section
          id="set-pane-appearance"
          className={cn("set-pane", dialog.tab !== "appearance" && "hidden")}
        >
          <div className="set-group">
            <h2>精选皮肤（6 套原生质感主题）</h2>
            <div className="skin-cards">
              {SKINS.map((s) => {
                const active = !settings.customThemeId && activeSkin === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={cn("skin-card", active && "active")}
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
                    <span className="skin-card-info">
                      <span className="skin-card-name">
                        {s.name} <small className="skin-card-en">{s.enName}</small>
                      </span>
                      <small>{s.desc}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="set-group">
            <h2>明暗模式与自动切换</h2>
            <SettingsToggle
              id="set-theme-follow-system"
              inputRef={followRef}
              compact
              defaultChecked={followSystem}
              title="跟随系统深浅色自动切换"
              description="开启后会随操作系统外观在下方首选浅色与深色皮肤间切换"
            />
            <div className="theme-auto-picks">
              <label className="theme-pick-field">
                <span>首选浅色皮肤</span>
                <select id="set-light-skin" ref={lightSelRef} defaultValue={lightSkin}>
                  {lightSkins.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.enName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="theme-pick-field">
                <span>首选深色皮肤</span>
                <select id="set-dark-skin" ref={darkSelRef} defaultValue={darkSkin}>
                  {darkSkins.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.enName}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="set-group">
            <h2>编辑区默认字号</h2>
            <div className="font-row">
              <input
                id="set-font-size"
                ref={fontRangeRef}
                type="range"
                min={12}
                max={28}
                step={0.5}
                defaultValue={editorFontSize}
                aria-label="编辑区字号"
              />
              <span id="set-font-size-val" className="font-val">
                {formatSettingsFontSize(editorFontSize)}
              </span>
              <button
                id="btn-font-size-reset"
                type="button"
                className="mini-btn"
                onClick={handleEditorFontSizeReset}
              >
                恢复默认字号
              </button>
            </div>
          </div>

          <div className="set-group">
            <h2>正文默认行距</h2>
            <div className="lh-presets set-lh-group" role="group" aria-label="正文默认行距">
              {LINE_HEIGHT_PRESETS.map((preset) => {
                const active = Math.abs(preset.value - editorLineHeight) < 0.005;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    className={cn("width-preset set-lh-btn", active && "active")}
                    data-set-lh={String(preset.value)}
                    onClick={() => handleEditorLineHeightSelect(preset.value)}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="set-group">
            <h2>正文版心宽度</h2>
            <div className="font-row">
              <input
                id="set-editor-width"
                ref={widthRangeRef}
                type="range"
                min={560}
                max={1600}
                step={20}
                defaultValue={editorWidth}
                disabled={editorFullWidth}
                aria-label="正文版心宽度"
              />
              <span id="set-editor-width-val" className="font-val">
                {widthLabel(editorWidth, editorFullWidth)}
              </span>
              <button
                id="btn-editor-width-reset"
                type="button"
                className="mini-btn"
                onClick={handleEditorWidthReset}
              >
                恢复默认
              </button>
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

          <div className="set-group">
            <h2>自定义 CSS 主题</h2>
            <div className="theme-row">
              <select
                id="set-theme-select"
                ref={themeSelRef}
                defaultValue={settings.customThemeId || ""}
                aria-label="已安装主题"
              >
                <option value="">不使用外部主题</option>
                {dialog.customThemes.map((theme) => (
                  <option key={theme.id} value={theme.id}>
                    {theme.name}
                  </option>
                ))}
              </select>
              <button
                id="btn-theme-import"
                type="button"
                className="mini-btn"
                onClick={() => void handleThemeImport()}
              >
                导入 .css
              </button>
              <button
                id="btn-theme-template"
                type="button"
                className="mini-btn"
                onClick={() => void handleThemeCreateTemplate()}
              >
                新建示例模板
              </button>
              <button
                id="btn-theme-open"
                type="button"
                className="mini-btn"
                onClick={() => void handleThemeExport(themeSelRef.current?.value)}
              >
                导出主题 .css
              </button>
              <button
                id="btn-theme-refresh"
                type="button"
                className="mini-btn"
                onClick={() => void handleThemeRefresh()}
              >
                刷新
              </button>
            </div>
            <p id="set-theme-hint" className={cn("muted-tip", dialog.themeHintLevel)}>
              {dialog.themeHintMessage}
            </p>
          </div>

          <div className="set-group">
            <h2>附加自定义 CSS</h2>
            <div className="css-snippets" role="group" aria-label="插入常用 CSS 代码片段">
              {CSS_SNIPPET_BUTTONS.map((btn) => (
                <button
                  key={btn.key}
                  type="button"
                  className="mini-btn css-snippet-btn"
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
                </button>
              ))}
            </div>
            <textarea
              id="set-custom-css"
              ref={customCssRef}
              className="css-editor"
              spellCheck={false}
              defaultValue={settings.customCss || ""}
              placeholder="在这里输入自定义样式，或点击上方按钮插入示例。"
            />
            <div className="set-actions">
              <p
                id="set-custom-css-status"
                className={cn("css-status muted-tip", dialog.cssStatusLevel)}
                role="status"
                aria-live="polite"
              >
                {dialog.cssStatusMessage}
              </p>
              <div className="set-actions-btns">
                <button
                  id="btn-custom-css-sample"
                  type="button"
                  className="mini-btn"
                  onClick={() => {
                    const ta = customCssRef.current;
                    if (!ta) return;
                    const next = applySampleCustomCss(ta.value);
                    if (next !== null) ta.value = next;
                  }}
                >
                  填入示例
                </button>
                <button
                  id="btn-custom-css-clear"
                  type="button"
                  className="mini-btn"
                  onClick={() => {
                    if (customCssRef.current) customCssRef.current.value = "";
                    clearCustomCss();
                  }}
                >
                  清空 CSS
                </button>
              </div>
            </div>
          </div>
        </section>

        <section
          id="set-pane-writing"
          className={cn("set-pane", dialog.tab !== "writing" && "hidden")}
        >
          <div className="set-group wing-choice">
            <span>沉浸两翼</span>
            <div className="lh-presets" role="group" aria-label="沉浸两翼">
              <button
                type="button"
                data-wing="mist"
                className={cn(wing === "mist" && "active")}
                aria-pressed={wing === "mist"}
                onClick={() => handleImmersiveWingChange("mist")}
              >
                晨雾
              </button>
              <button
                type="button"
                data-wing="desk"
                className={cn(wing === "desk" && "active")}
                aria-pressed={wing === "desk"}
                onClick={() => handleImmersiveWingChange("desk")}
              >
                书案
              </button>
            </div>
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
            id="set-focus-mode"
            inputRef={focusRef}
            defaultChecked={focusMode}
            title="专注模式"
            description="只高亮当前段落，其余内容柔化淡出，打字时工具栏自动调暗"
          />
          <SettingsToggle
            id="set-typewriter-mode"
            inputRef={typewriterRef}
            defaultChecked={typewriterMode}
            title="打字机模式"
            description="当前输入行始终保持在屏幕中央"
          />
          <SettingsToggle
            id="set-sidebar"
            inputRef={sidebarRef}
            defaultChecked={sidebarOpen}
            title="显示左侧边栏"
            description="文件树 / 大纲 / 全文件夹搜索"
          />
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
          <SettingsToggle
            id="set-restore-session"
            inputRef={restoreSessionRef}
            defaultChecked={settings.restoreSession === true}
            title="启动时恢复上次会话"
            description="记住关闭前打开的文件夹与文档标签，下次启动自动回到上次位置"
          />
          <div className="set-group">
            <h2 id="asset-dir-heading">图片保存目录</h2>
            <div className="lh-presets" role="group" aria-labelledby="asset-dir-heading">
              <button
                type="button"
                data-asset-mode="per-doc"
                className={cn(assetMode === "per-doc" && "active")}
                aria-pressed={assetMode === "per-doc"}
                onClick={() => handleAssetModeChange("per-doc")}
              >
                按文档分开
              </button>
              <button
                type="button"
                data-asset-mode="shared"
                className={cn(assetMode === "shared" && "active")}
                aria-pressed={assetMode === "shared"}
                onClick={() => handleAssetModeChange("shared")}
              >
                同目录共用
              </button>
            </div>
            <div id="set-asset-shared" className={cn(assetMode !== "shared" && "hidden")}>
              <label htmlFor="set-asset-name">共用文件夹名</label>
              <input
                id="set-asset-name"
                ref={assetNameRef}
                type="text"
                defaultValue={settings.assetDirName || "assets"}
                placeholder="assets"
                aria-describedby="set-asset-error asset-hint"
              />
              <p id="set-asset-error" ref={assetErrorRef} className="input-error" role="alert" />
            </div>
            <small id="asset-hint">仅对新插入的图片生效，不影响已有图片链接。</small>
          </div>
        </section>

        <section id="set-pane-about" className={cn("set-pane", dialog.tab !== "about" && "hidden")}>
          <SettingsToggle
            id="set-auto-update"
            inputRef={autoUpdateRef}
            defaultChecked={settings.autoCheckUpdate !== false}
            title="启动后自动静默检查更新"
            description="不会弹窗打断写作，只静默核验 GitHub Releases"
          />
          <div className="about-row">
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
          <div className="about-note">
            <strong>本地数据与主题</strong>
            <p>
              完全离线、零遥测。文档直接保存在你授权的本地文件夹中，设置、草稿、历史版本与自定义主题保存在浏览器本地存储（IndexedDB
              / localStorage），不上传到任何服务器。
            </p>
            <button
              id="btn-about-open-themes"
              type="button"
              className="mini-btn"
              onClick={() => void handleAboutExportTemplate()}
            >
              导出主题示例 .css
            </button>
          </div>
          <div className="about-note">
            <strong>开源与支持</strong>
            <p>
              Blue Editor 采用 MIT 开源协议、完全免费无广告。如果它帮你省下了写文档和读 AI
              报告的时间，欢迎去 GitHub 点一颗 Star 支持作者持续迭代，或提交想法与 Issue。
            </p>
            <div className="about-actions">
              <button
                id="btn-about-github-star"
                type="button"
                className="mini-btn"
                onClick={handleAboutOpenRepo}
              >
                <Star className="h-3.5 w-3.5" aria-hidden="true" />
                <span>去 GitHub 点颗 Star</span>
              </button>
              <button
                id="btn-about-share"
                type="button"
                className="mini-btn"
                onClick={handleAboutShare}
              >
                复制推荐给朋友
              </button>
              <button
                id="btn-about-github-issue"
                type="button"
                className="mini-btn"
                onClick={handleAboutOpenIssues}
              >
                提建议 / 反馈问题
              </button>
            </div>
          </div>
        </section>
      </div>

      <div className="modal-foot settings-foot">
        <span className="muted-tip">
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
