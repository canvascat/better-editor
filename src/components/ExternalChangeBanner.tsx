import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { useTabsStore } from "@/store";

export interface ExternalChangeBannerProps {
  onPrimary: () => void;
  onDiff: () => void;
  onIgnore: () => void;
}

export function ExternalChangeBanner({ onPrimary, onDiff, onIgnore }: ExternalChangeBannerProps) {
  const { t } = useI18n();
  const tabs = useTabsStore((s) => s.tabs);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  useTabsStore((s) => s.revision);

  const tab = activeTabId ? tabs.find((t) => t.id === activeTabId) : undefined;
  const kind = tab?.externalChange ?? null;
  const title = tab?.title ?? "";
  const message =
    kind === "removed"
      ? t("banner.extRemoved", { title })
      : kind === "modified"
        ? tab?.dirty
          ? t("banner.extModifiedDirty", { title })
          : t("banner.extModifiedClean", { title })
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
          {kind === "removed" ? t("banner.extResave") : t("banner.extReload")}
        </Button>
        <Button
          id="ext-btn-diff"
          size="sm"
          variant="outline"
          className={cn(kind === "removed" && "hidden")}
          onClick={onDiff}
        >
          {t("common.compareDiff")}
        </Button>
        <Button id="ext-btn-ignore" size="sm" variant="outline" onClick={onIgnore}>
          {t("common.ignore")}
        </Button>
      </span>
    </div>
  );
}
