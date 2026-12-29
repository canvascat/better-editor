import { ChangelogDialog } from "./ChangelogDialog";
import { CloudWorkspaceDialog } from "./CloudWorkspaceDialog";
import { CommandPalette } from "./CommandPalette";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConflictDialog } from "./ConflictDialog";
import { DiagramViewerDialog } from "./DiagramViewerDialog";
import { HelpDialog } from "./HelpDialog";
import { HistoryDialog } from "./HistoryDialog";
import { InputDialog } from "./InputDialog";
import { ProgressDialog } from "./ProgressDialog";
import { PublishDialog } from "./PublishDialog";
import { SettingsDialog } from "./SettingsDialog";
import { WorkspaceRestoreDialog } from "./WorkspaceRestoreDialog";

export function AppDialogs() {
  return (
    <>
      <CommandPalette />
      <CloudWorkspaceDialog />
      <PublishDialog />
      <SettingsDialog />
      <HistoryDialog />
      <ConflictDialog />
      <DiagramViewerDialog />
      <ProgressDialog />
      <HelpDialog />
      <ChangelogDialog />
      <ConfirmDialog />
      <WorkspaceRestoreDialog />
      <InputDialog />
    </>
  );
}
