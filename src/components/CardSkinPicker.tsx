import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { getSkinDesc, getSkinDisplayName, SKINS, migrateSkinId, type SkinId } from "@/styles/skins";

export interface CardSkinPickerProps {
  value: SkinId;
  onChange: (skin: SkinId) => void;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export function CardSkinPicker({ value, onChange, disabled, id, className }: CardSkinPickerProps) {
  const { t, locale } = useI18n();
  const safeSkin = migrateSkinId(value);

  return (
    <div
      id={id}
      className={cn("card-skin-picker grid grid-cols-3 gap-1.5", className)}
      role="radiogroup"
      aria-label={t("publish.cardSkinLabel")}
    >
      {SKINS.map((s) => {
        const active = s.id === safeSkin;
        const displayName = getSkinDisplayName(s, locale);
        return (
          <button
            key={s.id}
            type="button"
            disabled={disabled}
            className={cn(
              "card-skin-opt inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35 disabled:cursor-not-allowed disabled:opacity-50",
              active
                ? "active border-[var(--ui-accent)] bg-[var(--ui-accent-soft)] font-medium text-[var(--ui-accent)]"
                : "border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] text-[var(--ui-text2)] hover:border-[var(--ui-border2)] hover:text-[var(--ui-text)]",
            )}
            data-card-skin={s.id}
            role="radio"
            aria-checked={active}
            title={`${displayName} · ${getSkinDesc(s)}`}
            onClick={() => onChange(s.id)}
          >
            <span
              className="card-skin-swatch size-3.5 shrink-0 rounded-full border border-black/15 dark:border-white/20"
              style={{
                background: `linear-gradient(135deg, ${s.preview.bg} 52%, ${s.preview.accent} 52%)`,
              }}
            />
            <span className="truncate">{displayName}</span>
          </button>
        );
      })}
    </div>
  );
}
