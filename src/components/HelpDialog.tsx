import { useLayoutEffect, useRef, useState } from "react";
import {
  AlignCenter,
  Bold,
  Check,
  Code2,
  Columns2,
  Copy,
  ExternalLink,
  FilePlus2,
  FileText,
  History,
  Image as ImageIcon,
  LayoutPanelLeft,
  Palette,
  PanelLeft,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Sparkles,
  Table2,
  Target,
  Terminal,
  Type,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { setHelpDialogOpen, useDialogStore } from "@/store";
import { getHelpDeps, getHelpGroups, type HelpGroup } from "@/ui/helpDialog";
import { copyProjectRecommendation, openProjectRepo } from "@/ui/projectShare";
import type { IconName } from "@/utils/icons";

const GROUP_LABELS: { id: HelpGroup; label: string }[] = [
  { id: "write", label: "写作与编辑" },
  { id: "focus", label: "专注与排版" },
  { id: "publish", label: "发布与导出" },
  { id: "efficiency", label: "效率与更新" },
];

const LUCIDE_MAP: Partial<Record<IconName, LucideIcon>> = {
  edit: PenLine,
  plus: Plus,
  bold: Bold,
  table: Table2,
  image: ImageIcon,
  code: Code2,
  split: Columns2,
  search: Search,
  layout: LayoutPanelLeft,
  file: FileText,
  focus: Target,
  typewriter: AlignCenter,
  typography: Type,
  check: Check,
  sidebar: PanelLeft,
  publish: Send,
  card: Sparkles,
  copy: Copy,
  settings: Settings,
  refresh: RefreshCw,
  filePlus: FilePlus2,
  command: Terminal,
  history: History,
  palette: Palette,
  external: ExternalLink,
};

function HelpDialogBody() {
  const [group, setGroup] = useState<HelpGroup>("write");
  const [filter, setFilter] = useState("");
  const filterRef = useRef<HTMLInputElement>(null);
  const groups = getHelpGroups();
  const q = filter.trim().toLowerCase();

  useLayoutEffect(() => {
    filterRef.current?.focus();
  }, []);

  const visibleEntries = GROUP_LABELS.map(({ id }) => {
    const cards = groups[id].filter(
      (card) => !q || `${card.name} ${card.desc} ${card.kbd || ""}`.toLowerCase().includes(q),
    );
    return { id, cards };
  });
  const total = visibleEntries.reduce((sum, entry) => sum + entry.cards.length, 0);

  return (
    <DialogContent
      id="help-dialog"
      className="flex max-h-[85vh] max-w-3xl flex-col gap-3 overflow-hidden"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        filterRef.current?.focus();
      }}
    >
      <DialogHeader>
        <DialogTitle id="help-title">功能说明与快捷键速查</DialogTitle>
      </DialogHeader>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          ref={filterRef}
          id="help-filter"
          type="search"
          autoComplete="off"
          placeholder="输入关键词秒查：打字机 / PDF / 更新 / 专注…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="flex-1"
        />
        <Tabs value={group} onValueChange={(v) => setGroup(v as HelpGroup)}>
          <TabsList>
            {GROUP_LABELS.map((item) => (
              <TabsTrigger key={item.id} value={item.id} className="htab" data-help={item.id}>
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {visibleEntries.map(({ id, cards }) => {
          const isHidden = q ? cards.length === 0 : id !== group;
          return (
            <div key={id} id={`help-pane-${id}`} className={cn(isHidden && "hidden")}>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {cards.map((card) => {
                  const Icon = LUCIDE_MAP[card.icon] ?? FileText;
                  return (
                    <div
                      key={card.name}
                      className="flex flex-col justify-between gap-2 rounded-md border border-border bg-background/80 p-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                          <span className="inline-flex h-6 w-6 items-center justify-center rounded-sm bg-secondary text-primary">
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <span>{card.name}</span>
                        </div>
                        <p className="text-xs leading-relaxed text-muted-foreground">{card.desc}</p>
                      </div>
                      {(card.kbd || card.try) && (
                        <div className="flex items-center justify-between gap-2 pt-1">
                          {card.kbd ? (
                            <Badge
                              variant="secondary"
                              className="font-mono text-[11px] font-normal"
                            >
                              {card.kbd}
                            </Badge>
                          ) : (
                            <span />
                          )}
                          {card.try && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-xs"
                              onClick={card.try}
                            >
                              {card.tryLabel || "试一下"}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        <div
          id="help-empty"
          className={cn("py-10 text-center text-sm text-muted-foreground", total > 0 && "hidden")}
        >
          没有匹配的说明，换个关键词试试
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-secondary/50 px-3 py-2 text-xs text-muted-foreground">
        <span>觉得 Blue Editor 顺手？欢迎到 GitHub 点个 Star，或推荐给身边写 Markdown 的朋友</span>
        <div className="flex items-center gap-1.5">
          <Button id="help-star" size="sm" variant="outline" onClick={() => void openProjectRepo()}>
            给个 Star
          </Button>
          <Button
            id="help-share"
            size="sm"
            variant="outline"
            onClick={() => void copyProjectRecommendation((msg) => getHelpDeps()?.showToast(msg))}
          >
            复制推荐文案
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>每项右侧可点「试一下 / 打开」直达功能 · F1 随时唤起</span>
        <Button size="sm" variant="outline" onClick={() => setHelpDialogOpen(false)}>
          关闭
        </Button>
      </div>
    </DialogContent>
  );
}

export function HelpDialog() {
  const open = useDialogStore((s) => s.helpOpen);
  if (!open) return null;

  return (
    <Dialog open onOpenChange={(next) => setHelpDialogOpen(next)}>
      <HelpDialogBody />
    </Dialog>
  );
}
