import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { closeCmdPaletteModal, useDialogStore } from "@/store";
import { collectCommands, type CmdEntry } from "@/ui/findAndCmd";
import {
  captureAppearanceSnapshot,
  restoreAppearanceSnapshot,
  type AppearanceSnapshot,
} from "@/ui/skinEngine";

function CommandPaletteBody({
  initialQuery,
  onClose,
}: {
  initialQuery: string;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState(initialQuery);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const originSnapRef = useRef<AppearanceSnapshot | null>(null);
  const previewActiveRef = useRef(false);
  const executedRef = useRef(false);

  const allCommands = useMemo<CmdEntry[]>(() => collectCommands(), [locale]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? allCommands.filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            c.sub.toLowerCase().includes(q) ||
            (c.keywords ? c.keywords.toLowerCase().includes(q) : false),
        )
      : allCommands.slice(0, 37);
  }, [allCommands, query]);

  const activeIdx = filtered.length ? Math.min(selected, filtered.length - 1) : -1;

  useLayoutEffect(() => {
    originSnapRef.current = captureAppearanceSnapshot();
    previewActiveRef.current = false;
    executedRef.current = false;
    inputRef.current?.focus();
    return () => {
      if (!executedRef.current && previewActiveRef.current && originSnapRef.current) {
        void restoreAppearanceSnapshot(originSnapRef.current);
      }
      previewActiveRef.current = false;
      executedRef.current = false;
      originSnapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const entry = activeIdx >= 0 ? filtered[activeIdx] : undefined;
    if (entry?.preview) {
      previewActiveRef.current = true;
      entry.preview();
    } else if (previewActiveRef.current && originSnapRef.current) {
      previewActiveRef.current = false;
      void restoreAppearanceSnapshot(originSnapRef.current);
    }
  }, [activeIdx, filtered]);

  const runEntry = (entry: CmdEntry) => {
    executedRef.current = true;
    onClose();
    entry.run();
  };

  const moveSelection = (nextIdx: number) => {
    if (!filtered.length) return;
    const wrapped = ((nextIdx % filtered.length) + filtered.length) % filtered.length;
    setSelected(wrapped);
    itemRefs.current[wrapped]?.scrollIntoView?.({ block: "nearest" });
  };

  return (
    <DialogContent
      id="cmd-dialog"
      hideClose
      aria-label={t("cmd.title")}
      className="top-[22%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        inputRef.current?.focus();
      }}
    >
      <DialogTitle className="sr-only">{t("cmd.title")}</DialogTitle>
      <div className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={inputRef}
          id="cmd-input"
          type="search"
          autoComplete="off"
          placeholder={t("cmd.placeholder")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              moveSelection(activeIdx + 1);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              moveSelection(activeIdx - 1);
            } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              const target = activeIdx >= 0 ? filtered[activeIdx] : undefined;
              if (target) runEntry(target);
            } else if (e.key === "Escape" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onClose();
            }
          }}
          className="h-7 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>

      <ul id="cmd-list" className="max-h-[340px] overflow-y-auto p-1.5">
        {!filtered.length ? (
          <li className="empty-tip py-8 text-center text-xs text-muted-foreground">
            {t("cmd.empty")}
          </li>
        ) : (
          filtered.map((entry, idx) => (
            <li
              key={`${entry.title}:${entry.sub}:${idx}`}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              className={cn(
                "cmd-item flex cursor-pointer items-center justify-between gap-3 rounded-sm px-2.5 py-2 text-xs transition-colors",
                idx === activeIdx && "sel bg-secondary text-foreground",
              )}
              onMouseEnter={() => {
                if (activeIdx !== idx) setSelected(idx);
              }}
              onClick={() => runEntry(entry)}
            >
              <span className="cmd-item-main min-w-0 flex-1 space-y-0.5">
                <span className="cmd-item-title flex items-center gap-1.5 font-medium text-foreground">
                  {entry.swatch && (
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-border"
                      style={{ background: entry.swatch }}
                    />
                  )}
                  <span className="truncate">{entry.title}</span>
                </span>
                <span className="cmd-item-sub block truncate text-[11px] text-muted-foreground">
                  {entry.sub}
                </span>
              </span>
              {entry.kbd && <Kbd className="cmd-item-kbd shrink-0">{entry.kbd}</Kbd>}
            </li>
          ))
        )}
      </ul>

      <div className="flex items-center justify-between border-t border-border bg-secondary/40 px-3.5 py-1.5 text-[11px] text-muted-foreground">
        <span>{t("cmd.footerHint")}</span>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={onClose}>
          {t("common.close")}
        </Button>
      </div>
    </DialogContent>
  );
}

export function CommandPalette() {
  const cmd = useDialogStore((s) => s.cmd);
  if (!cmd.open) return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeCmdPaletteModal();
      }}
    >
      <CommandPaletteBody
        key={cmd.openSeq}
        initialQuery={cmd.initialQuery}
        onClose={closeCmdPaletteModal}
      />
    </Dialog>
  );
}
