import { describe, expect, it } from "vite-plus/test";
import { buttonVariants } from "@/components/ui/button";
import { styleAsButton } from "../domButton";

describe("styleAsButton", () => {
  it("applies the same shadcn button classes as Button", () => {
    const btn = document.createElement("button");
    styleAsButton(btn, { variant: "outline", size: "sm", className: "ws-open-btn" });

    expect(btn.type).toBe("button");
    expect(btn.className).toContain("ws-open-btn");
    expect(btn.className).toContain("inline-flex");
    expect(btn.className).toContain("border-border");
    expect(btn.className).toContain("h-7");
    expect(buttonVariants({ variant: "outline", size: "sm" })).toContain("border-border");
  });
});
