import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  FOLLOW_THEME_FONT,
  filterMonospaceFamilies,
  listLocalFontFamilies,
  normalizeFontChoice,
  type FontRole,
} from "@/services/fonts";
import { useSettingsStore } from "@/store/useStore";
import { handleFontChoice, notifyFontListError } from "@/ui/settingsDialog";
import { SettingsGroupCard, SettingsRow } from "./SettingsPrimitives";

const FONT_ROWS: {
  role: FontRole;
  id: string;
  titleKey: "settings.fonts.ui" | "settings.fonts.editor" | "settings.fonts.code";
  descKey: "settings.fonts.uiDesc" | "settings.fonts.editorDesc" | "settings.fonts.codeDesc";
}[] = [
  {
    role: "ui",
    id: "set-ui-font",
    titleKey: "settings.fonts.ui",
    descKey: "settings.fonts.uiDesc",
  },
  {
    role: "editor",
    id: "set-editor-font",
    titleKey: "settings.fonts.editor",
    descKey: "settings.fonts.editorDesc",
  },
  {
    role: "code",
    id: "set-code-font",
    titleKey: "settings.fonts.code",
    descKey: "settings.fonts.codeDesc",
  },
];

function currentFont(
  role: FontRole,
  settings: { uiFont?: string; editorFont?: string; codeFont?: string },
) {
  if (role === "ui") return normalizeFontChoice(settings.uiFont);
  if (role === "editor") return normalizeFontChoice(settings.editorFont);
  return normalizeFontChoice(settings.codeFont);
}

function FontPicker({ id, role, value }: { id: string; role: FontRole; value: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [families, setFamilies] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = value && !families.includes(value) ? [value, ...families] : families;
    if (!q) return list;
    return list.filter((name) => name.toLowerCase().includes(q));
  }, [families, query, value]);

  async function loadFonts() {
    if (loading || (loaded && families.length > 0)) return;
    setLoading(true);
    try {
      const families = await listLocalFontFamilies();
      setFamilies(role === "code" ? filterMonospaceFamilies(families) : families);
      setLoaded(true);
    } catch (err) {
      notifyFontListError(err);
    } finally {
      setLoading(false);
    }
  }

  function choose(next: string) {
    handleFontChoice(role, next);
    setOpen(false);
    setQuery("");
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void loadFonts();
        else setQuery("");
      }}
    >
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            className="h-8 max-w-[220px] justify-between gap-2 px-2.5 text-xs font-normal"
            style={value ? { fontFamily: `"${value.replace(/"/g, '\\"')}"` } : undefined}
          />
        }
      >
        <span className="truncate">{value || t("settings.fonts.followTheme")}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="z-[60] w-[260px] p-2">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            role === "code" ? t("settings.fonts.searchMono") : t("settings.fonts.searchLocal")
          }
          aria-label={
            role === "code" ? t("settings.fonts.searchMono") : t("settings.fonts.searchLocal")
          }
          className="mb-2 h-8 text-xs"
        />
        <div className="max-h-56 overflow-y-auto">
          <button
            type="button"
            className={cn(
              "flex w-full rounded-md px-2 py-1.5 text-left text-xs hover:bg-[var(--ui-hover)]",
              !value && "bg-[var(--ui-accent-soft)] text-[var(--ui-accent)]",
            )}
            onClick={() => choose(FOLLOW_THEME_FONT)}
          >
            {t("settings.fonts.followTheme")}
          </button>
          {loading && (
            <p className="m-0 px-2 py-2 text-[11.5px] text-[var(--ui-muted)]">
              {t("settings.fonts.loading")}
            </p>
          )}
          {!loading && loaded && families.length === 0 && (
            <p className="m-0 px-2 py-2 text-[11.5px] text-[var(--ui-muted)]">
              {role === "code" ? t("settings.fonts.emptyMono") : t("settings.fonts.emptyLocal")}
            </p>
          )}
          {!loading && loaded && families.length > 0 && options.length === 0 && (
            <p className="m-0 px-2 py-2 text-[11.5px] text-[var(--ui-muted)]">
              {t("settings.fonts.noMatch")}
            </p>
          )}
          {options.map((name) => (
            <button
              key={name}
              type="button"
              className={cn(
                "flex w-full rounded-md px-2 py-1.5 text-left text-xs hover:bg-[var(--ui-hover)]",
                value === name && "bg-[var(--ui-accent-soft)] text-[var(--ui-accent)]",
              )}
              style={{ fontFamily: `"${name.replace(/"/g, '\\"')}"` }}
              onClick={() => choose(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function FontPreferences() {
  const { t } = useI18n();
  const settings = useSettingsStore((s) => s.settings);

  return (
    <SettingsGroupCard title={t("settings.fonts.section")} titleId="set-sec-fonts">
      {FONT_ROWS.map((row) => (
        <SettingsRow
          key={row.role}
          title={t(row.titleKey)}
          description={t(row.descKey)}
          htmlFor={row.id}
        >
          <FontPicker id={row.id} role={row.role} value={currentFont(row.role, settings)} />
        </SettingsRow>
      ))}
    </SettingsGroupCard>
  );
}
