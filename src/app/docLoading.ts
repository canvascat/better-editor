// 轻加载提示条与复杂文档打开方式保护

import {
  DOC_LOADING_DELAY_MS,
  HEAVY_DOC_BYTES,
  inspectDocumentComplexity,
  utf8Bytes,
  type DocumentComplexity,
} from "../ui/largeFile";
import type { DocTab } from "../store";
import { showConfirmDialog } from "../ui/dialogs";

export function tabComplexity(tab: DocTab): DocumentComplexity | undefined {
  if (tab.largeFileMode) return undefined;
  if (!tab.complexity) tab.complexity = inspectDocumentComplexity(tab.content);
  return tab.complexity;
}

export function applyComplexityChoice(tab: DocTab, choice: "source" | "rich"): void {
  tab.complexChoice = choice;
  tab.viewMode = choice;
  // 复杂文档按建议选源码打开时暂不渲染右侧整篇分屏预览；主动点分屏或切回富文本后恢复
  tab.deferSplitPreview = choice === "source";
}

export function isHeavyContent(text: string, diskBytes = 0): boolean {
  return (
    diskBytes >= HEAVY_DOC_BYTES ||
    (text.length * 3 >= HEAVY_DOC_BYTES && utf8Bytes(text) >= HEAVY_DOC_BYTES)
  );
}

export function isHeavyRichMount(
  tab: DocTab,
  choice: "source" | "rich" | undefined = tab.complexChoice,
): boolean {
  if (tab.largeFileMode) return false;
  if (isHeavyContent(tab.content, tab.diskBytes)) return true;
  return choice === "rich" && tabComplexity(tab)?.isComplex === true;
}

export interface DocLoadingDeps {
  usesSource: (tab?: DocTab) => boolean;
}

export function createDocLoadingController(deps: DocLoadingDeps) {
  let loadingTimed = 0;
  let loadingHeld = 0;
  const complexPrompting = new Map<string, Promise<"source" | "rich">>();

  function syncDocLoadingBar(): void {
    const bar = document.getElementById("doc-loading-bar");
    if (!bar) return;
    const hidden = loadingTimed + loadingHeld <= 0;
    bar.classList.toggle("hidden", hidden);
    bar.hidden = hidden;
  }

  /** 包住一次读盘：超过 300 ms 仍未完成才亮出提示，小文档零打扰 */
  async function withDocLoadingDelay<T>(task: () => Promise<T>): Promise<T> {
    let timed = false;
    const timer = setTimeout(() => {
      timed = true;
      loadingTimed++;
      syncDocLoadingBar();
    }, DOC_LOADING_DELAY_MS);
    try {
      return await task();
    } finally {
      clearTimeout(timer);
      if (timed) {
        loadingTimed = Math.max(0, loadingTimed - 1);
        syncDocLoadingBar();
      }
    }
  }

  /** 让出两拍确保轻加载提示先真实画出来：rAF 之后再等一个宏任务再挂载；无 rAF 或测试桩不回调时安全降级 */
  function waitForNextPaint(): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        resolve();
      };
      let scheduled = false;
      if (typeof requestAnimationFrame === "function") {
        try {
          const id = requestAnimationFrame(() => {
            if (settled) return;
            // 第一帧先让浏览器画出轻加载条，再用下一个宏任务执行同步解析挂载
            if (timer !== undefined) clearTimeout(timer);
            timer = setTimeout(finish, 0);
          });
          scheduled = typeof id === "number" && id > 0;
        } catch {
          scheduled = false;
        }
      }
      if (scheduled && !settled) timer = setTimeout(finish, 50);
      else if (!settled) queueMicrotask(finish);
    });
  }

  function holdDocLoading(): () => void {
    loadingHeld++;
    syncDocLoadingBar();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      loadingHeld = Math.max(0, loadingHeld - 1);
      syncDocLoadingBar();
    };
  }

  function needsComplexPrompt(tab: DocTab): boolean {
    if (tab.largeFileMode || tab.complexChoice || deps.usesSource(tab)) return false;
    return tabComplexity(tab)?.isComplex === true;
  }

  async function promptComplexityChoice(
    complexity: DocumentComplexity,
  ): Promise<"source" | "rich"> {
    const choice = await showConfirmDialog({
      title: "这篇文档内容较复杂",
      message: `${complexity.reasons.join("；")}。\n\n直接以富文本打开可能略慢，建议先用纯源码模式打开，之后也可随时切回富文本。`,
      primaryText: "源码模式打开",
      secondaryText: "继续富文本打开",
      cancelText: "取消",
    });
    // 取消或点弹窗外区域按保守策略用源码打开，保证流程不卡死
    return choice === "secondary" ? "rich" : "source";
  }

  function chooseComplexityOnce(tab: DocTab): Promise<"source" | "rich"> {
    let pending = complexPrompting.get(tab.id);
    if (!pending) {
      const complexity = tabComplexity(tab);
      pending = (
        complexity ? promptComplexityChoice(complexity) : Promise.resolve<"source">("source")
      ).finally(() => complexPrompting.delete(tab.id));
      complexPrompting.set(tab.id, pending);
    }
    return pending;
  }

  return {
    withDocLoadingDelay,
    waitForNextPaint,
    holdDocLoading,
    needsComplexPrompt,
    chooseComplexityOnce,
  };
}
