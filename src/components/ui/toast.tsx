import { useEffect, type ReactNode } from "react";
import { Toast as ToastPrimitive } from "@base-ui/react/toast";
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useSettingsStore } from "@/store/useStore";
import { getSkinMeta } from "@/styles/skins";

const toastManager = ToastPrimitive.createToastManager();

function renderToastIcon(type?: string): ReactNode {
  switch (type) {
    case "success":
      return <CircleCheckIcon className="size-4 shrink-0" aria-hidden="true" />;
    case "info":
      return <InfoIcon className="size-4 shrink-0" aria-hidden="true" />;
    case "warning":
      return <TriangleAlertIcon className="size-4 shrink-0" aria-hidden="true" />;
    case "error":
      return <OctagonXIcon className="size-4 shrink-0" aria-hidden="true" />;
    case "loading":
      return <Loader2Icon className="size-4 shrink-0 animate-spin" aria-hidden="true" />;
    default:
      return null;
  }
}

function ToastList({ theme }: { theme: "light" | "dark" }) {
  const { toasts } = ToastPrimitive.useToastManager();

  return (
    <ToastPrimitive.Viewport
      data-slot="toaster"
      data-theme={theme}
      className="pointer-events-none fixed bottom-[44px] left-1/2 z-[150] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-2 outline-none"
    >
      {toasts.map((item) => (
        <ToastPrimitive.Root
          key={item.id}
          toast={item}
          data-slot="toast"
          className="pointer-events-auto flex items-center gap-2 rounded-md border border-border bg-popover px-3.5 py-2 text-xs font-medium text-popover-foreground shadow-md transition-[opacity,transform] duration-150 data-starting-style:translate-y-2 data-starting-style:opacity-0 data-ending-style:translate-y-1 data-ending-style:opacity-0"
        >
          {renderToastIcon(item.type)}
          <ToastPrimitive.Content className="flex flex-col gap-0.5">
            <ToastPrimitive.Title render={<span />} />
            {item.description != null && (
              <ToastPrimitive.Description className="text-muted-foreground" />
            )}
          </ToastPrimitive.Content>
        </ToastPrimitive.Root>
      ))}
    </ToastPrimitive.Viewport>
  );
}

function Toaster() {
  const skin = useSettingsStore((s) => s.settings.skin);
  const theme = getSkinMeta(skin).tone;

  useEffect(() => {
    return () => {
      toastManager.close();
    };
  }, []);

  return (
    <ToastPrimitive.Provider toastManager={toastManager} timeout={2400}>
      <ToastList theme={theme} />
    </ToastPrimitive.Provider>
  );
}

export function showAppToast(msg: string, duration = 2400): void {
  toastManager.add({
    id: "app-toast",
    title: msg,
    timeout: duration,
  });
}

export { Toaster, toastManager as toast };
