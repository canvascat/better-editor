import {
  Code,
  Columns2,
  Command,
  ListTree,
  Maximize2,
  PanelLeft,
  Plus,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { isMac } from "@/services/bridge";
import { useViewStore } from "@/store/useStore";
import { useAppShellHandlers } from "./appShellHandlers";
import { TabBar } from "./TabBar";

const TOOLBAR_ACTIVE_CLASS = "[&.active]:bg-accent [&.active]:text-accent-foreground";

function SidebarToggleButton() {
  const { t } = useI18n();
  const sidebarOpen = useViewStore((s) => s.sidebarOpen);
  return (
    <Button
      id="btn-sidebar"
      variant="ghost"
      size="icon-sm"
      className={cn(TOOLBAR_ACTIVE_CLASS, "max-[610px]:size-8", sidebarOpen && "active")}
      title={t("topbar.toggleSidebarTitle")}
      aria-label={t("topbar.toggleSidebar")}
    >
      <PanelLeft className="ui-ico" size={16} strokeWidth={1.75} aria-hidden="true" />
    </Button>
  );
}

function ModeToggleButtons() {
  const { t } = useI18n();
  const displaySplit = useViewStore((s) => s.displaySplit);
  const displaySource = useViewStore((s) => s.displaySource);
  const immersiveMode = useViewStore((s) => s.immersiveMode);
  return (
    <>
      <Button
        id="btn-split"
        variant="ghost"
        size="icon-sm"
        className={cn(TOOLBAR_ACTIVE_CLASS, "max-[610px]:hidden", displaySplit && "active")}
        title={t("topbar.splitTitle")}
        aria-label={t("topbar.split")}
        aria-pressed={displaySplit}
      >
        <Columns2 className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <Button
        id="btn-immersive"
        variant="ghost"
        size="icon-sm"
        className={cn(TOOLBAR_ACTIVE_CLASS, "max-[610px]:hidden")}
        title={immersiveMode ? t("topbar.immersiveExitTitle") : t("topbar.immersiveEnterTitle")}
        aria-keyshortcuts="F11"
        aria-label={immersiveMode ? t("topbar.immersiveExit") : t("topbar.immersive")}
        aria-pressed={immersiveMode}
      >
        <Maximize2 className="ui-ico" size={15} strokeWidth={1.7} aria-hidden="true" />
      </Button>
      <Button
        id="btn-source"
        variant="ghost"
        size="icon-sm"
        className={cn(TOOLBAR_ACTIVE_CLASS, "max-[610px]:size-8", displaySource && "active")}
        title={t("topbar.sourceTitle")}
        aria-label={t("topbar.source")}
        aria-pressed={displaySource}
      >
        <Code className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
      </Button>
    </>
  );
}

export function TopBar() {
  const { t } = useI18n();
  const { onActivateTab, onCloseTab } = useAppShellHandlers();
  const mac = isMac();
  const outlineShortcut = mac ? "⌘J" : "Ctrl+J";

  return (
    <header
      id="topbar"
      className="relative flex h-10 shrink-0 items-center justify-between gap-2 px-2.5 select-none [background:var(--ui-topbar-bg)] [transition:opacity_320ms_ease] max-[610px]:h-auto max-[610px]:min-h-11 max-[610px]:pt-[env(safe-area-inset-top,0px)]"
    >
      <div className="topbar-left flex min-w-0 flex-1 items-center gap-1">
        <SidebarToggleButton />
        <Button
          id="btn-peek-chapter"
          variant="ghost"
          size="sm"
          className={TOOLBAR_ACTIVE_CLASS}
          title={t("topbar.outlineMenuTitle", { shortcut: outlineShortcut })}
          aria-label={t("topbar.outlineMenu")}
          aria-haspopup="menu"
          aria-keyshortcuts="Control+J Meta+J"
          aria-expanded="false"
          aria-controls="immersive-peek-host"
        >
          <ListTree className="ui-ico" size={15} strokeWidth={1.7} aria-hidden="true" />
          <span id="chapter-name">{t("topbar.outlineMenu")}</span>
          <Kbd>{outlineShortcut}</Kbd>
        </Button>
        <div
          id="tabbar"
          role="tablist"
          aria-label={t("topbar.openDocs")}
          className="flex min-w-0 items-center gap-1 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <TabBar onActivate={onActivateTab} onClose={onCloseTab} />
        </div>
        <Button
          id="btn-new-tab"
          variant="ghost"
          size="icon-sm"
          className={cn(TOOLBAR_ACTIVE_CLASS, "shrink-0 max-[610px]:size-8")}
          title={t("topbar.newTabTitle")}
          aria-label={t("topbar.newTab")}
        >
          <Plus className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <div className="topbar-drag min-w-6 flex-1 self-stretch" aria-hidden="true" />
      </div>
      <div className="topbar-right flex shrink-0 items-center gap-[5px]">
        <Button
          id="btn-cmd"
          variant="ghost"
          size="icon-sm"
          className={cn(TOOLBAR_ACTIVE_CLASS, "max-[610px]:size-8")}
          aria-label={t("topbar.cmdPalette")}
          title={mac ? t("topbar.cmdPaletteTitleMac") : t("topbar.cmdPaletteTitle")}
        >
          <Command className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <ModeToggleButtons />
        <Button
          id="btn-publish"
          variant="ghost"
          size="icon-sm"
          className={cn(TOOLBAR_ACTIVE_CLASS, "max-[610px]:size-8")}
          aria-label={t("topbar.publish")}
          title={t("topbar.publishTitle")}
        >
          <Upload className="ui-ico" size={15} strokeWidth={1.75} aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}
