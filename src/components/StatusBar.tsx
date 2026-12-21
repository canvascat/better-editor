import { memo } from "react";
import { ArrowUpDown, History, Monitor, Moon, SlidersHorizontal, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export const StatusBar = memo(function StatusBar() {
  return (
    <footer id="statusbar">
      <div className="status-left">
        <span id="stat-words">0 字</span>
        <span id="stat-read-sep" className="sep" aria-hidden="true">
          ·
        </span>
        <span id="stat-read" />
        <span id="split-status-controls" className="split-status-controls hidden">
          <Button
            id="btn-split-sync"
            variant="ghost"
            size="sm"
            className="status-btn"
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
      <div className="status-right">
        <Button
          id="btn-history"
          variant="ghost"
          size="sm"
          className="status-btn"
          title="版本时光机：写作时定期留档，手动保存和关闭时保留最新版本，可对比和恢复"
        >
          <History className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>时光机</span>
        </Button>
        <div className="width-control">
          <Button
            id="btn-width-popover"
            variant="ghost"
            size="sm"
            className="status-btn width-btn"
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
            className="width-popover hidden"
            role="dialog"
            aria-label="写作偏好"
          >
            <div className="width-pop-section">
              <strong>写作偏好</strong>
              <button
                id="btn-focus"
                type="button"
                className="writing-switch"
                role="switch"
                aria-checked="false"
              >
                <span>
                  专注模式<small>淡化当前段落以外的文字</small>
                </span>
              </button>
              <button
                id="btn-typewriter"
                type="button"
                className="writing-switch"
                role="switch"
                aria-checked="false"
              >
                <span>
                  打字机模式<small>让输入行保持在屏幕中央</small>
                </span>
              </button>
              <button
                id="btn-soft-line-breaks"
                type="button"
                className="writing-switch"
                role="switch"
                aria-checked="true"
              >
                <span>
                  单回车直接换行<small>按原文逐行显示</small>
                </span>
              </button>
            </div>
            <Separator className="my-1" />
            <div className="width-pop-section wing-choice">
              <span>沉浸两翼</span>
              <ToggleGroup aria-label="沉浸两翼" className="w-fit">
                <ToggleGroupItem data-wing="mist">晨雾</ToggleGroupItem>
                <ToggleGroupItem data-wing="desk">书案</ToggleGroupItem>
              </ToggleGroup>
            </div>
            <div className="width-pop-section">
              <div className="width-pop-head">
                <span>正文版心</span>
                <span id="pop-editor-width-val" className="font-val">
                  适中
                </span>
              </div>
              <ToggleGroup aria-label="正文版心预设" className="w-full">
                <ToggleGroupItem className="width-preset flex-1" data-width-preset="680">
                  紧凑
                </ToggleGroupItem>
                <ToggleGroupItem className="width-preset flex-1" data-width-preset="780">
                  适中
                </ToggleGroupItem>
                <ToggleGroupItem className="width-preset flex-1" data-width-preset="1080">
                  宽敞
                </ToggleGroupItem>
              </ToggleGroup>
              <div className="width-pop-slider">
                <Slider
                  id="pop-editor-width"
                  min={560}
                  max={1600}
                  step={20}
                  aria-label="自定义正文版心宽度"
                />
                <Button
                  id="pop-full-width"
                  variant="outline"
                  size="sm"
                  className="mini-btn"
                  aria-pressed="false"
                >
                  铺满全宽
                </Button>
              </div>
            </div>

            <Separator className="my-1" />
            <div className="width-pop-section">
              <div className="width-pop-head">
                <span>正文字号</span>
                <Button
                  id="pop-font-reset"
                  variant="outline"
                  size="sm"
                  className="mini-btn"
                  title="恢复默认字号"
                >
                  重置
                </Button>
              </div>
              <div className="font-stepper">
                <Button
                  id="pop-font-dec"
                  variant="outline"
                  size="sm"
                  className="mini-btn step-btn"
                  title="减小字号 (Ctrl+-)"
                  aria-label="减小字号"
                >
                  A-
                </Button>
                <span id="pop-font-val" className="font-val">
                  15.5
                </span>
                <Button
                  id="pop-font-inc"
                  variant="outline"
                  size="sm"
                  className="mini-btn step-btn"
                  title="增大字号 (Ctrl+=)"
                  aria-label="增大字号"
                >
                  A+
                </Button>
              </div>
            </div>

            <div className="width-pop-section">
              <div className="width-pop-head">
                <span>正文行距</span>
              </div>
              <ToggleGroup aria-label="正文行距预设" className="w-full">
                <ToggleGroupItem className="width-preset lh-preset flex-1" data-line-height="1.65">
                  紧凑
                </ToggleGroupItem>
                <ToggleGroupItem
                  className="width-preset lh-preset active flex-1"
                  data-line-height="1.82"
                >
                  标准
                </ToggleGroupItem>
                <ToggleGroupItem className="width-preset lh-preset flex-1" data-line-height="2.0">
                  宽松
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
            <span className="width-pop-tip">宽屏下按 F11 进入沉浸，单栏留白处可见两翼。</span>
          </div>
        </div>
        <Button
          id="btn-version"
          variant="ghost"
          size="sm"
          className="status-btn version-badge"
          title="当前版本 · 点击检查在线更新"
        >
          v—
        </Button>
        <Button
          id="btn-theme-toggle"
          variant="ghost"
          size="sm"
          className="status-btn theme-toggle-btn"
          title="一键切换浅色 / 深色模式"
          aria-label="切换浅色或深色模式"
        >
          <Moon className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        <div className="skin-control">
          <Button
            id="btn-skin-popover"
            variant="ghost"
            size="sm"
            className="status-btn skin-pill"
            aria-haspopup="true"
            aria-expanded="false"
            title="切换界面皮肤与明暗模式"
          >
            <span id="skin-dot" className="skin-dot" aria-hidden="true" />
            <span id="skin-label">青瓷</span>
          </Button>
          <div
            id="skin-popover"
            className="skin-popover hidden"
            role="dialog"
            aria-label="界面皮肤调色盘"
          >
            <div className="skin-pop-head">
              <span>界面皮肤</span>
              <ToggleGroup aria-label="明暗模式" className="theme-mode-group">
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
            <div id="skin-popover-grid" className="skin-popover-grid" />
            <div id="skin-popover-custom" className="skin-popover-custom hidden" />
          </div>
        </div>
      </div>
    </footer>
  );
});
