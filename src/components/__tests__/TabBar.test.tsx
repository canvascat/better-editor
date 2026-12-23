import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { APP_NAME } from "@/appInfo";
import {
  appendTabRecord,
  notifyTabsChanged,
  setActiveTabId,
  tabsStore,
  useTabsStore,
} from "@/store";
import { flushReactUpdate, mountReactIsland } from "@/ui/reactMount";
import { TabBar } from "../TabBar";

let container: HTMLDivElement;
let unmount: (() => void) | null = null;

beforeEach(() => {
  tabsStore.reset();
  document.title = APP_NAME;
  container = document.createElement("div");
  container.setAttribute("role", "tablist");
  document.body.appendChild(container);
});

afterEach(() => {
  unmount?.();
  unmount = null;
  container.remove();
});

describe("useStore & TabBar", () => {
  it("subscribes to tabsStore updates via useTabsStore", () => {
    function Probe() {
      const count = useTabsStore((s) => s.tabs.length);
      return <span data-testid="count">{count}</span>;
    }

    unmount = mountReactIsland(container, <Probe />);
    expect(container.textContent).toBe("0");

    flushReactUpdate(() => {
      appendTabRecord({ title: "a.md", content: "" });
    });
    expect(container.textContent).toBe("1");
  });

  it("renders tabs, active state, dirty/missing indicators, and updates document.title", () => {
    const first = appendTabRecord({ path: "/notes/a.md", title: "a.md", content: "hi" }).tab;
    const second = appendTabRecord({
      path: "/notes/b.md",
      title: "b.md",
      content: "yo",
      dirty: true,
    }).tab;
    setActiveTabId(first.id);

    const onActivate = vi.fn();
    const onClose = vi.fn();
    unmount = mountReactIsland(
      container,
      <TabBar containerEl={container} onActivate={onActivate} onClose={onClose} />,
    );

    const items = container.querySelectorAll<HTMLElement>(".tab-item");
    expect(items).toHaveLength(2);
    expect(items[0].classList.contains("active")).toBe(true);
    expect(items[0].getAttribute("aria-selected")).toBe("true");
    expect(items[0].title).toBe("/notes/a.md");
    expect(items[0].querySelector(".tab-dirty")).toBeNull();
    expect(items[1].querySelector(".tab-dirty")).not.toBeNull();
    expect(document.title).toBe(`a.md — ${APP_NAME}`);

    // 切换为 missingOnDisk 标签并通知变更，验证标题与指示点同步更新
    flushReactUpdate(() => {
      first.missingOnDisk = true;
      notifyTabsChanged();
    });
    expect(items[0].querySelector(".tab-dirty")).not.toBeNull();
    expect(document.title).toBe(`a.md • — ${APP_NAME}`);

    // 切换激活项
    items[1].click();
    expect(onActivate).toHaveBeenCalledWith(second.id);

    // 点击关闭按钮不冒泡触发激活
    onActivate.mockClear();
    items[1].querySelector<HTMLButtonElement>(".tab-close")!.click();
    expect(onClose).toHaveBeenCalledWith(second.id);
    expect(onActivate).not.toHaveBeenCalled();

    // 中键关闭
    onClose.mockClear();
    items[0].dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true }));
    expect(onClose).toHaveBeenCalledWith(first.id);
  });
});
