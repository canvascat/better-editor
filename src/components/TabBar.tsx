import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { APP_NAME } from "@/appInfo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useTabsStore } from "@/store";

export interface TabBarProps {
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  containerEl?: HTMLElement | null;
}

export function TabBar({ onActivate, onClose, containerEl }: TabBarProps) {
  const tabs = useTabsStore((s) => s.tabs);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  // 订阅 revision，使就地修改 tab.dirty / tab.title / tab.missingOnDisk 后也能及时刷新
  useTabsStore((s) => s.revision);
  const lastActiveRef = useRef<string>("");
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const active = tabs.find((t) => t.id === activeTabId);
    if (active) {
      const pending = active.dirty || active.missingOnDisk;
      document.title = `${active.title}${pending ? " •" : ""} — ${APP_NAME}`;
    }
  });

  useEffect(() => {
    if (lastActiveRef.current === activeTabId) return;
    lastActiveRef.current = activeTabId;
    const item = activeItemRef.current;
    const bar = containerEl ?? item?.parentElement;
    if (!item || !bar) return;
    bar.dataset.activeId = activeTabId;
    const bounds = bar.getBoundingClientRect();
    const rect = item.getBoundingClientRect();
    if (rect.left < bounds.left || rect.right > bounds.right) {
      item.scrollIntoView({ inline: "nearest", block: "nearest" });
    }
  }, [activeTabId, containerEl]);

  return (
    <>
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const pending = Boolean(tab.dirty || tab.missingOnDisk);
        return (
          <div
            key={tab.id}
            ref={isActive ? activeItemRef : undefined}
            className={cn(
              "tab-item group relative inline-flex h-[31px] max-w-[196px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--ui-radius-md)] bg-transparent pr-[30px] pl-[13px] text-[12.5px] text-[var(--ui-text2)] transition-[background-color,color,box-shadow,scale] duration-150 hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)]",
              isActive &&
                "active bg-[var(--ui-sheet)] font-semibold text-[var(--ui-heading)] shadow-[0_0_0_1px_var(--ui-sheet-edge),0_2px_4px_var(--ui-hover)]",
            )}
            role="tab"
            aria-selected={isActive}
            title={tab.path || tab.title}
            onClick={() => onActivate(tab.id)}
            onAuxClick={(e) => {
              if (e.button === 1) onClose(tab.id);
            }}
          >
            <span className="tab-title truncate">{tab.title}</span>
            {pending && (
              <span className="tab-dirty pointer-events-none absolute top-1/2 right-2.5 size-1.5 -translate-y-1/2 rounded-full bg-[var(--ui-accent)] shadow-[0_0_0_3px_var(--ui-accent-soft)] transition-[opacity,scale] duration-150 group-hover:scale-50 group-hover:opacity-0 group-focus-within:scale-50 group-focus-within:opacity-0" />
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className={cn(
                "tab-close absolute top-1/2 right-1 inline-flex size-[18px] -translate-y-1/2 items-center justify-center rounded-[var(--ui-radius-xs)] border-0 bg-transparent p-0 text-[13px] leading-none text-[var(--ui-muted)] transition-[opacity,scale,background-color,color] duration-150 hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)]",
                isActive && !pending
                  ? "pointer-events-auto scale-100 opacity-100"
                  : "pointer-events-none scale-80 opacity-0 group-hover:pointer-events-auto group-hover:scale-100 group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:scale-100 focus-visible:opacity-100",
              )}
              title="关闭标签页"
              aria-label="关闭标签页"
              onClick={(e) => {
                e.stopPropagation();
                onClose(tab.id);
              }}
            >
              <X className="ui-ico" size={11} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </div>
        );
      })}
    </>
  );
}
