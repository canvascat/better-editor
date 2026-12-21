import { mountReactIsland } from "@/ui/reactMount";
import { TabBar } from "./TabBar";

export function mountTabBar(
  container: HTMLElement,
  handlers: { onActivate: (id: string) => void; onClose: (id: string) => void },
): () => void {
  return mountReactIsland(
    container,
    <TabBar containerEl={container} onActivate={handlers.onActivate} onClose={handlers.onClose} />,
  );
}
