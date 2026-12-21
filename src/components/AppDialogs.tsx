import { CommandPalette } from "./CommandPalette";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConflictDialog } from "./ConflictDialog";
import { HelpDialog } from "./HelpDialog";
import { HistoryDialog } from "./HistoryDialog";
import { InputDialog } from "./InputDialog";
import { ProgressDialog } from "./ProgressDialog";
import { PublishDialog } from "./PublishDialog";
import { SettingsDialog } from "./SettingsDialog";
import { UpdateDialog } from "./UpdateDialog";

export function AppDialogs() {
  return (
    <>
      <CommandPalette />
      <PublishDialog />
      <SettingsDialog />
      <HistoryDialog />
      <ConflictDialog />
      <ProgressDialog />
      <UpdateDialog />
      <HelpDialog />
      <ConfirmDialog />
      <InputDialog />
    </>
  );
}
