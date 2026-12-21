import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface NativeSelectProps extends React.ComponentProps<"select"> {
  wrapperClassName?: string;
}

const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, wrapperClassName, children, ...props }, ref) => (
    <span className={cn("relative inline-flex w-fit items-center", wrapperClassName)}>
      <select
        ref={ref}
        className={cn(
          "h-8 w-full appearance-none rounded-md border border-input bg-card pr-7 pl-2.5 text-xs text-foreground shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-muted-foreground"
        aria-hidden="true"
      />
    </span>
  ),
);
NativeSelect.displayName = "NativeSelect";

const NativeSelectOption = React.forwardRef<HTMLOptionElement, React.ComponentProps<"option">>(
  ({ className, ...props }, ref) => <option ref={ref} className={className} {...props} />,
);
NativeSelectOption.displayName = "NativeSelectOption";

const NativeSelectOptGroup = React.forwardRef<
  HTMLOptGroupElement,
  React.ComponentProps<"optgroup">
>(({ className, ...props }, ref) => <optgroup ref={ref} className={className} {...props} />);
NativeSelectOptGroup.displayName = "NativeSelectOptGroup";

export { NativeSelect, NativeSelectOption, NativeSelectOptGroup };
