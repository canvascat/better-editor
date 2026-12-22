import { memo } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const FindBar = memo(function FindBar() {
  return (
    <div
      id="findbar"
      className="absolute top-2.5 right-4 z-40 flex items-center gap-[5px] rounded-[var(--ui-radius-md)] border border-[var(--ui-border2)] bg-[var(--ui-float)] px-2 py-1.5 [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)] [box-shadow:var(--ui-inner-highlight),var(--ui-shadow-md)] hidden"
      role="region"
      aria-label="页内查找与替换"
    >
      <Input
        id="find-input"
        type="search"
        placeholder="查找…"
        aria-label="查找关键词"
        className="h-7 w-[132px] text-xs"
      />
      <Badge
        variant="secondary"
        id="find-count"
        className="min-w-[38px] text-center font-mono text-[11.5px] font-normal text-[var(--ui-muted)] tabular-nums"
      >
        0/0
      </Badge>
      <Button id="find-prev" variant="ghost" size="icon-sm" title="上一个" aria-label="上一个">
        <ChevronUp className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <Button id="find-next" variant="ghost" size="icon-sm" title="下一个" aria-label="下一个">
        <ChevronDown className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <Input
        id="replace-input"
        type="text"
        placeholder="替换为…"
        aria-label="替换文本"
        className="h-7 w-[132px] text-xs"
      />
      <Button id="replace-one" variant="outline" size="sm" className="h-7 px-2 text-xs">
        替换
      </Button>
      <Button id="replace-all" variant="outline" size="sm" className="h-7 px-2 text-xs">
        全部
      </Button>
      <Button
        id="find-close"
        variant="ghost"
        size="icon-sm"
        title="关闭 (Esc)"
        aria-label="关闭查找条"
      >
        <X className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
      </Button>
    </div>
  );
});
