import * as React from "react";
import { cn } from "@/lib/utils";

const ToggleGroup = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      role="group"
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md border border-border bg-secondary/70 p-0.5",
        className,
      )}
      {...props}
    />
  ),
);
ToggleGroup.displayName = "ToggleGroup";

export interface ToggleGroupItemProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
}

const ToggleGroupItem = React.forwardRef<HTMLButtonElement, ToggleGroupItemProps>(
  ({ className, active = false, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      aria-pressed={active}
      data-state={active ? "on" : "off"}
      className={cn(
        "inline-flex h-7 items-center justify-center gap-1 whitespace-nowrap rounded-sm px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50 [&.active]:bg-card [&.active]:text-foreground [&.active]:shadow-xs",
        active && "active bg-card text-foreground shadow-xs",
        className,
      )}
      {...props}
    />
  ),
);
ToggleGroupItem.displayName = "ToggleGroupItem";

export { ToggleGroup, ToggleGroupItem };
