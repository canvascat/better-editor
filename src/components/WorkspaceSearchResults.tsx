import { memo } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { useI18n } from "@/i18n";
import { useWorkspaceStore } from "@/store/useStore";
import { openWorkspaceSearchHit } from "@/ui/fileTree";

export const WorkspaceSearchMeta = memo(function WorkspaceSearchMeta() {
  const { t } = useI18n();
  const status = useWorkspaceStore((s) => s.search.status);
  const metaText = useWorkspaceStore((s) => s.search.metaText);

  return (
    <div id="ws-search-meta" className="search-meta mt-[5px] text-[11.5px] text-muted-foreground">
      {status === "idle" ? t("sidebar.searchIdle") : metaText}
    </div>
  );
});

export const WorkspaceSearchResults = memo(function WorkspaceSearchResults() {
  const search = useWorkspaceStore((s) => s.search);

  if (search.status === "empty") {
    return (
      <ul id="ws-search-results" className="search-list m-0 flex flex-1 list-none flex-col p-1.5">
        <li className="flex flex-1 list-none">
          <Empty className="my-auto gap-2 px-3 py-6">
            <EmptyHeader className="gap-1.5">
              <EmptyMedia variant="icon">
                <Search aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="text-xs font-medium">没有找到匹配的内容</EmptyTitle>
              <EmptyDescription className="text-xs">试试更短的关键词</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </li>
      </ul>
    );
  }

  return (
    <ul id="ws-search-results" className="search-list m-0 flex flex-1 list-none flex-col p-1.5">
      {search.status === "results" &&
        search.hits.map((hit, idx) => (
          <li
            key={`${hit.path}:${hit.line}:${idx}`}
            className="search-hit list-none border-b border-border last:border-b-0"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                void openWorkspaceSearchHit(hit, search.requestId, search.query);
              }
            }}
          >
            <Button
              variant="ghost"
              size="sm"
              className="flex h-auto w-full flex-col items-stretch gap-0.5 rounded-sm px-2 py-1.5 text-left font-normal whitespace-normal hover:bg-accent"
              onClick={() => void openWorkspaceSearchHit(hit, search.requestId, search.query)}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-primary">
                <span className="min-w-0 truncate">{hit.relPath}</span>
                <span className="shrink-0 font-mono text-[11px] font-normal">:{hit.line}</span>
              </div>
              <div className="line-clamp-2 text-xs text-[var(--ui-text2)]">{hit.snippet}</div>
            </Button>
          </li>
        ))}
    </ul>
  );
});
