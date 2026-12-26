// 零依赖强类型领域事件总线（Phase 2 微内核基础设施）

import type { DocTab } from "../store/tabsStore";

export interface AppEventMap {
  /** 视图清空：停 meta 定时、清分屏、清高亮、失效历史弹窗 */
  "view:cleared": void;
  /** 活动标签挂载完毕：刷新字数/大纲、同步分屏、刷新外部变更横幅、重置查找命中、排队布局刷新 */
  "tab:shown": { tab: DocTab };
  /** 正文产生编辑：触发打字退隐、调度分屏刷新、调度字数/大纲刷新 */
  "doc:edited": { tab: DocTab; fromSource: boolean };
  /** 统一请求同步或微任务布局刷新 */
  "layout:refresh-requested": { immediate: boolean };
  /** 统一清除 DOM 与 ProseMirror 双侧大纲跳转高亮 */
  "jump-highlights:clear": void;
  /** 统一触发防抖会话持久化 */
  "session:changed": void;
}

export interface EventBus<TEvents extends { [K in keyof TEvents]: unknown }> {
  on<K extends keyof TEvents>(event: K, listener: (payload: TEvents[K]) => void): () => void;
  once<K extends keyof TEvents>(event: K, listener: (payload: TEvents[K]) => void): () => void;
  emit<K extends keyof TEvents>(
    event: K,
    ...args: TEvents[K] extends void ? [] : [payload: TEvents[K]]
  ): void;
  listenerCount<K extends keyof TEvents>(event: K): number;
  clear(): void;
}

export type AppEventBus = EventBus<AppEventMap>;

export function createEventBus<
  TEvents extends { [K in keyof TEvents]: unknown },
>(): EventBus<TEvents> {
  const listenersMap = new Map<keyof TEvents, Set<(payload: unknown) => void>>();

  const on = <K extends keyof TEvents>(
    event: K,
    listener: (payload: TEvents[K]) => void,
  ): (() => void) => {
    let set = listenersMap.get(event);
    if (!set) {
      set = new Set();
      listenersMap.set(event, set);
    }
    const fn = listener as (payload: unknown) => void;
    set.add(fn);
    return () => {
      const current = listenersMap.get(event);
      if (!current) return;
      current.delete(fn);
      if (current.size === 0) listenersMap.delete(event);
    };
  };

  const once = <K extends keyof TEvents>(
    event: K,
    listener: (payload: TEvents[K]) => void,
  ): (() => void) => {
    const off = on(event, (payload) => {
      off();
      listener(payload);
    });
    return off;
  };

  const emit = <K extends keyof TEvents>(
    event: K,
    ...args: TEvents[K] extends void ? [] : [payload: TEvents[K]]
  ): void => {
    const set = listenersMap.get(event);
    if (!set || set.size === 0) return;
    // 浅拷贝后再遍历，避免回调内退订/新订跳过后续兄弟监听器
    const snapshot = Array.from(set);
    for (const fn of snapshot) {
      fn(args[0]);
    }
  };

  return {
    on,
    once,
    emit,
    listenerCount: (event) => listenersMap.get(event)?.size ?? 0,
    clear: () => {
      listenersMap.clear();
    },
  };
}
