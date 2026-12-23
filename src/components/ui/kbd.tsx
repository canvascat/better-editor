import * as React from "react";
import { cn } from "@/lib/utils";

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {
  variant?: "keycap" | "plain";
}

const KBD_VARIANTS: Record<NonNullable<KbdProps["variant"]>, string> = {
  keycap:
    "h-5 justify-center rounded-md border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-hover)] px-1.5 text-[11px] font-medium text-[var(--ui-text2)]",
  plain: "text-[11.5px] font-normal text-[var(--ui-muted)]",
};

const Kbd = React.forwardRef<HTMLElement, KbdProps>(
  ({ className, variant = "keycap", ...props }, ref) => (
    <kbd
      ref={ref}
      className={cn(
        "pointer-events-none inline-flex select-none items-center whitespace-nowrap font-kbd leading-none tracking-[0.04em] tabular-nums",
        KBD_VARIANTS[variant],
        className,
      )}
      {...props}
    />
  ),
);
Kbd.displayName = "Kbd";

export { Kbd };
