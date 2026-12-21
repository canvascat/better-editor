import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

const roots = new WeakMap<Element, Root>();

export function flushReactUpdate(fn: () => void): void {
  flushSync(fn);
}

export function mountReactIsland(container: Element, node: ReactNode): () => void {
  const existing = roots.get(container);
  if (existing) {
    existing.unmount();
    roots.delete(container);
  }
  const root = createRoot(container);
  roots.set(container, root);
  flushSync(() => {
    root.render(node);
  });
  return () => {
    if (roots.get(container) === root) {
      roots.delete(container);
      root.unmount();
    }
  };
}
