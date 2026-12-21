import { AppDialogs } from "./AppDialogs";
import { EditorStage } from "./EditorStage";
import { Sidebar, TreeContextMenu } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";

export function App() {
  return (
    <>
      <div id="shell">
        <TopBar />
        <div id="workspace">
          <Sidebar />
          <EditorStage />
        </div>
        <StatusBar />
      </div>
      <TreeContextMenu />
      <div id="toast" className="toast hidden" popover="manual" role="status" aria-live="polite" />
      <AppDialogs />
    </>
  );
}
