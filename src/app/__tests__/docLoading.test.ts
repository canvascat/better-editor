import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { getViewState, viewStore } from "../../store/viewStore";
import type { DocTab } from "../../store/tabsStore";
import { showConfirmDialog } from "../../ui/dialogs";
import { DOC_LOADING_DELAY_MS, HEAVY_DOC_BYTES } from "../../ui/largeFile";
import { applyComplexityChoice, createDocLoadingController, isHeavyRichMount } from "../docLoading";

vi.mock("../../ui/dialogs", () => ({
  showConfirmDialog: vi.fn(),
}));

function makeTab(overrides: Partial<DocTab> = {}): DocTab {
  return {
    id: "tab-1",
    title: "test.md",
    path: "/ws/test.md",
    content: "# hello",
    savedContent: "# hello",
    largeFileMode: false,
    dirty: false,
    encoding: "utf8",
    eol: "LF",
    scrollTop: 0,
    diskFingerprint: "fp1",
    externalEventSeq: 0,
    pendingFinalSnapshot: null,
    editRevision: 0,
    ...overrides,
  };
}

describe("docLoadingController", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    viewStore.reset();
    vi.mocked(showConfirmDialog).mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    viewStore.reset();
  });

  it("withDocLoadingDelay 仅在超过 300ms 时亮出加载条并在结束后关闭", async () => {
    const ctrl = createDocLoadingController({ usesSource: () => false });

    // 快速完成的读盘不亮条
    const fast = ctrl.withDocLoadingDelay(async () => "ok");
    await expect(fast).resolves.toBe("ok");
    expect(getViewState().docLoading).toBe(false);

    // 慢读盘超过阈值才亮条，完成后恢复
    let finish!: (v: string) => void;
    const slow = ctrl.withDocLoadingDelay(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    await vi.advanceTimersByTimeAsync(DOC_LOADING_DELAY_MS - 1);
    expect(getViewState().docLoading).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(getViewState().docLoading).toBe(true);

    finish("done");
    await expect(slow).resolves.toBe("done");
    expect(getViewState().docLoading).toBe(false);
  });

  it("holdDocLoading 支持引用计数与幂等释放", () => {
    const ctrl = createDocLoadingController({ usesSource: () => false });
    const releaseA = ctrl.holdDocLoading();
    const releaseB = ctrl.holdDocLoading();
    expect(getViewState().docLoading).toBe(true);

    releaseA();
    releaseA(); // 重复释放不得多扣引用计数
    expect(getViewState().docLoading).toBe(true);

    releaseB();
    expect(getViewState().docLoading).toBe(false);
  });

  it("chooseComplexityOnce 对同一标签并发调用仅弹一次确认框", async () => {
    const ctrl = createDocLoadingController({ usesSource: () => false });
    const complexContent = Array.from({ length: 120 }, (_, i) => `| a${i} | b${i} | c${i} |`).join(
      "\n",
    );
    const tab = makeTab({
      content: complexContent,
      complexity: {
        isComplex: true,
        reasons: ["表格较多"],
        mathCount: 0,
        tableCells: 360,
        detailsChars: 0,
      },
    });

    vi.mocked(showConfirmDialog).mockResolvedValue("secondary");
    const [r1, r2] = await Promise.all([
      ctrl.chooseComplexityOnce(tab),
      ctrl.chooseComplexityOnce(tab),
    ]);

    expect(showConfirmDialog).toHaveBeenCalledTimes(1);
    expect(r1).toBe("rich");
    expect(r2).toBe("rich");

    applyComplexityChoice(tab, "source");
    expect(tab.viewMode).toBe("source");
    expect(tab.deferSplitPreview).toBe(true);
    expect(isHeavyRichMount(tab, "rich")).toBe(true);
    expect(isHeavyRichMount(makeTab({ diskBytes: HEAVY_DOC_BYTES }))).toBe(true);
  });
});
