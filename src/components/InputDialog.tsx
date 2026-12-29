import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { settleInputModal, useDialogStore, type InputDialogOptions } from "@/store";

function InputDialogBody({ options }: { options: InputDialogOptions }) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    field.focus();
    const dot = field.value.lastIndexOf(".");
    if (dot > 0) field.setSelectionRange(0, dot);
    else field.select();
  }, []);

  const submit = () => {
    const val = inputRef.current?.value ?? "";
    const err = options.validate ? options.validate(val) : null;
    if (err) {
      setError(err);
      inputRef.current?.focus();
      return;
    }
    settleInputModal(val);
  };

  return (
    <DialogContent
      id="input-dialog"
      hideClose
      overlayClassName="z-[60]"
      className="z-[60] max-w-[440px]"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        inputRef.current?.focus();
      }}
    >
      <DialogHeader>
        <DialogTitle id="input-title">{options.title}</DialogTitle>
      </DialogHeader>
      <div className="space-y-2">
        <label
          id="input-label"
          htmlFor="input-field"
          className="block text-xs text-muted-foreground"
        >
          {options.label}
        </label>
        <Input
          ref={inputRef}
          id="input-field"
          type="text"
          autoComplete="off"
          defaultValue={options.value}
          placeholder={options.placeholder || ""}
          onInput={() => {
            if (error) setError("");
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
        />
        <p
          id="input-error"
          role="alert"
          className={cn("text-xs text-destructive", !error && "hidden")}
        >
          {error}
        </p>
      </div>
      <DialogFooter>
        <Button id="input-btn-cancel" variant="outline" onClick={() => settleInputModal(null)}>
          {t("common.cancel")}
        </Button>
        <Button id="input-btn-ok" onClick={submit}>
          {t("common.confirm")}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

export function InputDialog() {
  const input = useDialogStore((s) => s.input);
  if (!input) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) settleInputModal(null);
      }}
    >
      <InputDialogBody
        key={`${input.options.title}:${input.options.value}`}
        options={input.options}
      />
    </Dialog>
  );
}
