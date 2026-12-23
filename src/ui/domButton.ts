import { buttonVariants, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 给指令式 DOM 按钮套上与 shadcn Button 相同的外观类名 */
export function styleAsButton(
  btn: HTMLButtonElement,
  opts: {
    variant?: ButtonProps["variant"];
    size?: ButtonProps["size"];
    className?: string;
  } = {},
): HTMLButtonElement {
  btn.type = "button";
  btn.className = cn(
    buttonVariants({
      variant: opts.variant ?? "default",
      size: opts.size ?? "default",
    }),
    opts.className,
  );
  return btn;
}
