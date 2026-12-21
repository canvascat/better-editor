import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { mountAppDialogs, unmountAppDialogs } from "../../components/mountAppDialogs";
import * as publish from "../../services/publish";
import { dialogStore } from "../../store/dialogStore";
import { $ } from "../dom";
import {
  bindPublishDialogEvents,
  closePublishDialog,
  initPublishDialog,
  openPublishDialog,
} from "../publishDialog";
import { flushReactUpdate } from "../reactMount";

const toast = vi.fn();
let tab: { id: string; title: string; path: null };

beforeEach(() => {
  dialogStore.reset();
  document.body.replaceChildren();
  toast.mockClear();
  tab = { id: "A", title: "原稿", path: null };
  vi.spyOn(publish, "renderQuoteCard").mockReturnValue({ truncated: false });
  vi.spyOn(publish, "copyRichHtml").mockResolvedValue(true);
  mountAppDialogs();
  initPublishDialog({
    getActiveTab: () => tab,
    getMarkdown: () => tab.title,
    getEditorDom: () => null,
    isSourceMode: () => true,
    getSelectionText: () => "",
    getEditorText: () => "",
    getEditorJson: () => ({}),
    getFallbackSkin: () => "porcelain",
    showToast: toast,
  });
  bindPublishDialogEvents();
});

afterEach(() => {
  closePublishDialog();
  unmountAppDialogs();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function pendingArticles() {
  const jobs: Array<{
    signal?: AbortSignal;
    markdown: string;
    resolve: (article: publish.PlatformArticle) => void;
  }> = [];
  vi.spyOn(publish, "buildPlatformArticle").mockImplementation(
    (markdown, _platform, _theme, signal) =>
      new Promise<publish.PlatformArticle>((resolve) => jobs.push({ signal, markdown, resolve })),
  );
  return jobs;
}

function article(plain: string, diagramFallbackCount = 0) {
  return { plain, html: `<p>${plain}</p>`, localImgCount: 0, refCount: 0, diagramFallbackCount };
}

it("首次打开普通文章同步启用复制，异步稿件清空旧内容并提示降级", async () => {
  openPublishDialog();
  const copy = $<HTMLButtonElement>("btn-pub-copy");
  expect($("pub-preview").textContent).toContain("原稿");
  expect(copy.disabled).toBe(false);
  const jobs = pendingArticles();
  flushReactUpdate(() => {
    $("pub-theme").dispatchEvent(new Event("change"));
  });
  expect(copy.disabled).toBe(true);
  expect($("pub-preview").textContent).toBe("正在准备图表…");
  copy.click();
  expect(publish.copyRichHtml).not.toHaveBeenCalled();
  jobs[0].resolve(article("完成", 2));
  await Promise.resolve();
  expect(toast).toHaveBeenCalledWith("有 2 张图没画出来，已保留源码");
  copy.click();
  expect(publish.copyRichHtml).toHaveBeenCalledWith($("pub-preview").innerHTML, "完成");
});

it("切文档后主题和平台均使用原稿，旧任务不能启用新按钮", async () => {
  const jobs = pendingArticles();
  openPublishDialog();
  const copy = $<HTMLButtonElement>("btn-pub-copy");
  tab = { id: "B", title: "另一篇", path: null };
  for (const id of ["pub-theme", "pub-platform"]) {
    const select = $<HTMLSelectElement>(id);
    select.selectedIndex = 1;
    flushReactUpdate(() => {
      select.dispatchEvent(new Event("change"));
    });
  }
  expect(jobs.map((job) => job.markdown)).toEqual(["原稿", "原稿", "原稿"]);
  for (const job of jobs.slice(0, 2)) {
    expect(job.signal?.aborted).toBe(true);
    job.resolve(article("旧内容"));
  }
  await Promise.resolve();
  expect(copy.disabled).toBe(true);
  jobs[2].resolve(article("新内容"));
  await Promise.resolve();
  expect($("pub-preview").textContent).toBe("新内容");
  expect(copy.disabled).toBe(false);
});

it("关闭再打开后忽略迟到的旧结果", async () => {
  const jobs = pendingArticles();
  openPublishDialog();
  closePublishDialog();
  expect(jobs[0].signal?.aborted).toBe(true);
  openPublishDialog();
  jobs[1].resolve(article("新稿"));
  jobs[0].resolve(article("旧稿"));
  await Promise.resolve();
  expect($("pub-preview").textContent).toBe("新稿");
});

it("异步准备意外失败仍可复制原稿", async () => {
  vi.spyOn(publish, "buildPlatformArticle").mockReturnValue(Promise.reject(new Error("转换失败")));
  openPublishDialog();
  await Promise.resolve();
  await Promise.resolve();
  const copy = $<HTMLButtonElement>("btn-pub-copy");
  expect(copy.disabled).toBe(false);
  expect($("pub-preview").textContent).toContain("原稿");
});
