import { mountReactIsland } from "@/ui/reactMount";
import { ExternalChangeBanner, type ExternalChangeBannerProps } from "./ExternalChangeBanner";

export function mountExternalBanner(
  container: HTMLElement,
  handlers: ExternalChangeBannerProps,
): () => void {
  return mountReactIsland(
    container,
    <ExternalChangeBanner
      onPrimary={handlers.onPrimary}
      onDiff={handlers.onDiff}
      onIgnore={handlers.onIgnore}
    />,
  );
}
