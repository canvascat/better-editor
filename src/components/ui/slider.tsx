import * as React from "react";
import { cn } from "@/lib/utils";

const Slider = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type = "range", ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        "h-1.5 w-full cursor-pointer appearance-none rounded-full bg-secondary accent-primary transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  ),
);
Slider.displayName = "Slider";

export { Slider };
