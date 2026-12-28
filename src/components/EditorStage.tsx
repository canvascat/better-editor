import { memo } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAppShellHandlers } from "./appShellHandlers";
import { ExternalChangeBanner } from "./ExternalChangeBanner";
import { FindBar } from "./FindBar";
import { FsUnsupportedBanner } from "./FsUnsupportedBanner";

const EditorPanesAndOverlays = memo(function EditorPanesAndOverlays() {
  return (
    <>
      <div id="panes" className="relative flex min-h-0 flex-1">
        <div id="primary-pane" className="editor-pane flex min-h-0 min-w-0 flex-1 flex-col">
          <div id="wysiwyg-scroll" className="editor-scroll">
            <div className="editor-sheet">
              <div id="editor-canvas" className="editor-canvas">
                <div id="editor-mount" className="editor-mount" />
              </div>
            </div>
          </div>
          <textarea
            id="source-editor"
            className="source-editor hidden"
            spellCheck={false}
            aria-label="Markdown 源码编辑区"
          />
        </div>

        <div
          id="split-resizer"
          role="separator"
          aria-orientation="vertical"
          tabIndex={0}
          aria-label="调整左右分屏宽度"
          aria-controls="primary-pane split-pane"
          title="拖动或按左右键调整，双击或按回车恢复等宽"
          hidden
        />
        <div
          id="split-pane"
          className="editor-pane split-pane flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ui-sheet)] hidden"
        >
          <textarea
            id="split-source"
            className="source-editor"
            spellCheck={false}
            aria-label="分屏源码"
          />
          <div id="split-preview" className="split-preview hidden" />
        </div>
      </div>

      <div id="immersive-peek-host" />

      <div
        id="slash-menu"
        className="floating-menu hidden"
        role="listbox"
        aria-label="插入块命令"
      />
      <div id="table-bar" className="floating-bar hidden" role="toolbar" aria-label="表格操作" />
      <div
        id="bubble-bar"
        className="floating-bar hidden"
        role="toolbar"
        aria-label="文本快捷操作"
      />
      <div
        id="math-popover"
        className="math-popover group/math fixed z-[90] flex max-h-[calc(100dvh-58px)] w-[min(572px,calc(100vw-24px))] flex-col gap-2.5 overflow-y-auto rounded-[var(--ui-radius-md)] border border-[var(--ui-border2)] bg-[var(--ui-float)] p-3 [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)] [box-shadow:var(--ui-inner-highlight),var(--ui-shadow-md)] hidden"
        role="dialog"
        aria-labelledby="math-pop-title"
      >
        <span id="math-pop-title" className="sr-only">
          LaTeX 公式
        </span>
        <Textarea
          id="math-input"
          rows={5}
          spellCheck={false}
          placeholder="输入 LaTeX 公式，例如 E = mc^2"
          aria-label="LaTeX 公式源码"
          aria-describedby="math-pop-hint"
          className="min-h-[54px] max-h-[240px] resize-y border-[var(--ui-border2)] bg-[var(--ui-input-bg)] px-2.5 py-2 font-mono text-[13px] leading-[1.55] text-[var(--ui-text)] caret-[var(--ui-accent)] group-data-[display=block]/math:min-h-[116px]"
        />
        <div
          id="math-snippets"
          className="grid grid-cols-[repeat(15,minmax(0,1fr))] gap-1 max-[520px]:grid-cols-9"
          role="toolbar"
          aria-label="公式快捷输入"
        />
        <div
          id="math-preview"
          className="flex min-h-[54px] max-h-[170px] items-center-safe justify-center-safe overflow-auto rounded-[var(--ui-radius-sm)] border border-dashed border-[var(--ui-border2)] bg-[color-mix(in_srgb,var(--ui-code-bg)_45%,var(--ui-sheet))] px-3.5 py-2.5 text-[var(--ui-text)] [&>*]:m-auto"
          aria-live="polite"
        />
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <span id="math-pop-hint" className="text-[11.5px] leading-[1.4] text-[var(--ui-muted)]">
            Enter 应用 · 空格展开 \命令 · Esc 取消
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <Button id="math-edit-in-text" variant="outline" size="sm">
              在文中编辑
            </Button>
            <Button id="math-save" size="sm">
              应用
            </Button>
          </div>
        </div>
      </div>
    </>
  );
});

export function EditorStage() {
  const { onExternalPrimary, onExternalDiff, onExternalIgnore } = useAppShellHandlers();

  return (
    <main id="editor-stage" className="relative flex min-w-0 flex-1 flex-col">
      <div id="immersive-backdrop" aria-hidden="true" />
      <div id="immersive-lamp" aria-hidden="true" />
      <FsUnsupportedBanner />
      <div id="external-banner-root">
        <ExternalChangeBanner
          onPrimary={onExternalPrimary}
          onDiff={onExternalDiff}
          onIgnore={onExternalIgnore}
        />
      </div>
      <FindBar />
      <EditorPanesAndOverlays />
    </main>
  );
}
