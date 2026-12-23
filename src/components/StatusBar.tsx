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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { WritingPreferencesPopover } from "./WritingPreferences";

const STATUS_BTN_CLASS =
  "status-btn inline-flex h-[22px] cursor-pointer items-center justify-center gap-[5px] rounded-[var(--ui-radius-xs)] border-0 bg-transparent px-[7px] text-xs text-inherit transition-[background-color,color,border-color,box-shadow,opacity,filter,scale] duration-150 hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ui-accent)] [&.active]:bg-[var(--ui-accent-soft)] [&.active]:font-semibold [&.active]:text-[var(--ui-accent)]";

export const StatusBar = memo(function StatusBar() {
  return (
    <footer
      id="statusbar"
      className="flex h-8 min-h-8 shrink-0 items-center justify-between px-3.5 text-xs whitespace-nowrap text-[var(--ui-muted)] tabular-nums select-none [transition:opacity_320ms_ease]"
    >
      <div className="status-left flex items-center gap-[5px]">
        <Button
          id="btn-settings"
          variant="ghost"
          size="sm"
          className={cn(STATUS_BTN_CLASS, "w-6 p-0 text-[var(--ui-text2)]")}
          title="设置中心 (Ctrl+,)"
          aria-label="设置中心"
        >
          <Settings className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button
          id="btn-help"
          variant="ghost"
          size="sm"
          className={cn(STATUS_BTN_CLASS, "w-6 p-0 text-[var(--ui-text2)]")}
          title="功能说明与快捷键速查 (F1)"
          aria-label="功能说明"
        >
          <CircleHelp className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <Button
          id="btn-version"
          variant="ghost"
          size="sm"
          className={cn(
            STATUS_BTN_CLASS,
            "version-badge relative pl-3.5 font-mono text-[11px] tabular-nums before:absolute before:top-1/2 before:left-[5px] before:-mt-[2.5px] before:size-[5px] before:rounded-full before:bg-[var(--ui-border2)] before:content-[''] [&.has-update]:before:bg-[var(--ui-accent)] [&.has-update]:before:shadow-[0_0_0_3px_var(--ui-accent-soft)]",
          )}
          title="当前版本 · 点击检查在线更新"
        >
          v—
        </Button>
        <span className="h-3.5 w-px bg-[var(--ui-border)]" aria-hidden="true" />
        <span id="stat-words">0 字</span>
        <span id="stat-read-sep" className="sep text-[var(--ui-muted)]" aria-hidden="true">
          ·
        </span>
        <span id="stat-read" />
        <span
          id="split-status-controls"
          className="split-status-controls ml-1 inline-flex items-center gap-1 before:h-3.5 before:w-px before:bg-[var(--ui-border)] before:content-[''] hidden"
        >
          <Button
            id="btn-split-sync"
            variant="ghost"
            size="sm"
            className={STATUS_BTN_CLASS}
            aria-label="同步滚动"
            aria-pressed="true"
            title="关闭同步滚动"
          >
            <ArrowUpDown className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>同步滚动</span>
          </Button>
        </span>
        <span id="stat-perf" className="hidden" title="文档加载与渲染耗时">
          就绪
        </span>
      </div>
      <div className="status-right flex items-center gap-[5px]">
        <Button
          id="btn-history"
          variant="ghost"
          size="sm"
          className={STATUS_BTN_CLASS}
          title="版本时光机：写作时定期留档，手动保存和关闭时保留最新版本，可对比和恢复"
        >
          <History className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>时光机</span>
        </Button>
        <div className="width-control relative flex items-center">
          <Button
            id="btn-width-popover"
            variant="ghost"
            size="sm"
            className={cn(
              STATUS_BTN_CLASS,
              "width-btn tabular-nums aria-expanded:bg-[var(--ui-hover)]",
            )}
            aria-haspopup="dialog"
            aria-controls="width-popover"
            aria-expanded="false"
            aria-label="写作偏好"
            title="写作偏好"
          >
            <SlidersHorizontal className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
            <span id="btn-width-label">写作偏好</span>
          </Button>
          <div
            id="width-popover"
            className="width-popover absolute right-0 bottom-[calc(100%+8px)] z-[90] max-h-[calc(100vh-84px)] w-[336px] overflow-y-auto rounded-2xl border border-[var(--ui-border)] bg-[color-mix(in_srgb,var(--ui-panel)_42%,var(--ui-sheet))] p-3 [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)] [box-shadow:var(--ui-inner-highlight),var(--ui-shadow-md)] hidden"
            role="dialog"
            aria-label="写作偏好"
          >
            <WritingPreferencesPopover />
          </div>
        </div>
        <Button
          id="btn-theme-toggle"
          variant="ghost"
          size="sm"
          className={cn(
            STATUS_BTN_CLASS,
            "theme-toggle-btn w-6 border border-transparent p-0 text-[var(--ui-text2)]",
          )}
          title="一键切换浅色 / 深色模式"
          aria-label="切换浅色或深色模式"
        >
          <Moon className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <div className="skin-control relative inline-flex items-center gap-1">
          <Button
            id="btn-skin-popover"
            variant="ghost"
            size="sm"
            className={cn(
              STATUS_BTN_CLASS,
              "skin-pill aria-expanded:bg-[var(--ui-hover)] aria-expanded:text-[var(--ui-text)]",
            )}
            aria-haspopup="true"
            aria-expanded="false"
            title="切换界面皮肤与明暗模式"
          >
            <span
              id="skin-dot"
              className="skin-dot size-2 shrink-0 rounded-full bg-[var(--ui-accent)] shadow-[0_0_0_1px_var(--ui-border2)]"
              aria-hidden="true"
            />
            <span id="skin-label">青瓷</span>
          </Button>
          <div
            id="skin-popover"
            className="skin-popover absolute right-0 bottom-[calc(100%+8px)] z-[95] max-h-[calc(100vh-84px)] w-[324px] overflow-y-auto rounded-[var(--ui-radius-md)] border border-[var(--ui-border2)] bg-[var(--ui-float)] p-2.5 [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)] [box-shadow:var(--ui-inner-highlight),var(--ui-shadow-md)] hidden"
            role="dialog"
            aria-label="界面皮肤调色盘"
          >
            <div className="skin-pop-head flex items-center justify-between gap-2">
              <span className="text-xs font-semibold whitespace-nowrap text-[var(--ui-text2)]">
                界面皮肤
              </span>
              <ToggleGroup aria-label="明暗模式" className="theme-mode-group flex-1">
                <ToggleGroupItem
                  className="mode-btn h-6 px-2"
                  data-theme-mode="light"
                  title="浅色模式"
                >
                  <Sun className="ui-ico" size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>浅色</span>
                </ToggleGroupItem>
                <ToggleGroupItem
                  className="mode-btn h-6 px-2"
                  data-theme-mode="dark"
                  title="深色模式"
                >
                  <Moon className="ui-ico" size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>深色</span>
                </ToggleGroupItem>
                <ToggleGroupItem
                  className="mode-btn h-6 px-2"
                  data-theme-mode="system"
                  title="跟随系统深浅色"
                >
                  <Monitor className="ui-ico" size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>跟随</span>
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
