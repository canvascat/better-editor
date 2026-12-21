// 通用皮肤化确认弹窗与输入弹窗（由 React + shadcn/ui Dialog 承载）

import { ensureAppDialogsMounted } from "../components/mountAppDialogs";
import {
  openConfirmModal,
  openInputModal,
  type ConfirmChoice,
  type ConfirmDialogOptions,
  type InputDialogOptions,
} from "../store/dialogStore";
import { flushReactUpdate } from "./reactMount";

export type { ConfirmChoice, ConfirmDialogOptions, InputDialogOptions };

export function showConfirmDialog(opts: ConfirmDialogOptions): Promise<ConfirmChoice> {
  ensureAppDialogsMounted();
  let promise!: Promise<ConfirmChoice>;
  flushReactUpdate(() => {
    promise = openConfirmModal(opts);
  });
  return promise;
}

export function showInputDialog(opts: InputDialogOptions): Promise<string | null> {
  ensureAppDialogsMounted();
  let promise!: Promise<string | null>;
  flushReactUpdate(() => {
    promise = openInputModal(opts);
  });
  return promise;
}
