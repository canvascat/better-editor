import { CloudWorkspaceDialog } from "./CloudWorkspaceDialog";
import { CommandPalette } from "./CommandPalette";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConflictDialog } from "./ConflictDialog";
import { HelpDialog } from "./HelpDialog";
import { HistoryDialog } from "./HistoryDialog";
import { InputDialog } from "./InputDialog";
import { ProgressDialog } from "./ProgressDialog";
import { PublishDialog } from "./PublishDialog";
import { SettingsDialog } from "./SettingsDialog";

export function AppDialogs() {
  return (
    <>
      <CommandPalette />
      <CloudWorkspaceDialog />
      <PublishDialog />
      <SettingsDialog />
      <HistoryDialog />
      <ConflictDialog />
      <ProgressDialog />
      <HelpDialog />
      <ConfirmDialog />
      <InputDialog />
    </>
  );
}
