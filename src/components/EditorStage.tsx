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
        className="math-popover hidden"
        role="dialog"
        aria-labelledby="math-pop-title"
      >
        <span id="math-pop-title" className="sr-only">
          LaTeX 公式
        </span>
        <Textarea
          id="math-input"
          rows={4}
          spellCheck={false}
          placeholder="输入 LaTeX 公式，例如 E = mc^2"
          aria-label="LaTeX 公式源码"
          aria-describedby="math-pop-hint"
          className="math-pop-input"
        />
        <div
          id="math-snippets"
          className="math-snippets"
          role="toolbar"
          aria-label="公式快捷输入"
        />
        <div id="math-preview" className="math-preview" aria-live="polite" />
        <div className="math-pop-foot">
          <span id="math-pop-hint" className="math-pop-hint">
            Enter 应用 · 空格展开 \命令 · Esc 取消
          </span>
          <div className="math-pop-actions">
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
