import type { UpdateInfo } from "../services/updater";
import { createStore } from "./createStore";

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  primaryText: string;
  secondaryText?: string;
  cancelText?: string;
  danger?: boolean;
  onCompare?: () => void;
}

export interface InputDialogOptions {
  title: string;
  label: string;
  value: string;
  placeholder?: string;
  validate?: (val: string) => string | null;
}

export type ConfirmChoice = "primary" | "secondary" | "cancel";

export interface UpdateDialogState {
  open: boolean;
  checking: boolean;
  busy: boolean;
  info: UpdateInfo | null;
}

export interface DialogState {
  confirm: {
    options: ConfirmDialogOptions;
    resolve: (choice: ConfirmChoice) => void;
  } | null;
  input: {
    options: InputDialogOptions;
    resolve: (value: string | null) => void;
  } | null;
  helpOpen: boolean;
  update: UpdateDialogState;
}

function createInitialDialogState(): DialogState {
  return {
    confirm: null,
    input: null,
    helpOpen: false,
    update: {
      open: false,
      checking: false,
      busy: false,
      info: null,
    },
  };
}

export const dialogStore = createStore<DialogState>(createInitialDialogState);

export function openConfirmModal(options: ConfirmDialogOptions): Promise<ConfirmChoice> {
  if (dialogStore.getState().confirm) return Promise.resolve("cancel");
  return new Promise<ConfirmChoice>((resolve) => {
    dialogStore.setState({ confirm: { options, resolve } });
  });
}

export function settleConfirmModal(choice: ConfirmChoice): void {
  const current = dialogStore.getState().confirm;
  if (!current) return;
  dialogStore.setState({ confirm: null });
  current.resolve(choice);
}

export function openInputModal(options: InputDialogOptions): Promise<string | null> {
  if (dialogStore.getState().input) {
    settleInputModal(null);
  }
  return new Promise<string | null>((resolve) => {
    dialogStore.setState({ input: { options, resolve } });
  });
}

export function settleInputModal(value: string | null): void {
  const current = dialogStore.getState().input;
  if (!current) return;
  dialogStore.setState({ input: null });
  current.resolve(value);
}

export function setHelpDialogOpen(helpOpen: boolean): void {
  dialogStore.setState({ helpOpen });
}

export function setUpdateDialogState(patch: Partial<UpdateDialogState>): void {
  dialogStore.setState((state) => ({
    update: { ...state.update, ...patch },
  }));
}

export function isConfirmOrInputDialogOpen(): boolean {
  const { confirm, input } = dialogStore.getState();
  return Boolean(confirm || input);
}

export function hasOpenModalDialog(): boolean {
  const { confirm, input, helpOpen, update } = dialogStore.getState();
  if (confirm || input || helpOpen || update.open) return true;
  return Boolean(document.querySelector('dialog[open], [role="dialog"][data-state="open"]'));
}
