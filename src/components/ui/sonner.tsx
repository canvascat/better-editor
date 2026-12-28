import { useEffect, type CSSProperties } from "react";
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Toaster as Sonner, toast, type ToasterProps } from "sonner";
import { useSettingsStore } from "@/store/useStore";
import { getSkinMeta } from "@/styles/skins";

function Toaster({ ...props }: ToasterProps) {
  const skin = useSettingsStore((s) => s.settings.skin);
  const theme = getSkinMeta(skin).tone;

  useEffect(() => {
    return () => {
      toast.dismiss();
    };
  }, []);

  return (
    <Sonner
      theme={theme}
      position="bottom-center"
      offset={44}
      duration={2400}
      className="toaster group pointer-events-auto"
      icons={{
        success: <CircleCheckIcon className="size-4" aria-hidden="true" />,
        info: <InfoIcon className="size-4" aria-hidden="true" />,
        warning: <TriangleAlertIcon className="size-4" aria-hidden="true" />,
        error: <OctagonXIcon className="size-4" aria-hidden="true" />,
        loading: <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "pointer-events-auto border border-border bg-popover text-popover-foreground shadow-md",
        },
      }}
      style={
        {
          "--normal-bg": "var(--popover, var(--ui-card))",
          "--normal-text": "var(--popover-foreground, var(--ui-text))",
          "--normal-border": "var(--border, var(--ui-border))",
          "--border-radius": "var(--ui-radius-md)",
        } as CSSProperties
      }
      {...props}
    />
  );
}

export function showAppToast(msg: string, duration = 2400): void {
  toast(msg, { id: "app-toast", duration });
}

export { Toaster, toast };
