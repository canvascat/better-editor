import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import * as publish from "@/services/publish";
import { dialogStore } from "@/store/dialogStore";
import { closePublishDialog, initPublishDialog, openPublishDialog } from "@/ui/publishDialog";
import { flushReactUpdate } from "@/ui/reactMount";
import { unmountAppDialogs } from "../mountAppDialogs";

function setupPublishDialog(overrides?: { onRunCnTypography?: () => void }) {
  const tab = {
    id: "doc-1",
    title: "测试文稿.md",
    path: "/ws/测试文稿.md",
    markdown: "## 你好世界",
  };
  const showToast = vi.fn();
  const dom = document.createElement("div");
  dom.innerHTML = "<h2>你好世界</h2>";
  const renderCard = vi.spyOn(publish, "renderQuoteCard").mockReturnValue({ truncated: false });
  initPublishDialog({
    getActiveTab: () => tab,
    getMarkdown: () => tab.markdown,
    getSelectionText: () => "",
    getEditorText: () => "这是一段超过八个字的正文内容",
    getEditorJson: () => ({}),
    getEditorDom: () => dom,
    isSourceMode: () => false,
    getFallbackSkin: () => "porcelain",
    showToast,
    onRunCnTypography: overrides?.onRunCnTypography,
  });
  return { tab, showToast, renderCard };
}

beforeEach(() => {
  dialogStore.reset();
  document.documentElement.dataset.skin = "porcelain";
});

afterEach(() => {
  closePublishDialog();
  unmountAppDialogs();
  dialogStore.reset();
  document.getElementById("app-dialogs-root")?.remove();
  vi.restoreAllMocks();
});

describe("PublishDialog (React + shadcn/ui)", () => {
  it("opens on requested tab and switches panes while keeping card canvas mounted", () => {
    setupPublishDialog();
    openPublishDialog("export");
    expect(document.getElementById("pub-pane-export")?.classList.contains("hidden")).toBe(false);
    expect(document.getElementById("pub-pane-wechat")?.classList.contains("hidden")).toBe(true);
    expect(document.getElementById("card-canvas")).not.toBeNull();

    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-pub="wechat"]')!.click();
    });
    expect(document.getElementById("pub-pane-wechat")?.classList.contains("hidden")).toBe(false);
    expect(document.getElementById("pub-pane-export")?.classList.contains("hidden")).toBe(true);

    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-pub="card"]')!.click();
    });
    expect(document.getElementById("pub-pane-card")?.classList.contains("hidden")).toBe(false);
  });

  it("toggles desktop/mobile preview width", () => {
    setupPublishDialog();
    openPublishDialog("wechat");
    const preview = document.getElementById("pub-preview")!;
    expect(preview.classList.contains("is-mobile")).toBe(false);

    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-pub-width="mobile"]')!.click();
    });
    expect(preview.classList.contains("is-mobile")).toBe(true);

    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-pub-width="desktop"]')!.click();
    });
    expect(preview.classList.contains("is-mobile")).toBe(false);
  });

  it("runs Chinese typography and refreshes preview on same tab, blocks after switching tab", () => {
    let tabRef: { id: string; title: string; path: string; markdown: string } | null = null;
    const onRunCnTypography = vi.fn(() => {
      if (tabRef) tabRef.markdown = "## 中文 English 排版完成";
    });
    const { tab, showToast } = setupPublishDialog({ onRunCnTypography });
    tabRef = tab;
    openPublishDialog("wechat");
    expect(document.getElementById("pub-preview")?.textContent).toContain("你好世界");

    document.getElementById("btn-cn-fix")!.click();
    expect(onRunCnTypography).toHaveBeenCalledOnce();
    expect(document.getElementById("pub-preview")?.textContent).toContain("中文 English 排版完成");

    tab.id = "doc-2";
    const siblingListener = vi.fn();
    document.getElementById("btn-cn-fix")!.addEventListener("click", siblingListener);
    document.getElementById("btn-cn-fix")!.click();
    expect(siblingListener).not.toHaveBeenCalled();
    expect(onRunCnTypography).toHaveBeenCalledOnce();
    expect(showToast).toHaveBeenCalledWith("当前文档已切换，请重新打开发布窗口后再整理排版");
  });

  it("updates card skin without overwriting typed text and shows truncation hint", () => {
    const { renderCard } = setupPublishDialog();
    renderCard.mockReturnValue({ truncated: true });
    openPublishDialog("card", "初始金句");

    const textEl = document.getElementById("card-text") as HTMLTextAreaElement;
    const authorEl = document.getElementById("card-author") as HTMLInputElement;
    const skinInput = document.getElementById("card-skin") as HTMLInputElement;
    const hint = document.getElementById("card-length-hint")!;
    expect(hint.hidden).toBe(false);
    expect(hint.textContent).toContain("已自动精简");

    textEl.value = "用户手写的金句内容";
    authorEl.value = "《自定署名》";
    textEl.dispatchEvent(new Event("input"));

    renderCard.mockClear();
    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-card-skin="dusk"]')!.click();
    });
    expect(skinInput.value).toBe("dusk");
    expect(textEl.value).toBe("用户手写的金句内容");
    expect(authorEl.value).toBe("《自定署名》");
    expect(renderCard).toHaveBeenLastCalledWith(
      document.getElementById("card-canvas"),
      "用户手写的金句内容",
      "《自定署名》",
      "dusk",
    );
  });

  it("clears previewHtml and closes modal cleanly", () => {
    setupPublishDialog();
    openPublishDialog("wechat");
    expect(dialogStore.getState().publish.open).toBe(true);
    expect(dialogStore.getState().publish.previewHtml).not.toBe("");

    closePublishDialog();
    expect(dialogStore.getState().publish.open).toBe(false);
    expect(dialogStore.getState().publish.previewHtml).toBe("");
    expect(document.getElementById("publish-dialog")).toBeNull();
  });

  it("syncs hidden select elements when clicking visible platform and theme controls", () => {
    setupPublishDialog();
    openPublishDialog("wechat");
    const platformSelect = document.getElementById("pub-platform") as HTMLSelectElement;
    const themeSelect = document.getElementById("pub-theme") as HTMLSelectElement;

    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-pub-platform="zhihu"]')!.click();
    });
    expect(platformSelect.value).toBe("zhihu");
    expect(dialogStore.getState().publish.platform).toBe("zhihu");

    flushReactUpdate(() => {
      document.querySelector<HTMLButtonElement>('[data-pub-theme="tech"]')!.click();
    });
    expect(themeSelect.value).toBe("tech");
    expect(dialogStore.getState().publish.themeKey).toBe("tech");
  });

  it("renders unified card skin picker in multi-card studio and switches skin", async () => {
    setupPublishDialog();
    openPublishDialog("card");

    const multiBtn = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (btn) => btn.textContent?.trim() === "多页图文",
    )!;
    flushReactUpdate(() => {
      multiBtn.click();
    });

    await vi.waitFor(() => {
      const multiPane = document.getElementById("pub-pane-card")!;
      const pickers = multiPane.querySelectorAll('[role="radiogroup"][aria-label="卡片风格"]');
      expect(pickers.length).toBe(2);
      expect(multiPane.querySelector('[aria-label="图文卡片预览"]')).not.toBeNull();
    });

    const multiPane = document.getElementById("pub-pane-card")!;
    const pickers = multiPane.querySelectorAll('[role="radiogroup"][aria-label="卡片风格"]');
    const multiPicker = pickers[0];
    const duskBtn = multiPicker.querySelector<HTMLButtonElement>('[data-card-skin="dusk"]')!;
    flushReactUpdate(() => {
      duskBtn.click();
    });
    expect(duskBtn.getAttribute("aria-checked")).toBe("true");
    expect(multiPane.querySelector<HTMLElement>('.mc-card[data-tone="dark"]')).not.toBeNull();

    if (!HTMLElement.prototype.hasPointerCapture) {
      HTMLElement.prototype.hasPointerCapture = () => false;
    }
    if (!HTMLElement.prototype.releasePointerCapture) {
      HTMLElement.prototype.releasePointerCapture = () => {};
    }
    if (!HTMLElement.prototype.scrollIntoView) {
      HTMLElement.prototype.scrollIntoView = () => {};
    }
    const modeTrigger = document.getElementById("multi-card-mode") as HTMLButtonElement;
    flushReactUpdate(() => {
      modeTrigger.focus();
      modeTrigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    const headingOption = Array.from(
      document.querySelectorAll<HTMLElement>('[role="option"]'),
    ).find((el) => el.textContent?.trim() === "每个二级标题另起一页");
    expect(headingOption).toBeDefined();
    flushReactUpdate(() => {
      headingOption!.click();
    });
    expect(modeTrigger.textContent).toContain("每个二级标题另起一页");
  });

  it("renders all five export format entries in the export pane", () => {
    setupPublishDialog();
    openPublishDialog("export");
    const exportPane = document.getElementById("pub-pane-export")!;
    expect(document.getElementById("btn-export-docx")).not.toBeNull();
    expect(document.getElementById("btn-export-pdf")).not.toBeNull();
    expect(document.getElementById("btn-export-html")).not.toBeNull();
    expect(document.getElementById("btn-export-md")).not.toBeNull();
    expect(exportPane.textContent).toContain("EPUB 电子书");
    expect(exportPane.textContent).toContain("导出 EPUB");
  });
});
