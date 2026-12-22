import { memo } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAppShellHandlers } from "./appShellHandlers";
import { ExternalChangeBanner } from "./ExternalChangeBanner";
import { FindBar } from "./FindBar";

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
        className="floating-menu math-popover hidden"
        role="dialog"
        aria-label="编辑数学公式"
      >
        <div className="math-pop-head">
          <span id="math-pop-title">LaTeX 公式</span>
          <span className="math-pop-hint">Ctrl+Enter 保存 · Esc 取消</span>
        </div>
        <Textarea
          id="math-input"
          rows={3}
          spellCheck={false}
          placeholder="输入 LaTeX 公式，例如 E = mc^2"
          aria-label="LaTeX 公式源码"
          className="min-h-[68px] font-mono text-xs"
        />
        <div id="math-preview" className="math-preview" aria-live="polite" />
        <div className="math-pop-foot">
          <Button id="math-cancel" variant="outline" size="sm">
            取消
          </Button>
          <Button id="math-save" size="sm">
            保存公式
          </Button>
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
