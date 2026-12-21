import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { undoDepth } from "@tiptap/pm/history";
import { createBlueEditor } from "../../editor/createEditor";
import { bridge } from "../../services/bridge";
import { unmountAppDialogs } from "../../components/mountAppDialogs";
import { dialogStore } from "../../store/dialogStore";
import {
  bindHistoryDialogEvents,
  handleHistoryDialogClosed,
  initHistoryDialog,
  invalidateHistoryDialog,
  openHistoryDialog,
  renderDiffHtml,
} from "../historyDialog";

afterEach(() => {
  invalidateHistoryDialog();
  unmountAppDialogs();
  dialogStore.reset();
  vi.restoreAllMocks();
  document.getElementById("app-dialogs-root")?.remove();
  document.body.replaceChildren();
});

function setup() {
  const tab = { id: "a", path: "/a.md", title: "a.md" };
  const onRestored = vi.fn();
  const showToast = vi.fn();
  const getMarkdown = vi.fn(() => "当前稿");
  initHistoryDialog({
    getActiveTab: () => tab,
    getMarkdown,
    onRestored,
    showToast,
    showConfirmDialog: async () => "primary",
  });
  bindHistoryDialogEvents();
  const list = vi.spyOn(bridge, "historyList").mockResolvedValue([
    { ts: 20, size: 3 },
    { ts: 10, size: 3 },
  ]);
  const read = vi.spyOn(bridge, "historyRead").mockImplementation(async (_, ts) => `旧稿${ts}`);
  const snap = vi.spyOn(bridge, "historySnap").mockResolvedValue("saved");
  const clear = vi.spyOn(bridge, "historyClear").mockResolvedValue(undefined);
  return {
    tab,
    onRestored,
    showToast,
    getMarkdown,
    list,
    read,
    snap,
    clear,
    get dlgOpen() {
      return dialogStore.getState().history.open;
    },
    closeDlg() {
      handleHistoryDialogClosed();
    },
    get restore() {
      return document.getElementById("btn-hist-restore") as HTMLButtonElement;
    },
    get clearBtn() {
      return document.getElementById("btn-hist-clear") as HTMLButtonElement;
    },
    get close() {
      return document.querySelector<HTMLButtonElement>('[data-close-dialog="history-dialog"]')!;
    },
    get diff() {
      return document.getElementById("hist-diff")!;
    },
  };
}

describe("时光机", () => {
  it("先读出目标，再备份当前稿；备份期间不能连点或关闭", async () => {
    const ctx = setup();
    await openHistoryDialog();
    ctx.read.mockClear();
    ctx.restore.click();
    expect([ctx.restore.disabled, ctx.clearBtn.disabled, ctx.close.disabled]).toEqual([
      true,
      true,
      true,
    ]);
    ctx.restore.click();
    await vi.waitFor(() => expect(ctx.onRestored).toHaveBeenCalledWith("旧稿20", "a", "/a.md"));
    expect(ctx.read).toHaveBeenCalledTimes(1);
    expect(ctx.read.mock.invocationCallOrder[0]).toBeLessThan(ctx.snap.mock.invocationCallOrder[0]);
    expect(ctx.snap).toHaveBeenCalledWith("/a.md", "当前稿", "backup");
    expect(ctx.onRestored).toHaveBeenCalledTimes(1);
  });

  it("备份失败后正文不变，错误在弹窗内可见", async () => {
    const ctx = setup();
    ctx.snap.mockRejectedValue(new Error("空间不足"));
    await openHistoryDialog();
    ctx.restore.click();
    await vi.waitFor(() => expect(ctx.diff.textContent).toContain("备份当前稿失败"));
    expect(ctx.dlgOpen).toBe(true);
    expect(ctx.restore.disabled).toBe(false);
    expect(ctx.onRestored).not.toHaveBeenCalled();
  });

  it("方向键切换到第二份，第一份预览迟到也不影响结果", async () => {
    const ctx = setup();
    let finish!: (text: string) => void;
    ctx.read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const opening = openHistoryDialog();
    await vi.waitFor(() => expect(ctx.read).toHaveBeenCalled());
    const items = document.querySelectorAll<HTMLButtonElement>("button.hist-item");
    expect(items[0].type).toBe("button");
    items[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await vi.waitFor(() => expect(ctx.diff.textContent).toContain("旧稿10"));
    finish("迟到的第一份");
    await opening;
    expect(ctx.diff.textContent).not.toContain("迟到");
    expect(items[1].getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(items[1]);
  });

  it.each(["关窗", "切走再切回", "切换标签", "路径改变", "重新打开"])(
    "%s后旧恢复不生效",
    async (kind) => {
      const ctx = setup();
      let finish!: () => void;
      ctx.snap.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve("saved");
          }),
      );
      await openHistoryDialog();
      ctx.restore.click();
      await vi.waitFor(() => expect(ctx.snap).toHaveBeenCalled());
      if (kind === "关窗") ctx.closeDlg();
      if (kind === "切走再切回") invalidateHistoryDialog();
      if (kind === "切换标签") ctx.tab.id = "b";
      if (kind === "路径改变") ctx.tab.path = "/b.md";
      if (kind === "重新打开") await openHistoryDialog();
      finish();
      await Promise.resolve();
      expect(ctx.onRestored).not.toHaveBeenCalled();
    },
  );

  it("相同内容只显示提示，禁止恢复", async () => {
    const ctx = setup();
    ctx.read.mockResolvedValue("当前稿");
    await openHistoryDialog();
    expect(ctx.diff.textContent).toBe("与当前文档内容完全一致");
    expect(ctx.restore.disabled).toBe(true);
    expect(ctx.clearBtn.disabled).toBe(false);
  });

  it("空列表、列表读取失败、预览失败均禁用两个操作", async () => {
    const ctx = setup();
    ctx.list.mockResolvedValueOnce([]).mockRejectedValueOnce("无法读取");
    ctx.read.mockRejectedValueOnce("快照损坏");
    for (const text of ["还没有历史快照", "读取历史记录失败", "读取快照失败"]) {
      await openHistoryDialog();
      expect(ctx.diff.textContent).toContain(text);
      expect(ctx.restore.disabled && ctx.clearBtn.disabled).toBe(true);
    }
  });

  it("清空中防连点，失败后可重试", async () => {
    const ctx = setup();
    ctx.clear.mockRejectedValue("无权限");
    await openHistoryDialog();
    ctx.clearBtn.click();
    ctx.clearBtn.click();
    expect(ctx.close.disabled).toBe(true);
    await vi.waitFor(() => expect(ctx.diff.textContent).toContain("清空历史失败"));
    expect(ctx.clear).toHaveBeenCalledTimes(1);
    expect(ctx.clearBtn.disabled).toBe(false);
  });
});

it("保留新增和删除的空行，只去掉末尾分片", () => {
  const view = document.createElement("div");
  renderDiffHtml(view, "甲\n乙\n", "甲\n\n乙\n");
  expect(view.querySelector(".add")?.textContent).toBe("+ ␣");
  expect(view.childElementCount).toBe(3);
  renderDiffHtml(view, "\n\n", "\n");
  expect(view.querySelector(".del")?.textContent).toBe("- ␣");
  expect(view.childElementCount).toBe(2);
});

it("大篇幅修改分批显示，展开后没有重复或遗漏", () => {
  const view = document.createElement("div");
  renderDiffHtml(view, "旧稿\n".repeat(1500), "新稿\n".repeat(1500));
  expect(view.querySelectorAll(".dl")).toHaveLength(1200);
  const more = view.querySelector("button")!;
  expect(more.textContent).toBe("展开剩余 1800 行");
  more.click();
  expect(more.textContent).toBe("展开剩余 600 行");
  more.click();
  expect(view.querySelectorAll(".del")).toHaveLength(1500);
  expect(view.querySelectorAll(".add")).toHaveLength(1500);
  expect(view.querySelector("button")).toBeNull();
});

it("整篇恢复独占一个撤销步骤，不吞掉紧邻的输入", () => {
  const div = () => document.createElement("div");
  const host = createBlueEditor({
    element: div(),
    scrollContainer: div(),
    slashMenuEl: div(),
    tableBarEl: div(),
    bubbleBarEl: div(),
    getDocPath: () => null,
    isTypewriter: () => false,
    isFocusMode: () => false,
    onChange: vi.fn(),
    onSelectionChange: vi.fn(),
    onOpenCard: vi.fn(),
    onOpenLink: vi.fn(),
    onToast: vi.fn(),
  });
  try {
    host.setMarkdown("# 原文\n\n_正文_");
    host.editor.commands.insertContent("刚刚输入");
    const before = host.editor.getJSON();
    const depth = undoDepth(host.editor.state);
    host.replaceMarkdownUndoable("## 历史稿\n\n- 列表");
    expect(host.editor.getText()).toContain("历史稿");
    expect(undoDepth(host.editor.state)).toBe(depth + 1);
    expect(host.editor.commands.undo()).toBe(true);
    expect(host.editor.getJSON()).toEqual(before);
    expect(host.editor.commands.undo()).toBe(true);
    expect(host.editor.getText()).not.toContain("刚刚输入");
  } finally {
    host.destroy();
  }
});
