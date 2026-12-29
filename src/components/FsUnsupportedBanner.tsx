import { useState } from "react";
import { Info, X } from "lucide-react";
import { APP_ID } from "@/appInfo";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { bridge } from "@/services/bridge";
import { useWorkspaceStore } from "@/store/useStore";
import { useAppShellHandlers } from "./appShellHandlers";

const DISMISSED_KEY = `${APP_ID}-fs-unsupported-banner-dismissed`;

function readDismissed(): boolean {
  try {
    return typeof sessionStorage !== "undefined" && sessionStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeDismissed(): void {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(DISMISSED_KEY, "1");
  } catch {
    // 忽略无痕模式或受限环境下的存储异常
  }
}

export function FsUnsupportedBanner() {
  const { t } = useI18n();
  const workspaceDir = useWorkspaceStore((s) => s.workspaceDir);
  const { onOpenCloudWorkspace } = useAppShellHandlers();
  const [dismissed, setDismissed] = useState(readDismissed);

  if (bridge.isFsApiSupported() || dismissed || workspaceDir) return null;

  const handleDismiss = () => {
    writeDismissed();
    setDismissed(true);
  };

  return (
    <div
      id="fs-unsupported-banner"
      role="status"
      aria-live="polite"
      className="flex flex-none items-center gap-2.5 border-b border-[var(--ui-border)] bg-[color-mix(in_srgb,var(--ui-panel)_75%,var(--ui-sheet))] px-3.5 py-[6px] text-[12px] leading-[1.5] text-[var(--ui-text2)]"
    >
      <Info className="size-3.5 shrink-0 text-[var(--ui-muted)]" aria-hidden="true" />
      <span id="fs-unsupported-banner-text" className="min-w-0 flex-1">
        {t("banner.fsUnsupportedText")}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <Button
          id="btn-fs-banner-cloud"
          size="sm"
          variant="outline"
          className="h-6 px-2 text-[11.5px]"
          onClick={onOpenCloudWorkspace}
        >
          {t("banner.connectCloud")}
        </Button>
        <Button
          id="btn-fs-banner-dismiss"
          size="icon-sm"
          variant="ghost"
          className="size-6"
          aria-label={t("banner.dismiss")}
          title={t("banner.dismiss")}
          onClick={handleDismiss}
        >
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </span>
    </div>
  );
}
