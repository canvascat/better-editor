import type { ReactNode, RefObject } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export const SETTINGS_SECTION_CLASS = "set-section flex flex-col";
export const SETTINGS_SECTION_TITLE_CLASS =
  "set-section-title m-0 mb-2 px-1 text-[12px] font-medium text-[var(--ui-muted)]";
export const SETTINGS_CARD_CLASS =
  "overflow-hidden rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] divide-y divide-[color-mix(in_srgb,var(--ui-border)_68%,transparent)]";

export function SettingsGroupCard({
  title,
  titleId,
  children,
  className,
  compact = false,
}: {
  title?: string;
  titleId?: string;
  children: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <section
      className={cn(SETTINGS_SECTION_CLASS, className)}
      aria-labelledby={title ? titleId : undefined}
    >
      {title && (
        <h3
          id={titleId}
          className={cn(SETTINGS_SECTION_TITLE_CLASS, compact && "mb-1.5 px-0.5 text-[11.5px]")}
        >
          {title}
        </h3>
      )}
      <div className={SETTINGS_CARD_CLASS}>{children}</div>
    </section>
  );
}

export function SettingsRow({
  title,
  titleId,
  description,
  descriptionId,
  htmlFor,
  children,
  className,
  compact = false,
  stacked = false,
}: {
  title: ReactNode;
  titleId?: string;
  description?: ReactNode;
  descriptionId?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
  compact?: boolean;
  stacked?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4",
        compact ? "min-h-[44px] px-3 py-2.5" : "min-h-[52px] px-4 py-3",
        stacked
          ? "flex-col items-stretch gap-2"
          : "max-sm:flex-col max-sm:items-start max-sm:gap-2.5",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {htmlFor ? (
          <Label
            htmlFor={htmlFor}
            id={titleId}
            className={cn(
              "font-normal text-[var(--ui-text)]",
              compact ? "text-[13px]" : "text-[13.5px]",
            )}
          >
            {title}
          </Label>
        ) : (
          <span
            id={titleId}
            className={cn(
              "font-normal text-[var(--ui-text)]",
              compact ? "text-[13px]" : "text-[13.5px]",
            )}
          >
            {title}
          </span>
        )}
        {description && (
          <small
            id={descriptionId}
            className={cn(
              "leading-relaxed text-[var(--ui-muted)]",
              compact ? "text-[11.5px]" : "text-[12px]",
            )}
          >
            {description}
          </small>
        )}
      </div>
      <div
        className={cn(
          "flex shrink-0 gap-2",
          stacked
            ? "w-full flex-col items-stretch gap-2.5"
            : "items-center max-sm:w-full max-sm:justify-end",
        )}
      >
        {children}
      </div>
    </div>
  );
}

// 视觉与 macOS 原生开关一致，保留真实 checkbox 以兼容 .checked / .disabled / 原生 change 事件
export function SettingsToggle({
  id,
  inputRef,
  title,
  description,
  descriptionId,
  compact = false,
  defaultChecked,
  disabled,
}: {
  id: string;
  inputRef: RefObject<HTMLInputElement | null>;
  title: string;
  description?: string;
  descriptionId?: string;
  compact?: boolean;
  defaultChecked?: boolean;
  disabled?: boolean;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex min-h-[50px] cursor-pointer items-center justify-between gap-4 px-4 transition-colors hover:bg-[color-mix(in_srgb,var(--ui-text)_2.5%,transparent)]",
        compact ? "py-2.5" : "py-3",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="text-[13.5px] font-normal text-[var(--ui-text)]">{title}</strong>
        {description && (
          <small id={descriptionId} className="text-[12px] leading-relaxed text-[var(--ui-muted)]">
            {description}
          </small>
        )}
      </span>
      <span className="relative inline-flex shrink-0 items-center">
        <input
          id={id}
          ref={inputRef}
          type="checkbox"
          defaultChecked={defaultChecked}
          disabled={disabled}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="h-[22px] w-[38px] rounded-full bg-[color-mix(in_srgb,var(--ui-text)_16%,transparent)] transition-colors peer-checked:bg-[var(--ui-accent)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--ui-accent)]/35 peer-disabled:opacity-50"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0.5 size-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform peer-checked:translate-x-4"
        />
      </span>
    </label>
  );
}

// 与 SettingsToggle 视觉一致的 role="switch" 按钮行，供右下角浮层复用并兼容 aria-checked / .click()
export function SettingsSwitchRow({
  id,
  title,
  description,
  checked,
  compact = true,
  onCheckedChange,
}: {
  id: string;
  title: string;
  description?: string;
  checked: boolean;
  compact?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "writing-switch flex w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent text-left transition-colors hover:bg-[color-mix(in_srgb,var(--ui-text)_2.5%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35",
        compact ? "min-h-[44px] px-3 py-2" : "min-h-[50px] px-4 py-3",
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong
          className={cn(
            "font-normal text-[var(--ui-text)]",
            compact ? "text-[13px]" : "text-[13.5px]",
          )}
        >
          {title}
        </strong>
        {description && (
          <small
            className={cn(
              "leading-snug text-[var(--ui-muted)]",
              compact ? "text-[11.5px]" : "text-[12px]",
            )}
          >
            {description}
          </small>
        )}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors",
          checked
            ? "bg-[var(--ui-accent)]"
            : "bg-[color-mix(in_srgb,var(--ui-text)_16%,transparent)]",
        )}
      >
        <span
          className={cn(
            "pointer-events-none absolute left-0.5 size-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform",
            checked && "translate-x-4",
          )}
        />
      </span>
    </button>
  );
}
