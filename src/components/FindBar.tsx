import { memo } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useI18n } from "@/i18n";

export const FindBar = memo(function FindBar() {
  const { t } = useI18n();
  return (
    <div
      id="findbar"
      className="absolute top-2.5 right-4 z-40 flex items-center gap-[5px] rounded-md border border-border bg-float px-2 py-1.5 [backdrop-filter:var(--glass-blur)] [-webkit-backdrop-filter:var(--glass-blur)] [box-shadow:var(--ui-inner-highlight),var(--ui-shadow-md)] max-sm:inset-x-2 max-sm:right-2 max-sm:flex-wrap max-sm:gap-1.5 hidden"
      role="region"
      aria-label={t("find.regionAria")}
    >
      <div className="flex min-w-0 items-center gap-[5px] max-sm:w-full">
        <InputGroup className="h-7 w-[176px] max-sm:w-auto max-sm:flex-1">
          <InputGroupAddon align="inline-start">
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            id="find-input"
            type="search"
            placeholder={t("find.placeholder")}
            aria-label={t("find.inputAria")}
            className="px-1 text-xs [&::-webkit-search-cancel-button]:hidden"
          />
          <InputGroupAddon align="inline-end">
            <Badge
              variant="secondary"
              id="find-count"
              className="h-5 min-w-[34px] justify-center px-1.5 font-mono text-[11px] font-normal text-muted-foreground tabular-nums"
            >
              0/0
            </Badge>
          </InputGroupAddon>
        </InputGroup>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button id="find-prev" variant="ghost" size="icon-sm" aria-label={t("find.prev")} />
            }
          >
            <ChevronUp className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>{t("find.prev")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button id="find-next" variant="ghost" size="icon-sm" aria-label={t("find.next")} />
            }
          >
            <ChevronDown className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>{t("find.next")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                id="find-close"
                variant="ghost"
                size="icon-sm"
                className="sm:order-last"
                aria-label={t("find.closeAria")}
              />
            }
          >
            <X className="ui-ico" size={13} strokeWidth={1.75} aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>{t("find.closeTitle")}</TooltipContent>
        </Tooltip>
      </div>
      <div className="flex min-w-0 items-center gap-[5px] max-sm:w-full">
        <Input
          id="replace-input"
          type="text"
          placeholder={t("find.replacePlaceholder")}
          aria-label={t("find.replaceAria")}
          className="h-7 w-[132px] text-xs max-sm:w-auto max-sm:flex-1"
        />
        <Button id="replace-one" variant="outline" size="sm" className="h-7 px-2 text-xs">
          {t("find.replaceOne")}
        </Button>
        <Button id="replace-all" variant="outline" size="sm" className="h-7 px-2 text-xs">
          {t("find.replaceAll")}
        </Button>
      </div>
    </div>
  );
});
