import { BookOpen, Folder, Server } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WorkspaceKind } from "@/services/bridge";
import { SimpleIconsGitee, SimpleIconsGithub } from "./BrandIcons";

export function WorkspaceKindIcon({
  kind,
  className,
}: {
  kind: WorkspaceKind;
  className?: string;
}) {
  if (kind === "browser") {
    return (
      <BookOpen
        data-ws-icon="browser"
        className={cn("size-3.5 shrink-0 text-[var(--ui-text2)]", className)}
        strokeWidth={1.75}
        aria-hidden="true"
      />
    );
  }
  if (kind === "github") {
    return (
      <SimpleIconsGithub
        data-ws-icon="github"
        className={cn("size-3.5 shrink-0 text-[var(--ui-text2)]", className)}
      />
    );
  }
  if (kind === "gitee") {
    return (
      <SimpleIconsGitee
        data-ws-icon="gitee"
        className={cn("size-3.5 shrink-0 text-[var(--ui-text2)]", className)}
      />
    );
  }
  if (kind === "webdav") {
    return (
      <Server
        data-ws-icon="webdav"
        className={cn("size-3.5 shrink-0 text-[var(--ui-text2)]", className)}
        strokeWidth={1.75}
        aria-hidden="true"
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
