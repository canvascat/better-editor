import { Folder } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WorkspaceKind } from "@/services/bridge";

export function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      data-ws-icon="github"
      className={cn("size-3.5 shrink-0", className)}
    >
      <path d="M12 .5C5.648.5.5 5.648.5 12c0 5.084 3.292 9.395 7.86 10.916.575.106.785-.25.785-.555 0-.273-.01-1.178-.015-2.138-3.198.695-3.873-1.356-3.873-1.356-.523-1.328-1.276-1.682-1.276-1.682-1.044-.713.079-.699.079-.699 1.154.081 1.761 1.185 1.761 1.185 1.026 1.758 2.692 1.25 3.347.956.104-.743.402-1.25.731-1.537-2.553-.29-5.237-1.277-5.237-5.684 0-1.255.448-2.281 1.184-3.086-.119-.29-.513-1.46.112-3.044 0 0 .966-.309 3.164 1.179a11.01 11.01 0 0 1 2.88-.387c.977.004 1.962.132 2.881.387 2.196-1.488 3.16-1.179 3.16-1.179.627 1.584.233 2.754.114 3.044.738.805 1.183 1.831 1.183 3.086 0 4.418-2.688 5.39-5.249 5.675.413.356.781 1.057.781 2.13 0 1.538-.014 2.778-.014 3.155 0 .308.207.667.791.554C20.212 21.391 23.5 17.082 23.5 12 23.5 5.648 18.352.5 12 .5Z" />
    </svg>
  );
}

export function WorkspaceKindIcon({
  kind,
  className,
}: {
  kind: WorkspaceKind;
  className?: string;
}) {
  if (kind === "github") {
    return <GitHubIcon className={cn("text-[var(--ui-text2)]", className)} />;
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
