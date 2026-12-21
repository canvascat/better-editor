import { ConfirmDialog } from "./ConfirmDialog";
import { HelpDialog } from "./HelpDialog";
import { InputDialog } from "./InputDialog";
import { UpdateDialog } from "./UpdateDialog";

export function AppDialogs() {
  return (
    <>
      <UpdateDialog />
      <HelpDialog />
      <ConfirmDialog />
      <InputDialog />
    </>
  );
}
