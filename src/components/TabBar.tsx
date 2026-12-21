import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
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
      document.title = `${active.title}${pending ? " •" : ""} — Blue Editor`;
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
            className={`tab-item${isActive ? " active" : ""}`}
            role="tab"
            aria-selected={isActive}
            title={tab.path || tab.title}
            onClick={() => onActivate(tab.id)}
            onAuxClick={(e) => {
              if (e.button === 1) onClose(tab.id);
            }}
          >
            <span className="tab-title">{tab.title}</span>
            {pending && <span className="tab-dirty" />}
            <Button
              variant="ghost"
              size="icon-sm"
              className="tab-close h-4 w-4 p-0"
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
