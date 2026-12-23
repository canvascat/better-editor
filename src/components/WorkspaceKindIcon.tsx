import { Folder } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WorkspaceKind } from "@/services/bridge";
import { SimpleIconsGithub } from "./BrandIcons";

export function WorkspaceKindIcon({
  kind,
  className,
}: {
  kind: WorkspaceKind;
  className?: string;
}) {
  if (kind === "github") {
    return (
      <SimpleIconsGithub
        data-ws-icon="github"
        className={cn("size-3.5 shrink-0 text-[var(--ui-text2)]", className)}
      />
    );
  }
  return (
    <Folder
      data-ws-icon="local"
      className={cn("size-3.5 shrink-0 text-[var(--ui-muted)]", className)}
      strokeWidth={1.75}
      aria-hidden="true"
    />
  );
}
