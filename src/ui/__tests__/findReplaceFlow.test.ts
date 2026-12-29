import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import * as bridgeModule from "../../services/bridge";
import { createBlueEditor } from "../../editor/createEditor";
import { bindFindAndCmdEvents, initFindAndCmd, jumpFind } from "../findAndCmd";

const cleanups: (() => void)[] = [];

function setup(initialText: string) {
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => {};
  }
  document.body.innerHTML = `
    <div id="findbar">
      <input id="find-input" />
      <span id="find-count">0/0</span>
      <button id="find-prev"></button>
      <button id="find-next"></button>
      <input id="replace-input" />
      <button id="replace-one"></button>
      <button id="replace-all"></button>
      <button id="find-close"></button>
    </div>
    <div id="scroll"><div id="mount"></div></div>
    <div id="slash"></div>
    <div id="table-bar"></div>
    <div id="bubble-bar"></div>
  `;

  const host = createBlueEditor({
    element: document.getElementById("mount")!,
    scrollContainer: document.getElementById("scroll")!,
    slashMenuEl: document.getElementById("slash")!,
    tableBarEl: document.getElementById("table-bar")!,
    bubbleBarEl: document.getElementById("bubble-bar")!,
    getDocPath: () => null,
    isTypewriter: () => false,
    isFocusMode: () => false,
    onChange: vi.fn(),
    onSelectionChange: vi.fn(),
    onOpenCard: vi.fn(),
    onOpenLink: vi.fn(),
    onToast: vi.fn(),
  });
  host.editor.commands.setContent(`<p>${initialText}</p>`);

  const showToast = vi.fn();
  let version = 1;
  initFindAndCmd({
    getEditorHost: () => host,
    getDocVersion: () => version,
    isSourceMode: () => false,
    showToast,
    getTabInfo: () => ({ id: "1", title: "test.md", path: null }),
    openFileByPath: async () => {},
    onToggleSource: () => {},
    onToggleSplit: () => {},
    onToggleSidebar: () => {},
    onToggleImmersive: () => {},
    onOpenPublish: () => {},
    onOpenSettings: () => {},
    onOpenHistory: () => {},
    onOpenHelp: () => {},
    onNewTab: () => {},
    onOpenFolder: () => {},
    onSave: () => {},
    onRunCnTypography: () => {},
    onResetAppearance: () => {},
    onExportDocx: () => {},
    onExportHtml: () => {},
    onExportPdf: () => {},
    onExportMarkdown: () => {},
    onOutlineDockToggle: () => {},
    onOutlineRefresh: () => {},
    getSourceText: () => "",
    onSetSourceText: () => {},
  } as unknown as Parameters<typeof initFindAndCmd>[0]);

  host.editor.on("transaction", ({ transaction }) => {
    if (transaction.docChanged) version++;
  });
  bindFindAndCmdEvents();
  cleanups.push(() => {
    host.editor.destroy();
    vi.restoreAllMocks();
  });
  return { host, showToast };
}

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

describe("查找替换连续定位与替换框快捷键", () => {
  it("逐处替换从当前位置继续往后找，不弹回开头也不跳过紧邻重复词", () => {
    const { host } = setup("甲 甲 foo foo foo 乙");
    const findInput = document.getElementById("find-input") as HTMLInputElement;
    const replaceInput = document.getElementById("replace-input") as HTMLInputElement;
    const replaceOne = document.getElementById("replace-one")!;
    const count = document.getElementById("find-count")!;

    findInput.value = "foo";
    replaceInput.value = "foo!";
    findInput.dispatchEvent(new Event("input"));
    expect(count.textContent).toBe("1/3");

    // 先跳到第 2 个 foo
    jumpFind(1);
    expect(count.textContent).toBe("2/3");

    // 替换第 2 个 foo -> foo! 后应定位到紧邻的第 3 个 foo（仍位于当前位置之后），不会跳回第 1 个
    replaceOne.click();
    expect(count.textContent).toBe("3/3");

    // 替换第 3 个后回绕到第 1 个（因为前面还有一个 foo）
    replaceOne.click();
    expect(count.textContent).toBe("1/3");
    expect(host.editor.getText()).toContain("foo foo! foo!");
  });

  it("在替换框按 Esc 关闭查找条（输入法组词期间忽略）", () => {
    setup("测试文本");
    const findbar = document.getElementById("findbar")!;
    const replaceInput = document.getElementById("replace-input") as HTMLInputElement;

    replaceInput.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, isComposing: true }),
    );
    expect(findbar.classList.contains("hidden")).toBe(false);

    replaceInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(findbar.classList.contains("hidden")).toBe(true);
  });

  it("全部替换在 macOS 提示 ⌘+Z 撤销", () => {
    vi.spyOn(bridgeModule, "isMac").mockReturnValue(true);
    const { showToast } = setup("aa bb aa");
    (document.getElementById("find-input") as HTMLInputElement).value = "aa";
    (document.getElementById("replace-input") as HTMLInputElement).value = "cc";
    document.getElementById("replace-all")!.click();
    expect(showToast).toHaveBeenCalledWith("已替换 2 处（可按 ⌘+Z 撤销）");
  });
});
