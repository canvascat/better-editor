import { memo } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";

export const FindBar = memo(function FindBar() {
  const { t } = useI18n();
  return (
    <div
      id="findbar"
      className="absolute top-2.5 right-4 z-40 flex items-center gap-[5px] rounded-[var(--ui-radius-md)] border border-[var(--ui-border2)] bg-[var(--ui-float)] px-2 py-1.5 [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)] [box-shadow:var(--ui-inner-highlight),var(--ui-shadow-md)] hidden"
      role="region"
      aria-label={t("find.regionAria")}
    >
      <Input
        id="find-input"
        type="search"
        placeholder={t("find.placeholder")}
        aria-label={t("find.inputAria")}
        className="h-7 w-[132px] text-xs"
      />
      <Badge
        variant="secondary"
        id="find-count"
        className="min-w-[38px] text-center font-mono text-[11.5px] font-normal text-[var(--ui-muted)] tabular-nums"
      >
        0/0
      </Badge>
      <Button
        id="find-prev"
        variant="ghost"
        size="icon-sm"
        title={t("find.prev")}
        aria-label={t("find.prev")}
      >
        <ChevronUp className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <Button
        id="find-next"
        variant="ghost"
        size="icon-sm"
        title={t("find.next")}
        aria-label={t("find.next")}
      >
        <ChevronDown className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
      </Button>
      <Input
        id="replace-input"
        type="text"
        placeholder={t("find.replacePlaceholder")}
        aria-label={t("find.replaceAria")}
        className="h-7 w-[132px] text-xs"
      />
      <Button id="replace-one" variant="outline" size="sm" className="h-7 px-2 text-xs">
        {t("find.replaceOne")}
      </Button>
      <Button id="replace-all" variant="outline" size="sm" className="h-7 px-2 text-xs">
        {t("find.replaceAll")}
      </Button>
      <Button
        id="find-close"
        variant="ghost"
        size="icon-sm"
        title={t("find.closeTitle")}
        aria-label={t("find.closeAria")}
      >
        <X className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
      </Button>
    </div>
  );
});
