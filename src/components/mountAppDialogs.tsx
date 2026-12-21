import { mountReactIsland } from "@/ui/reactMount";
import { AppDialogs } from "./AppDialogs";

let mountedRoot: HTMLElement | null = null;
let unmountFn: (() => void) | null = null;

export function mountAppDialogs(): () => void {
  let host = document.getElementById("app-dialogs-root");
  if (!host) {
    host = document.createElement("div");
    host.id = "app-dialogs-root";
    document.body.appendChild(host);
  }
  if (mountedRoot === host && unmountFn) return unmountFn;
  mountedRoot = host;
  const unmount = mountReactIsland(host, <AppDialogs />);
  unmountFn = () => {
    unmount();
    if (mountedRoot === host) {
      mountedRoot = null;
      unmountFn = null;
    }
  };
  return unmountFn;
}

export function ensureAppDialogsMounted(): void {
  if (!mountedRoot || !mountedRoot.isConnected) {
    mountAppDialogs();
  }
}
