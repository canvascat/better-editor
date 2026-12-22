import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTabsStore } from "@/store";

export interface ExternalChangeBannerProps {
  onPrimary: () => void;
  onDiff: () => void;
  onIgnore: () => void;
}

export function ExternalChangeBanner({ onPrimary, onDiff, onIgnore }: ExternalChangeBannerProps) {
  const tabs = useTabsStore((s) => s.tabs);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  useTabsStore((s) => s.revision);

  const tab = activeTabId ? tabs.find((t) => t.id === activeTabId) : undefined;
  const kind = tab?.externalChange ?? null;
  const message =
    kind === "removed"
      ? `「${tab?.title ?? ""}」在磁盘上已被外部移动或删除`
      : kind === "modified"
        ? `「${tab?.title ?? ""}」在外部被修改${tab?.dirty ? "，当前文档有未保存改动" : "，尚未刷新"}`
        : "";

  return (
    <div
      id="external-change-banner"
      role="status"
      aria-live="polite"
      data-kind={kind ?? undefined}
      className={cn(
        "flex flex-none items-center gap-2.5 border-b border-[var(--ui-border2)] bg-[var(--ui-accent-soft)] px-3.5 py-[5px] text-[12.5px] leading-[1.6] text-[var(--ui-text)] data-[kind=removed]:bg-[color-mix(in_srgb,var(--ui-warn)_12%,transparent)]",
        !kind && "hidden",
      )}
    >
      <span id="external-change-text" className="min-w-0 flex-1 truncate">
        {message}
      </span>
      <span className="ecb-actions flex shrink-0 items-center gap-1.5">
        <Button
          id="ext-btn-primary"
          size="sm"
          variant="outline"
          className="border-[color-mix(in_srgb,var(--ui-accent)_35%,var(--ui-border))] text-[var(--ui-accent)]"
          onClick={onPrimary}
        >
          {kind === "removed" ? "重新保存" : "加载磁盘版本"}
        </Button>
        <Button
          id="ext-btn-diff"
          size="sm"
          variant="outline"
          className={cn(kind === "removed" && "hidden")}
          onClick={onDiff}
        >
          对比差异
        </Button>
        <Button id="ext-btn-ignore" size="sm" variant="outline" onClick={onIgnore}>
          忽略
        </Button>
      </span>
    </div>
  );
}
