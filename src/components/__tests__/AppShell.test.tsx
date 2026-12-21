import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { appendTabRecord, dialogStore, setActiveTabId, tabsStore } from "@/store";
import { flushReactUpdate } from "@/ui/reactMount";
import { setAppShellHandlers } from "../appShellHandlers";
import { isAppMounted, mountApp, unmountApp } from "../mountApp";
import { ensureAppDialogsMounted, unmountAppDialogs } from "../mountAppDialogs";

beforeEach(() => {
  tabsStore.reset();
  dialogStore.reset();
  document.body.replaceChildren();
});

afterEach(() => {
  unmountAppDialogs();
  unmountApp();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("App single-root shell", () => {
  it("mounts full workspace shell and avoids duplicate dialog roots", () => {
    expect(isAppMounted()).toBe(false);
    mountApp();
    expect(isAppMounted()).toBe(true);

    for (const id of [
      "shell",
      "topbar",
      "tabbar",
      "sidebar",
      "sidebar-resizer",
      "editor-stage",
      "external-banner-root",
      "findbar",
      "editor-mount",
      "source-editor",
      "statusbar",
      "tree-context-menu",
      "toast",
    ]) {
      expect(document.getElementById(id), `#${id}`).not.toBeNull();
    }

    ensureAppDialogsMounted();
    expect(document.getElementById("app-dialogs-root")).toBeNull();

    unmountApp();
    expect(isAppMounted()).toBe(false);
    expect(document.getElementById("shell")).toBeNull();
  });

  it("wires TabBar and ExternalChangeBanner through appShellHandlersStore", () => {
    const onActivateTab = vi.fn();
    const onCloseTab = vi.fn();
    const onExternalPrimary = vi.fn();
    const onExternalDiff = vi.fn();
    const onExternalIgnore = vi.fn();

    mountApp();
    flushReactUpdate(() => {
      setAppShellHandlers({
        onActivateTab,
        onCloseTab,
        onExternalPrimary,
        onExternalDiff,
        onExternalIgnore,
      });
      const { tab } = appendTabRecord({
        path: "/notes/demo.md",
        title: "demo.md",
        content: "hello",
      });
      tab.externalChange = "modified";
      setActiveTabId(tab.id);
    });

    const tabItem = document.querySelector<HTMLElement>(".tab-item")!;
    tabItem.click();
    expect(onActivateTab).toHaveBeenCalledOnce();

    tabItem.querySelector<HTMLButtonElement>(".tab-close")!.click();
    expect(onCloseTab).toHaveBeenCalledOnce();

    document.getElementById("ext-btn-primary")!.click();
    document.getElementById("ext-btn-diff")!.click();
    document.getElementById("ext-btn-ignore")!.click();
    expect(onExternalPrimary).toHaveBeenCalledOnce();
    expect(onExternalDiff).toHaveBeenCalledOnce();
    expect(onExternalIgnore).toHaveBeenCalledOnce();
  });
});
