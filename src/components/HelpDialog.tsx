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
  Keyboard,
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
  Star,
  Table2,
  Target,
  Terminal,
  Type,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { setHelpDialogOpen, useDialogStore } from "@/store";
import { closeHelpDialog, getHelpDeps, getHelpGroups, type HelpGroup } from "@/ui/helpDialog";
import { copyProjectRecommendation, openProjectRepo } from "@/ui/projectShare";
import type { IconName } from "@/utils/icons";
import { SettingsGroupCard, SettingsRow } from "./SettingsPrimitives";

interface HelpNavItem {
  id: HelpGroup;
  label: string;
  icon: LucideIcon;
}

const GROUP_LABELS: HelpNavItem[] = [
  { id: "write", label: "写作与编辑", icon: PenLine },
  { id: "focus", label: "专注与排版", icon: Target },
  { id: "publish", label: "发布与导出", icon: Send },
  { id: "efficiency", label: "效率与更新", icon: Sparkles },
];

const GROUP_TITLE_MAP: Record<HelpGroup, string> = {
  write: "写作与编辑",
  focus: "专注与排版",
  publish: "发布与导出",
  efficiency: "效率与更新",
};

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

const PAGE_TITLE_CLASS =
  "m-0 text-[18px] leading-tight font-semibold tracking-tight text-[var(--ui-heading)]";

function HelpDialogBody({
  filter,
  setFilter,
}: {
  filter: string;
  setFilter: (value: string) => void;
}) {
  const [group, setGroup] = useState<HelpGroup>("write");
  const filterRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const groups = getHelpGroups();
  const q = filter.trim().toLowerCase();
  const isSearching = q.length > 0;

  useLayoutEffect(() => {
    setFilter("");
    filterRef.current?.focus();
  }, [setFilter]);

  const visibleEntries = GROUP_LABELS.map(({ id, label }) => {
    const cards = groups[id].filter(
      (card) => !q || `${card.name} ${card.desc} ${card.kbd || ""}`.toLowerCase().includes(q),
    );
    return { id, label, cards };
  });
  const total = visibleEntries.reduce((sum, entry) => sum + entry.cards.length, 0);

  const handleNavClick = (id: HelpGroup) => {
    setFilter("");
    setGroup(id);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  return (
    <DialogContent
      id="help-dialog"
      hideClose
      aria-labelledby="help-title"
      aria-describedby={undefined}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        filterRef.current?.focus();
      }}
      onEscapeKeyDown={(e) => {
        if (filter) {
          e.preventDefault();
          setFilter("");
        }
      }}
      className="flex h-[min(85vh,700px)] w-[min(880px,94vw)] max-w-[880px] flex-row gap-0 overflow-hidden rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-sheet)] p-0 shadow-[var(--ui-shadow-lg)] max-sm:flex-col"
    >
      <DialogTitle id="help-title" className="sr-only">
        功能说明与快捷键速查
      </DialogTitle>

      {/* 左侧导航栏（与设置中心统一） */}
      <aside className="flex w-[216px] shrink-0 flex-col border-r border-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_62%,var(--ui-card))] p-3 select-none max-sm:w-full max-sm:border-r-0 max-sm:border-b">
        <div className="relative mb-3">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--ui-muted)]"
            aria-hidden="true"
          />
          <Input
            ref={filterRef}
            id="help-filter"
            type="search"
            autoComplete="off"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && filter) {
                e.preventDefault();
                e.stopPropagation();
                e.nativeEvent.stopPropagation();
                e.nativeEvent.stopImmediatePropagation();
                setFilter("");
              }
            }}
            placeholder="搜索功能或快捷键"
            aria-label="搜索功能或快捷键"
            className="h-8 rounded-lg border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] pr-2.5 pl-8 text-[12.5px] shadow-none placeholder:text-[var(--ui-muted)]"
          />
        </div>

        <nav
          role="tablist"
          aria-label="功能分类"
          aria-orientation="vertical"
          className="flex flex-1 flex-col gap-0.5 max-sm:flex-row max-sm:overflow-x-auto"
        >
          {GROUP_LABELS.map((item) => {
            const Icon = item.icon;
            const active = !isSearching && group === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-help={item.id}
                className={cn(
                  "htab flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35 max-sm:w-auto",
                  active
                    ? "active bg-[color-mix(in_srgb,var(--ui-text)_8%,transparent)] font-medium text-[var(--ui-heading)]"
                    : "font-normal text-[var(--ui-text2)] hover:bg-[color-mix(in_srgb,var(--ui-text)_4%,transparent)] hover:text-[var(--ui-text)]",
                )}
                onClick={() => handleNavClick(item.id)}
              >
                <Icon
                  className="size-[15px] shrink-0 opacity-80"
                  strokeWidth={1.7}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-2 px-1 pt-3 max-sm:hidden">
          <button
            id="help-open-shortcuts"
            type="button"
            onClick={() => {
              closeHelpDialog();
              void getHelpDeps()?.openSettingsDialog("shortcuts");
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] px-2.5 py-1.5 text-left text-[12px] font-medium text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35"
          >
            <Keyboard
              className="size-3.5 shrink-0 opacity-80"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="truncate">查看 / 自定义快捷键</span>
          </button>
          <div className="px-1 text-[11px] leading-relaxed text-[var(--ui-muted)]">
            <p className="m-0">每项可点击右侧直达功能</p>
            <p className="m-0 opacity-80">F1 随时唤起 · Esc 关闭</p>
          </div>
        </div>
      </aside>

      {/* 右侧内容画布 */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ui-sheet)]">
        <DialogClose
          className="absolute top-3.5 right-3.5 z-10 inline-flex size-7 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--ui-border)_75%,transparent)] bg-[var(--ui-card)]/90 text-[var(--ui-muted)] shadow-xs transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35"
          aria-label="关闭"
        >
          <X className="size-3.5" aria-hidden="true" />
        </DialogClose>

        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto px-8 pt-7 pb-9 max-sm:px-4 max-sm:pt-5"
        >
          <div className="mx-auto flex w-full max-w-[580px] flex-col gap-5">
            <div className="flex items-baseline gap-2 pr-8">
              <h2 className={PAGE_TITLE_CLASS}>
                {isSearching ? "搜索结果" : GROUP_TITLE_MAP[group]}
              </h2>
              {isSearching && (
                <span className="text-[12px] text-[var(--ui-muted)] tabular-nums">
                  {total} 项匹配
                </span>
              )}
            </div>

            {visibleEntries.map(({ id, label, cards }) => {
              const isHidden = isSearching ? cards.length === 0 : id !== group;
              return (
                <div key={id} id={`help-pane-${id}`} className={cn(isHidden && "hidden")}>
                  <SettingsGroupCard title={isSearching ? label : undefined}>
                    {cards.map((card) => {
                      const Icon = LUCIDE_MAP[card.icon] ?? FileText;
                      return (
                        <div
                          key={card.name}
                          className="flex min-h-[56px] items-center justify-between gap-4 px-4 py-3 max-sm:flex-col max-sm:items-start max-sm:gap-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <span
                              className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--ui-text)_6%,transparent)] text-[var(--ui-text2)]"
                              aria-hidden="true"
                            >
                              <Icon className="size-[15px]" strokeWidth={1.7} />
                            </span>
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="text-[13.5px] font-normal text-[var(--ui-text)]">
                                {card.name}
                              </span>
                              <small className="text-[12px] leading-relaxed text-[var(--ui-muted)]">
                                {card.desc}
                              </small>
                            </div>
                          </div>
                          {(card.kbd || card.try) && (
                            <div className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:justify-end">
                              {card.kbd && (
                                <kbd className="rounded-md border border-[color-mix(in_srgb,var(--ui-border)_85%,transparent)] bg-[var(--ui-hover)] px-1.5 py-0.5 font-mono text-[11px] font-normal whitespace-nowrap text-[var(--ui-text2)]">
                                  {card.kbd}
                                </kbd>
                              )}
                              {card.try && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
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
                  </SettingsGroupCard>
                </div>
              );
            })}

            <div
              id="help-empty"
              className={cn(
                "rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] px-4 py-8 text-center text-[13px] text-[var(--ui-muted)]",
                total > 0 && "hidden",
              )}
            >
              没有匹配的说明，换个关键词试试
            </div>

            {!isSearching && (
              <SettingsGroupCard title="开源与支持">
                <SettingsRow
                  title="觉得 Blue Editor 顺手？"
                  description="欢迎到 GitHub 点一颗 Star，或推荐给身边写 Markdown 的朋友"
                >
                  <Button
                    id="help-star"
                    size="sm"
                    variant="outline"
                    onClick={() => void openProjectRepo()}
                  >
                    <Star className="size-3.5" aria-hidden="true" />
                    <span>给个 Star</span>
                  </Button>
                  <Button
                    id="help-share"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void copyProjectRecommendation((msg) => getHelpDeps()?.showToast(msg))
                    }
                  >
                    复制推荐文案
                  </Button>
                </SettingsRow>
              </SettingsGroupCard>
            )}
          </div>
        </div>
      </div>
    </DialogContent>
  );
}

export function HelpDialog() {
  const open = useDialogStore((s) => s.helpOpen);
  const [filter, setFilter] = useState("");

  if (!open) return null;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) setFilter("");
        setHelpDialogOpen(next);
      }}
    >
      <HelpDialogBody filter={filter} setFilter={setFilter} />
    </Dialog>
  );
}
