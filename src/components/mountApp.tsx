import { mountReactIsland } from "@/ui/reactMount";
import { App } from "./App";
import { resetAppShellHandlers } from "./appShellHandlers";

let mountedRoot: HTMLElement | null = null;
let unmountFn: (() => void) | null = null;

export function isAppMounted(): boolean {
  return Boolean(mountedRoot && mountedRoot.isConnected && unmountFn);
}

export function unmountApp(): void {
  const fn = unmountFn;
  unmountFn = null;
  mountedRoot = null;
  fn?.();
  resetAppShellHandlers();
}

export function mountApp(): () => void {
  let host = document.getElementById("root");
  if (!host) {
    host = document.createElement("div");
    host.id = "root";
    document.body.prepend(host);
  }
  if (mountedRoot === host && host.isConnected && unmountFn) return unmountFn;
  if (unmountFn) unmountApp();
  mountedRoot = host;
  const unmount = mountReactIsland(host, <App />);
  unmountFn = () => {
    unmount();
    if (mountedRoot === host) {
      mountedRoot = null;
      unmountFn = null;
    }
  };
  return unmountFn;
}
