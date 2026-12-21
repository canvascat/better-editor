import { mountReactIsland } from "@/ui/reactMount";
import { AppDialogs } from "./AppDialogs";
import { isAppMounted } from "./mountApp";

let mountedRoot: HTMLElement | null = null;
let unmountFn: (() => void) | null = null;

export function unmountAppDialogs(): void {
  const fn = unmountFn;
  unmountFn = null;
  mountedRoot = null;
  fn?.();
}

export function mountAppDialogs(): () => void {
  let host = document.getElementById("app-dialogs-root");
  if (!host) {
    host = document.createElement("div");
    host.id = "app-dialogs-root";
    document.body.appendChild(host);
  }
  if (mountedRoot === host && host.isConnected && unmountFn) return unmountFn;
  if (unmountFn) unmountAppDialogs();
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
  if (isAppMounted()) return;
  if (!mountedRoot || !mountedRoot.isConnected) {
    mountAppDialogs();
  }
}
