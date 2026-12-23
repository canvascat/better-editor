import { AppDialogs } from "./AppDialogs";
import { EditorStage } from "./EditorStage";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";

export function App() {
  return (
    <>
      <div id="shell" className="flex h-full flex-col">
        <TopBar />
        <div id="workspace" className="flex min-h-0 flex-1">
          <Sidebar />
          <EditorStage />
        </div>
        <StatusBar />
      </div>
      <div
        id="doc-loading-bar"
        className="doc-loading hidden"
        hidden
        role="status"
        aria-live="polite"
      >
        <span className="doc-loading-spinner" aria-hidden="true" />
        <span id="doc-loading-label">正在加载较长文档…</span>
      </div>
      <div id="toast" className="toast hidden" popover="manual" role="status" aria-live="polite" />
      <AppDialogs />
    </>
  );
}
