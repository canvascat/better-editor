import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { ContextMenuShortcut } from "@/components/ui/context-menu";
import { Kbd } from "@/components/ui/kbd";
import { mountReactIsland } from "@/ui/reactMount";

let root: HTMLDivElement;
let unmount: (() => void) | null = null;

beforeEach(() => {
  document.body.replaceChildren();
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  unmount?.();
  unmount = null;
});

describe("Kbd", () => {
  it("renders keycap variant by default with font-kbd and tabular-nums", () => {
    unmount = mountReactIsland(root, <Kbd>⌘⇧K</Kbd>);
    const kbd = root.querySelector("kbd")!;
    expect(kbd).not.toBeNull();
    expect(kbd.textContent).toBe("⌘⇧K");
    expect(kbd.classList.contains("font-kbd")).toBe(true);
    expect(kbd.classList.contains("tabular-nums")).toBe(true);
    expect(kbd.classList.contains("font-mono")).toBe(false);
    expect(kbd.classList.contains("border")).toBe(true);
    expect(kbd.classList.contains("bg-[var(--ui-hover)]")).toBe(true);
  });

  it("renders plain variant without border or background", () => {
    unmount = mountReactIsland(root, <Kbd variant="plain">⌘O</Kbd>);
    const kbd = root.querySelector("kbd")!;
    expect(kbd).not.toBeNull();
    expect(kbd.classList.contains("font-kbd")).toBe(true);
    expect(kbd.classList.contains("tabular-nums")).toBe(true);
    expect(kbd.classList.contains("font-mono")).toBe(false);
    expect(kbd.classList.contains("border")).toBe(false);
    expect(kbd.classList.contains("bg-[var(--ui-hover)]")).toBe(false);
  });

  it("renders ContextMenuShortcut as plain Kbd without font-mono", () => {
    unmount = mountReactIsland(root, <ContextMenuShortcut>F2</ContextMenuShortcut>);
    const kbd = root.querySelector("kbd")!;
    expect(kbd).not.toBeNull();
    expect(kbd.textContent).toBe("F2");
    expect(kbd.classList.contains("ml-auto")).toBe(true);
    expect(kbd.classList.contains("font-kbd")).toBe(true);
    expect(kbd.classList.contains("font-mono")).toBe(false);
    expect(kbd.classList.contains("border")).toBe(false);
  });
});
