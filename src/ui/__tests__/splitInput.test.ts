import { expect, it, vi } from "vite-plus/test";
import { bridge } from "../../services/bridge";

it("分屏在停笔 80 毫秒、连续 320 毫秒、换边、保存、合成结束与离开时同步最新版本", async () => {
  document.body.innerHTML = '<div id="root"></div>';
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(bridge, "settingsGet").mockResolvedValue({
    autoCheckUpdate: false,
    autoSave: false,
    restoreSession: true,
    lastSession: { workspaceDir: "/", files: ["/a.md"], activePath: "/a.md" },
  });
  vi.spyOn(bridge, "sessionIsOwner").mockResolvedValue(true);
  vi.spyOn(bridge, "checkSavedWorkspace").mockResolvedValue({
    status: "granted",
    rootPath: "/",
    id: "ws",
    name: "root",
  });
  vi.spyOn(bridge, "listDir").mockResolvedValue({ path: "/", dirs: [], files: [] });
  vi.spyOn(bridge, "draftList").mockResolvedValue([]);
  vi.spyOn(bridge, "getAppVersion").mockResolvedValue("1.9.2");
  vi.spyOn(bridge, "readTextFile").mockResolvedValue({
    path: "/a.md",
    name: "a.md",
    content: "原稿",
    eol: "LF",
    encoding: "utf8",
    fingerprint: "a",
  });
  const write = vi
    .spyOn(bridge, "writeTextFile")
    .mockResolvedValue({ fingerprint: "b", snapshotStatus: "saved" });
  const el = (id: string) => document.getElementById(id)!;
  const win = window as unknown as {
    __blueV1: {
      getMarkdown(): string;
      editor: ReturnType<typeof import("../../editor/createEditor").createBlueEditor>;
    };
  };
  await import("../../main");
  await vi.waitFor(() => expect(win.__blueV1).toBeTruthy());
  const right = el("split-source") as HTMLTextAreaElement;
  const api = win.__blueV1;
  const host = api.editor;
  const getMarkdown = () => api.getMarkdown();
  host.editor.view.setProps({ handleScrollToSelection: () => true });
  vi.useFakeTimers();
  const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const type = () => host.editor.commands.insertContent("甲");
  el("btn-split").click();
  right.setSelectionRange(0, 2, "backward");
  const update = vi.spyOn(right, "value", "set");
  const json = vi.spyOn(host.editor, "getJSON");
  type();
  await tick(20);
  type();
  await tick(20);
  type();
  await tick(79);
  expect(update).not.toHaveBeenCalled();
  expect(json).not.toHaveBeenCalled();
  await tick(1);
  expect(update).toHaveBeenCalledOnce();
  expect(json).toHaveBeenCalledOnce();
  expect(right.value).toBe(getMarkdown());
  expect(right.selectionDirection).toBe("backward");
  update.mockClear();
  for (let i = 0; i <= 20; i++) {
    if (i) await tick(20);
    type();
    expect(update).toHaveBeenCalledTimes(i < 16 ? 0 : 1);
  }
  await tick(80);
  expect(update).toHaveBeenCalledTimes(2);
  type();
  await tick(40);
  window.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true, key: "s" }));
  expect(write.mock.calls[0][1]).toBe(right.value);
  type();
  await tick(40);
  right.dispatchEvent(new Event("pointerdown"));
  expect(right.value).toBe(getMarkdown());
  const load = vi.spyOn(host, "setMarkdown");
  right.dispatchEvent(new Event("compositionstart"));
  right.value = "正在输";
  right.dispatchEvent(new Event("input"));
  expect(getMarkdown()).toBe("正在输");
  await tick(350);
  expect(load).not.toHaveBeenCalled();
  right.dispatchEvent(new Event("compositionend"));
  right.value = "正在输入";
  right.dispatchEvent(new Event("input"));
  await tick(0);
  expect(load).toHaveBeenCalledOnce();
  expect(host.editor.getText()).toBe("正在输入");
  type();
  await tick(40);
  const latest = getMarkdown();
  el("btn-new-tab").click();
  await tick(400);
  expect(right.value).toBe("");
  document.querySelector<HTMLElement>(".tab-item")!.click();
  expect(right.value).toBe(latest);
  type();
  await tick(40);
  const end = getMarkdown();
  el("btn-split").click();
  el("btn-source").click();
  expect((el("source-editor") as HTMLTextAreaElement).value).toBe(end);
  host.destroy();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
