import { memo } from "react";
import {
  ArrowUpDown,
  CircleHelp,
  History,
  Monitor,
  Moon,
  Settings,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { isMac } from "@/services/bridge";
import { useDialogStore, useViewStore } from "@/store/useStore";
import { getSkinDisplayName, getSkinMeta } from "@/styles/skins";
import { fmtVer } from "@/ui/updateDialog";
import { WritingPreferencesPopover } from "./WritingPreferences";

const STATUS_ACTIVE_CLASS = "[&.active]:bg-accent [&.active]:text-accent-foreground";

function StatusMetrics() {
  const { t } = useI18n();
  const wordsText = useViewStore((s) => s.wordsText);
  const wordsTitle = useViewStore((s) => s.wordsTitle);
  const readTimeText = useViewStore((s) => s.readTimeText);
  const showReadTime = useViewStore((s) => s.showReadTime);
  const perfText = useViewStore((s) => s.perfText);
  return (
    <>
      <span id="stat-words" title={wordsTitle || undefined}>
        {wordsText}
      </span>
      <span
        id="stat-read-sep"
        className={cn("sep text-[var(--ui-muted)]", !showReadTime && "hidden")}
        aria-hidden="true"
      >
        ·
      </span>
      <span id="stat-read" className={cn(!showReadTime && "hidden")}>
        {readTimeText}
      </span>
      <SplitSyncControls />
      <span id="stat-perf" className="hidden" title={t("status.perfTitle")}>
        {perfText}
      </span>
    </>
  );
}

function SplitSyncControls() {
  const { t } = useI18n();
  const displaySplit = useViewStore((s) => s.displaySplit);
  const splitSyncScroll = useViewStore((s) => s.splitSyncScroll);
  return (
    <span
      id="split-status-controls"
      className={cn(
        "split-status-controls ml-1 inline-flex items-center gap-1 before:h-3.5 before:w-px before:bg-[var(--ui-border)] before:content-['']",
        !displaySplit && "hidden",
      )}
    >
      <Button
        id="btn-split-sync"
        variant="ghost"
        size="sm"
        className={cn(STATUS_ACTIVE_CLASS, splitSyncScroll && "active")}
        aria-label={t("status.syncScroll")}
        aria-pressed={splitSyncScroll}
        title={splitSyncScroll ? t("status.syncScrollDisable") : t("status.syncScrollEnable")}
      >
        <ArrowUpDown className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
        <span>{t("status.syncScroll")}</span>
      </Button>
    </span>
  );
}

function WidthPopoverControl() {
  const { t } = useI18n();
  const open = useViewStore((s) => s.widthPopoverOpen);
  return (
    <div className="width-control relative flex items-center">
      <Button
        id="btn-width-popover"
        variant="ghost"
        size="sm"
        className="width-btn tabular-nums"
        aria-haspopup="dialog"
        aria-controls="width-popover"
        aria-expanded={open}
        aria-label={t("status.writingPrefs")}
        title={t("status.writingPrefs")}
      >
        <SlidersHorizontal className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
        <span id="btn-width-label">{t("status.writingPrefs")}</span>
      </Button>
      <div
        id="width-popover"
        className={cn(
          "width-popover absolute right-0 bottom-[calc(100%+8px)] z-[90] max-h-[calc(100vh-84px)] w-[336px] overflow-y-auto rounded-2xl border border-border bg-[color-mix(in_srgb,var(--ui-panel)_42%,var(--ui-sheet))] p-3 [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)] [box-shadow:var(--ui-inner-highlight),var(--ui-shadow-md)] max-[610px]:fixed max-[610px]:inset-x-2 max-[610px]:right-2 max-[610px]:bottom-[calc(42px+env(safe-area-inset-bottom,0px))] max-[610px]:max-h-[70dvh] max-[610px]:w-auto",
          !open && "hidden",
        )}
        role="dialog"
        aria-label={t("status.writingPrefs")}
      >
        <WritingPreferencesPopover />
      </div>
    </div>
  );
}

export const StatusBar = memo(function StatusBar() {
  const { t, locale } = useI18n();
  const appVersion = useDialogStore((s) => s.settings.appVersion);
  const settingsShortcut = isMac() ? "⌘," : "Ctrl+,";
  const versionLabel = appVersion ? fmtVer(appVersion) : "v—";
  const activeSkinMeta = getSkinMeta(
    typeof document !== "undefined" ? document.documentElement.dataset.skin : undefined,
  );
  return (
    <footer
      id="statusbar"
      className="flex h-8 min-h-8 shrink-0 items-center justify-between px-3.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums select-none [transition:opacity_320ms_ease] max-[610px]:h-auto max-[610px]:min-h-9 max-[610px]:pb-[env(safe-area-inset-bottom,0px)]"
    >
      <div className="status-left flex items-center gap-[5px]">
        <Button
          id="btn-settings"
          variant="ghost"
          size="sm"
          className="size-7 p-0"
          title={t("status.settingsTitle", { shortcut: settingsShortcut })}
          aria-label={t("status.settings")}
        >
          <Settings className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button
          id="btn-help"
          variant="ghost"
          size="sm"
          className="size-7 p-0 max-[610px]:hidden"
          title={t("status.helpTitle")}
          aria-label={t("status.help")}
        >
          <CircleHelp className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button
          id="btn-version"
          variant="ghost"
          size="sm"
          className="version-badge relative pl-3.5 font-mono text-[11px] tabular-nums before:absolute before:top-1/2 before:left-[5px] before:-mt-[2.5px] before:size-[5px] before:rounded-full before:bg-border before:content-[''] max-[610px]:hidden [&.has-update]:before:bg-primary [&.has-update]:before:shadow-[0_0_0_3px_var(--ui-accent-soft)]"
          title={
            appVersion
              ? t("status.versionTitleWithVer", { version: versionLabel })
              : t("status.versionTitle")
          }
        >
          {versionLabel}
        </Button>
        <Separator orientation="vertical" className="h-3.5" />
        <StatusMetrics />
      </div>
      <div className="status-right flex items-center gap-[5px]">
        <Button
          id="btn-history"
          variant="ghost"
          size="sm"
          className={STATUS_ACTIVE_CLASS}
          title={t("status.historyTitle")}
        >
          <History className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>{t("status.history")}</span>
        </Button>
        <WidthPopoverControl />
        <Button
          id="btn-theme-toggle"
          variant="ghost"
          size="sm"
          className="theme-toggle-btn size-7 p-0"
          title={t("status.themeToggleTitle")}
          aria-label={t("status.themeToggleAria")}
        >
          <Moon className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <div className="skin-control relative inline-flex items-center gap-1">
          <Button
            id="btn-skin-popover"
            variant="ghost"
            size="sm"
            className="skin-pill"
            aria-haspopup="true"
            aria-expanded="false"
            title={t("status.skinPillTitle")}
          >
            <span
              id="skin-dot"
              className="skin-dot size-2 shrink-0 rounded-full bg-[var(--ui-accent)] shadow-[0_0_0_1px_var(--ui-border2)]"
              aria-hidden="true"
            />
            <span id="skin-label">{getSkinDisplayName(activeSkinMeta, locale)}</span>
          </Button>
          <div
            id="skin-popover"
            className="skin-popover absolute right-0 bottom-[calc(100%+8px)] z-[95] max-h-[calc(100vh-84px)] w-[324px] overflow-y-auto rounded-md border border-border bg-float p-2.5 [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)] [box-shadow:var(--ui-inner-highlight),var(--ui-shadow-md)] max-[610px]:fixed max-[610px]:inset-x-2 max-[610px]:right-2 max-[610px]:bottom-[calc(42px+env(safe-area-inset-bottom,0px))] max-[610px]:max-h-[70dvh] max-[610px]:w-auto hidden"
            role="dialog"
            aria-label={t("status.skinPaletteLabel")}
          >
            <div className="skin-pop-head flex items-center justify-between gap-2">
              <span className="text-xs font-semibold whitespace-nowrap text-[var(--ui-text2)]">
                {t("status.skinPaletteTitle")}
              </span>
              <ToggleGroup
                aria-label={t("status.themeModeLabel")}
                className="theme-mode-group w-fit"
              >
                <ToggleGroupItem
                  className="mode-btn h-6 px-2"
                  data-theme-mode="light"
                  title={t("status.themeLightTitle")}
                >
                  <Sun className="ui-ico" size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("status.themeLight")}</span>
                </ToggleGroupItem>
                <ToggleGroupItem
                  className="mode-btn h-6 px-2"
                  data-theme-mode="dark"
                  title={t("status.themeDarkTitle")}
                >
                  <Moon className="ui-ico" size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("status.themeDark")}</span>
                </ToggleGroupItem>
                <ToggleGroupItem
                  className="mode-btn h-6 px-2"
                  data-theme-mode="system"
                  title={t("status.themeSystemTitle")}
                >
                  <Monitor className="ui-ico" size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>{t("status.themeSystem")}</span>
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
            <div
              id="skin-popover-grid"
              className="skin-popover-grid mt-[9px] grid grid-cols-2 gap-1.5"
            />
            <div
              id="skin-popover-custom"
              className="skin-popover-custom mt-2 flex max-h-[132px] flex-col gap-0.5 overflow-y-auto border-t border-[var(--ui-border)] pt-2 empty:hidden hidden"
            />
          </div>
        </div>
      </div>
    </footer>
  );
});
