import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n, type MessageKey } from "@/i18n";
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

const LINE_HEIGHT_PRESETS: { value: number; dialogKey: MessageKey; popoverKey: MessageKey }[] = [
  {
    value: 1.65,
    dialogKey: "settings.typo.lhCompactDialog",
    popoverKey: "settings.typo.lhCompactPopover",
  },
  {
    value: 1.82,
    dialogKey: "settings.typo.lhStandardDialog",
    popoverKey: "settings.typo.lhStandardPopover",
  },
  {
    value: 2.0,
    dialogKey: "settings.typo.lhRelaxedDialog",
    popoverKey: "settings.typo.lhRelaxedPopover",
  },
];

const WIDTH_PRESETS: { value: number; labelKey: MessageKey }[] = [
  { value: 680, labelKey: "settings.typo.widthCompact" },
  { value: 780, labelKey: "settings.typo.widthMedium" },
  { value: 1080, labelKey: "settings.typo.widthWide" },
];

function widthLabelKey(width: number, fullWidth: boolean): MessageKey {
  if (fullWidth) return "settings.typo.widthFull";
  return WIDTH_PRESETS.find((p) => p.value === width)?.labelKey ?? "settings.typo.widthCustom";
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
  const { t } = useI18n();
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
            title={t("settings.writing.focusMode")}
            description={t("settings.writing.focusModeDesc")}
          />
          <SettingsToggle
            id="set-typewriter-mode"
            inputRef={typewriterRef}
            defaultChecked={typewriterMode}
            title={t("settings.writing.typewriterMode")}
            description={t("settings.writing.typewriterModeDesc")}
          />
          <SettingsToggle
            id="set-soft-line-breaks"
            inputRef={softBreaksRef}
            defaultChecked={softLineBreaks}
            title={t("settings.writing.softBreaks")}
            description={t("settings.writing.softBreaksDesc")}
          />
        </>
      ) : (
        <>
          <SettingsSwitchRow
            id="btn-focus"
            title={t("settings.writing.focusMode")}
            description={t("settings.writing.focusModeDesc")}
            checked={focusMode}
            onCheckedChange={handleFocusModeChange}
          />
          <SettingsSwitchRow
            id="btn-typewriter"
            title={t("settings.writing.typewriterMode")}
            description={t("settings.writing.typewriterModeDesc")}
            checked={typewriterMode}
            onCheckedChange={handleTypewriterModeChange}
          />
          <SettingsSwitchRow
            id="btn-soft-line-breaks"
            title={t("settings.writing.softBreaks")}
            description={t("settings.writing.softBreaksPopoverDesc")}
            checked={softLineBreaks}
            onCheckedChange={setSoftLineBreaks}
          />
        </>
      )}

      <SettingsRow title={t("settings.writing.wing")} compact={!isDialog} className="wing-choice">
        <ToggleGroup aria-label={t("settings.writing.wing")} className="w-fit">
          <ToggleGroupItem
            data-wing="mist"
            active={wing === "mist"}
            aria-pressed={wing === "mist"}
            onClick={() => handleImmersiveWingChange("mist")}
          >
            {t("settings.writing.wingMist")}
          </ToggleGroupItem>
          <ToggleGroupItem
            data-wing="desk"
            active={wing === "desk"}
            aria-pressed={wing === "desk"}
            onClick={() => handleImmersiveWingChange("desk")}
          >
            {t("settings.writing.wingDesk")}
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
  const { t } = useI18n();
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

  const widthText = t(widthLabelKey(editorWidth, editorFullWidth));
  const fontText = formatSettingsFontSize(editorFontSize);

  return (
    <SettingsGroupCard title={title} titleId={titleId} compact={!isDialog}>
      {isDialog ? (
        <SettingsRow title={t("settings.typo.fontSizeDialog")} htmlFor="set-font-size">
          <div className="font-row flex items-center gap-2.5">
            <Slider
              id="set-font-size"
              ref={fontRangeRef}
              min={12}
              max={28}
              step={0.5}
              defaultValue={editorFontSize}
              className="w-[136px] max-sm:w-[110px]"
              aria-label={t("settings.typo.fontSizeAria")}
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
              {t("common.restoreDefault")}
            </Button>
          </div>
        </SettingsRow>
      ) : (
        <SettingsRow title={t("settings.typo.fontSizePopover")} compact>
          <div className="font-stepper flex items-center gap-1.5">
            <Button
              id="pop-font-dec"
              variant="outline"
              size="sm"
              className={STEP_BTN_CLASS}
              title={t("settings.typo.fontDecTitle")}
              aria-label={t("settings.typo.fontDecAria")}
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
              title={t("settings.typo.fontIncTitle")}
              aria-label={t("settings.typo.fontIncAria")}
              onClick={() => handleEditorFontSizeStep(1)}
            >
              A+
            </Button>
            <Button
              id="pop-font-reset"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-[11.5px]"
              title={t("settings.typo.fontResetTitle")}
              onClick={handleEditorFontSizeReset}
            >
              {t("common.reset")}
            </Button>
          </div>
        </SettingsRow>
      )}

      <SettingsRow
        title={
          isDialog ? t("settings.typo.lineHeightDialog") : t("settings.typo.lineHeightPopover")
        }
        compact={!isDialog}
      >
        <ToggleGroup
          aria-label={
            isDialog
              ? t("settings.typo.lineHeightAriaDialog")
              : t("settings.typo.lineHeightAriaPopover")
          }
          className="w-fit"
        >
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
                {isDialog ? t(preset.dialogKey) : t(preset.popoverKey)}
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
      </SettingsRow>

      <SettingsRow
        title={isDialog ? t("settings.typo.widthDialog") : t("settings.typo.widthPopover")}
        htmlFor={isDialog ? "set-editor-width" : "pop-editor-width"}
        compact={!isDialog}
        stacked
      >
        <div className="flex w-full items-center gap-2">
          <ToggleGroup aria-label={t("settings.typo.widthPresetAria")} className="w-full">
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
                  {t(preset.labelKey)}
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
            aria-label={
              isDialog ? t("settings.typo.widthAriaDialog") : t("settings.typo.widthAriaPopover")
            }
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
              {t("common.restoreDefault")}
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
          title={t("settings.typo.fullWidth")}
          description={t("settings.typo.fullWidthDesc")}
        />
      ) : (
        <SettingsSwitchRow
          id="pop-full-width"
          title={t("settings.typo.fullWidth")}
          checked={editorFullWidth}
          onCheckedChange={handleEditorFullWidthChange}
        />
      )}
    </SettingsGroupCard>
  );
}

export function WritingPreferencesPopover() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-3">
      <WritingModePreferences surface="popover" title={t("status.writingPrefs")} />
      <TypographyPreferences surface="popover" title={t("settings.typo.section")} />
      <span className="width-pop-tip block px-1 text-[11px] leading-relaxed text-[var(--ui-muted)]">
        {t("settings.typo.popoverTip")}
      </span>
    </div>
  );
}
