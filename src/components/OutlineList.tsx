import { memo } from "react";
import { ListTree } from "lucide-react";
import { invokeOutlineItemClick } from "@/app/outlineDockController";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { useViewStore } from "@/store/useStore";

const LEVEL_BUTTON_CLASS: Record<number, string> = {
  1: "mt-2 mb-1 pl-2 font-[var(--font-editor)] text-[15px] leading-[1.55] font-semibold whitespace-normal break-words",
  2: "mt-1 pl-[18px] text-[13px] font-medium",
  3: "pl-8 text-[12.5px] font-normal text-[var(--ui-text2)]",
  4: "pl-[46px] text-xs font-normal text-muted-foreground",
};

export const OutlineList = memo(function OutlineList() {
  const { t } = useI18n();
  const items = useViewStore((s) => s.outlineItems);
  const emptyMode = useViewStore((s) => s.outlineEmptyMode);

  if (emptyMode === "large-file" || emptyMode === "empty") {
    return (
      <ul
        id="outline-list"
        className="outline-list m-0 flex min-h-0 min-w-0 flex-1 list-none flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain p-1.5"
        aria-label={t("sidebar.outlineLabel")}
      >
        <li className="flex flex-1 list-none">
          <Empty className="my-auto gap-2 px-3 py-6">
            <EmptyHeader className="gap-1.5">
              <EmptyMedia variant="icon">
                <ListTree aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="text-xs font-normal text-muted-foreground">
                {emptyMode === "large-file" ? "大文件已暂停大纲" : "当前文档暂无标题"}
              </EmptyTitle>
            </EmptyHeader>
          </Empty>
        </li>
      </ul>
    );
  }

  return (
    <ul
      id="outline-list"
      className="outline-list m-0 flex min-h-0 min-w-0 flex-1 list-none flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain p-1.5"
      aria-label={t("sidebar.outlineLabel")}
    >
      {items.map((h, index) => {
        const level = Math.min(4, Math.max(1, h.level));
        return (
          <li
            key={`${level}-${index}-${h.text}`}
            className={cn("list-none", `lv${level}`)}
            title={h.text}
            onClick={(e) => {
              if (e.target === e.currentTarget) invokeOutlineItemClick(index);
            }}
          >
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-auto min-h-[30px] w-full justify-start rounded-sm px-2 py-1 text-left leading-5 text-foreground hover:bg-accent active:bg-sheet active:text-primary",
                LEVEL_BUTTON_CLASS[level],
              )}
              onClick={() => invokeOutlineItemClick(index)}
            >
              <span className={cn("min-w-0 flex-1", level === 1 ? "break-words" : "truncate")}>
                {h.text}
              </span>
            </Button>
          </li>
        );
      })}
    </ul>
  );
});
