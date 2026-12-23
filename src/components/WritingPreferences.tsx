import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { useSettingsStore, useViewStore } from "@/store/useStore";
import {
  formatSettingsFontSize,
  handleEditorFontSizeInput,
  handleEditorFontSizeReset,
  handleEditorFontSizeStep,
  handleEditorFullWidthChange,
  handleEditorLineHeightSelect,
  handleEditorWidthCommit,
  handleEditorWidthInput,
  handleEditorWidthPreset,
  handleEditorWidthReset,
  handleFocusModeChange,
  handleImmersiveWingChange,
  handleTypewriterModeChange,
  setSoftLineBreaks,
} from "@/ui/settingsDialog";
import {
  SettingsGroupCard,
  SettingsRow,
  SettingsSwitchRow,
  SettingsToggle,
} from "./SettingsPrimitives";

export type PreferencesSurface = "dialog" | "popover";

const LINE_HEIGHT_PRESETS: { value: number; dialogLabel: string; popoverLabel: string }[] = [
  { value: 1.65, dialogLabel: "紧凑 1.65", popoverLabel: "紧凑" },
  { value: 1.82, dialogLabel: "标准 1.82", popoverLabel: "标准" },
  { value: 2.0, dialogLabel: "宽松 2.0", popoverLabel: "宽松" },
];

const WIDTH_PRESETS: { value: number; label: string }[] = [
  { value: 680, label: "紧凑" },
  { value: 780, label: "适中" },
  { value: 1080, label: "宽敞" },
];

function widthLabel(width: number, fullWidth: boolean): string {
  if (fullWidth) return "全宽";
  return WIDTH_PRESETS.find((p) => p.value === width)?.label ?? "自定义";
}

const FONT_VAL_CLASS =
  "font-val min-w-10 text-right text-[12px] text-[var(--ui-text2)] tabular-nums";

const STEP_BTN_CLASS = "step-btn h-7 w-8 px-0 text-[12px] font-semibold";

export function WritingModePreferences({
  surface,
  title,
  titleId,
  extraRows,
}: {
  surface: PreferencesSurface;
  title?: string;
  titleId?: string;
  extraRows?: ReactNode;
}) {
  const focusMode = useViewStore((s) => s.focusMode);
  const typewriterMode = useViewStore((s) => s.typewriterMode);
  const softLineBreaks = useSettingsStore((s) => s.settings.softLineBreaks !== false);
  const wing = useSettingsStore((s) => (s.settings.immersiveWing === "desk" ? "desk" : "mist"));

  const isDialog = surface === "dialog";
  const focusRef = useRef<HTMLInputElement | null>(null);
  const typewriterRef = useRef<HTMLInputElement | null>(null);
  const softBreaksRef = useRef<HTMLInputElement | null>(null);

  useLayoutEffect(() => {
    if (!isDialog) return;
    if (focusRef.current) focusRef.current.checked = focusMode;
    if (typewriterRef.current) typewriterRef.current.checked = typewriterMode;
    if (softBreaksRef.current) softBreaksRef.current.checked = softLineBreaks;
  }, [isDialog, focusMode, typewriterMode, softLineBreaks]);

  useLayoutEffect(() => {
    if (!isDialog) return;
    const cleanups: Array<() => void> = [];
    const listen = (el: HTMLInputElement | null, handler: (checked: boolean) => void) => {
      if (!el) return;
      const listener = () => handler(el.checked);
      el.addEventListener("change", listener);
      cleanups.push(() => el.removeEventListener("change", listener));
    };
    listen(focusRef.current, handleFocusModeChange);
    listen(typewriterRef.current, handleTypewriterModeChange);
    listen(softBreaksRef.current, setSoftLineBreaks);
    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [isDialog]);

  return (
    <SettingsGroupCard title={title} titleId={titleId} compact={!isDialog}>
      {isDialog ? (
        <>
          <SettingsToggle
            id="set-focus-mode"
            inputRef={focusRef}
            defaultChecked={focusMode}
            title="专注模式"
            description="淡化当前段落以外的文字"
          />
          <SettingsToggle
            id="set-typewriter-mode"
            inputRef={typewriterRef}
            defaultChecked={typewriterMode}
            title="打字机模式"
            description="让输入行保持在屏幕中央"
          />
          <SettingsToggle
            id="set-soft-line-breaks"
            inputRef={softBreaksRef}
            defaultChecked={softLineBreaks}
            title="单回车直接换行"
            description="和 Typora 一样，段落里按一次回车就换行显示。关闭后按标准 Markdown 合并成一段。富文本里按 Shift+Enter 始终换行。"
          />
        </>
      ) : (
        <>
          <SettingsSwitchRow
            id="btn-focus"
            title="专注模式"
            description="淡化当前段落以外的文字"
            checked={focusMode}
            onCheckedChange={handleFocusModeChange}
          />
          <SettingsSwitchRow
            id="btn-typewriter"
            title="打字机模式"
            description="让输入行保持在屏幕中央"
            checked={typewriterMode}
            onCheckedChange={handleTypewriterModeChange}
          />
          <SettingsSwitchRow
            id="btn-soft-line-breaks"
            title="单回车直接换行"
            description="按原文逐行显示"
            checked={softLineBreaks}
            onCheckedChange={setSoftLineBreaks}
          />
        </>
      )}

      <SettingsRow title="沉浸两翼" compact={!isDialog} className="wing-choice">
        <ToggleGroup aria-label="沉浸两翼" className="w-fit">
          <ToggleGroupItem
            data-wing="mist"
            active={wing === "mist"}
            aria-pressed={wing === "mist"}
            onClick={() => handleImmersiveWingChange("mist")}
          >
            晨雾
          </ToggleGroupItem>
          <ToggleGroupItem
            data-wing="desk"
            active={wing === "desk"}
            aria-pressed={wing === "desk"}
            onClick={() => handleImmersiveWingChange("desk")}
          >
            书案
          </ToggleGroupItem>
        </ToggleGroup>
      </SettingsRow>

      {extraRows}
    </SettingsGroupCard>
  );
}

export function TypographyPreferences({
  surface,
  title,
  titleId,
}: {
  surface: PreferencesSurface;
  title?: string;
  titleId?: string;
}) {
  const editorFontSize = useSettingsStore((s) => s.editorFontSize);
  const editorLineHeight = useSettingsStore((s) => s.editorLineHeight);
  const editorWidth = useSettingsStore((s) => s.editorWidth);
  const editorFullWidth = useSettingsStore((s) => s.editorFullWidth);

  const isDialog = surface === "dialog";
  const fontRangeRef = useRef<HTMLInputElement | null>(null);
  const widthRangeRef = useRef<HTMLInputElement | null>(null);
  const fullWidthRef = useRef<HTMLInputElement | null>(null);

  useLayoutEffect(() => {
    if (fontRangeRef.current) fontRangeRef.current.value = String(editorFontSize);
    if (widthRangeRef.current) {
      widthRangeRef.current.value = String(editorWidth);
      widthRangeRef.current.disabled = isDialog ? editorFullWidth : false;
    }
    if (fullWidthRef.current) fullWidthRef.current.checked = editorFullWidth;
  }, [isDialog, editorFontSize, editorWidth, editorFullWidth]);

  useLayoutEffect(() => {
    const cleanups: Array<() => void> = [];
    const listen = <T extends HTMLElement>(el: T | null, event: string, handler: () => void) => {
      if (!el) return;
      el.addEventListener(event, handler);
      cleanups.push(() => el.removeEventListener(event, handler));
    };

    listen(fontRangeRef.current, "input", () => {
      if (fontRangeRef.current) handleEditorFontSizeInput(Number(fontRangeRef.current.value));
    });
    listen(widthRangeRef.current, "input", () => {
      if (!widthRangeRef.current) return;
      const next = Number(widthRangeRef.current.value);
      if (isDialog) handleEditorWidthInput(next);
      else handleEditorWidthInput(next, false);
    });
    listen(widthRangeRef.current, "change", () => {
      if (!widthRangeRef.current) return;
      const next = Number(widthRangeRef.current.value);
      if (isDialog) handleEditorWidthCommit(next);
      else handleEditorWidthCommit(next, false);
    });
    listen(fullWidthRef.current, "change", () => {
      if (fullWidthRef.current) handleEditorFullWidthChange(fullWidthRef.current.checked);
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [isDialog]);

  const widthText = widthLabel(editorWidth, editorFullWidth);
  const fontText = formatSettingsFontSize(editorFontSize);

  return (
    <SettingsGroupCard title={title} titleId={titleId} compact={!isDialog}>
      {isDialog ? (
        <SettingsRow title="编辑区默认字号" htmlFor="set-font-size">
          <div className="font-row flex items-center gap-2.5">
            <Slider
              id="set-font-size"
              ref={fontRangeRef}
              min={12}
              max={28}
              step={0.5}
              defaultValue={editorFontSize}
              className="w-[136px] max-sm:w-[110px]"
              aria-label="编辑区字号"
            />
            <span id="set-font-size-val" className={FONT_VAL_CLASS}>
              {fontText}
            </span>
            <Button
              id="btn-font-size-reset"
              variant="outline"
              size="sm"
              onClick={handleEditorFontSizeReset}
            >
              恢复默认
            </Button>
          </div>
        </SettingsRow>
      ) : (
        <SettingsRow title="正文字号" compact>
          <div className="font-stepper flex items-center gap-1.5">
            <Button
              id="pop-font-dec"
              variant="outline"
              size="sm"
              className={STEP_BTN_CLASS}
              title="减小字号 (Ctrl+-)"
              aria-label="减小字号"
              onClick={() => handleEditorFontSizeStep(-1)}
            >
              A-
            </Button>
            <span
              id="pop-font-val"
              className="font-val min-w-10 text-center text-[12px] font-medium text-[var(--ui-text)] tabular-nums"
            >
              {fontText}
            </span>
            <Button
              id="pop-font-inc"
              variant="outline"
              size="sm"
              className={STEP_BTN_CLASS}
              title="增大字号 (Ctrl+=)"
              aria-label="增大字号"
              onClick={() => handleEditorFontSizeStep(1)}
            >
              A+
            </Button>
            <Button
              id="pop-font-reset"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-[11.5px]"
              title="恢复默认字号"
              onClick={handleEditorFontSizeReset}
            >
              重置
            </Button>
          </div>
        </SettingsRow>
      )}

      <SettingsRow title={isDialog ? "正文默认行距" : "正文行距"} compact={!isDialog}>
        <ToggleGroup aria-label={isDialog ? "正文默认行距" : "正文行距预设"} className="w-fit">
          {LINE_HEIGHT_PRESETS.map((preset) => {
            const active = Math.abs(preset.value - editorLineHeight) < 0.005;
            return (
              <ToggleGroupItem
                key={preset.value}
                className={cn(!isDialog && "width-preset lh-preset")}
                data-set-lh={isDialog ? String(preset.value) : undefined}
                data-line-height={
                  isDialog ? undefined : preset.value.toFixed(preset.value === 2 ? 1 : 2)
                }
                active={active}
                onClick={() => handleEditorLineHeightSelect(preset.value)}
              >
                {isDialog ? preset.dialogLabel : preset.popoverLabel}
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
      </SettingsRow>

      <SettingsRow
        title={isDialog ? "正文版心宽度" : "正文版心"}
        htmlFor={isDialog ? "set-editor-width" : "pop-editor-width"}
        compact={!isDialog}
        stacked
      >
        <div className="flex w-full items-center gap-2">
          <ToggleGroup aria-label="正文版心预设" className="w-full">
            {WIDTH_PRESETS.map((preset) => {
              const active = !editorFullWidth && editorWidth === preset.value;
              return (
                <ToggleGroupItem
                  key={preset.value}
                  className="width-preset flex-1"
                  data-width-preset={String(preset.value)}
                  active={active}
                  aria-pressed={active}
                  onClick={() => handleEditorWidthPreset(preset.value)}
                >
                  {preset.label}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        </div>
        <div className="font-row flex w-full items-center gap-2.5">
          <Slider
            id={isDialog ? "set-editor-width" : "pop-editor-width"}
            ref={widthRangeRef}
            min={560}
            max={1600}
            step={20}
            defaultValue={editorWidth}
            disabled={isDialog && editorFullWidth}
            className="min-w-0 flex-1"
            aria-label={isDialog ? "正文版心宽度" : "自定义正文版心宽度"}
          />
          <span
            id={isDialog ? "set-editor-width-val" : "pop-editor-width-val"}
            className={FONT_VAL_CLASS}
          >
            {widthText}
          </span>
          {isDialog && (
            <Button
              id="btn-editor-width-reset"
              variant="outline"
              size="sm"
              onClick={handleEditorWidthReset}
            >
              恢复默认
            </Button>
          )}
        </div>
      </SettingsRow>

      {isDialog ? (
        <SettingsToggle
          id="set-editor-full-width"
          inputRef={fullWidthRef}
          compact
          defaultChecked={editorFullWidth}
          title="铺满全宽"
          description="看宽表格或大屏阅读时推荐"
        />
      ) : (
        <SettingsSwitchRow
          id="pop-full-width"
          title="铺满全宽"
          checked={editorFullWidth}
          onCheckedChange={handleEditorFullWidthChange}
        />
      )}
    </SettingsGroupCard>
  );
}

export function WritingPreferencesPopover() {
  return (
    <div className="flex flex-col gap-3">
      <WritingModePreferences surface="popover" title="写作偏好" />
      <TypographyPreferences surface="popover" title="排版与版心" />
      <span className="width-pop-tip block px-1 text-[11px] leading-relaxed text-[var(--ui-muted)]">
        宽屏下按 F11 进入沉浸，单栏留白处可见两翼。
      </span>
    </div>
  );
}
