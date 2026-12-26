import { describe, expect, it, vi } from "vite-plus/test";
import { createEventBus } from "../eventBus";

interface TestEvents {
  "doc:saved": { tabId: string; manual: boolean };
  "layout:refresh": void;
  "step:tick": number;
}

describe("createEventBus", () => {
  it("按订阅顺序同步派发事件并准确传递 payload", () => {
    const bus = createEventBus<TestEvents>();
    const order: string[] = [];

    bus.on("doc:saved", (payload) => order.push(`a:${payload.tabId}:${payload.manual}`));
    bus.on("doc:saved", (payload) => order.push(`b:${payload.tabId}:${payload.manual}`));

    expect(bus.listenerCount("doc:saved")).toBe(2);
    bus.emit("doc:saved", { tabId: "t1", manual: true });
    expect(order).toEqual(["a:t1:true", "b:t1:true"]);
  });

  it("支持 void 事件且 once 只触发一次", () => {
    const bus = createEventBus<TestEvents>();
    const onRefresh = vi.fn();
    const onceRefresh = vi.fn();

    bus.on("layout:refresh", onRefresh);
    bus.once("layout:refresh", onceRefresh);

    bus.emit("layout:refresh");
    bus.emit("layout:refresh");

    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(onceRefresh).toHaveBeenCalledTimes(1);
    expect(bus.listenerCount("layout:refresh")).toBe(1);
  });

  it("派发期间退订不会跳过兄弟监听器，且退订函数幂等", () => {
    const bus = createEventBus<TestEvents>();
    const calls: number[] = [];

    let offFirst: () => void = () => {};
    offFirst = bus.on("step:tick", (n) => {
      calls.push(n * 10 + 1);
      offFirst();
      offFirst();
    });
    bus.on("step:tick", (n) => calls.push(n * 10 + 2));

    bus.emit("step:tick", 1);
    bus.emit("step:tick", 2);

    expect(calls).toEqual([11, 12, 22]);
    expect(bus.listenerCount("step:tick")).toBe(1);
  });

  it("clear 清空所有监听器", () => {
    const bus = createEventBus<TestEvents>();
    bus.on("layout:refresh", () => {});
    bus.on("step:tick", () => {});

    bus.clear();
    expect(bus.listenerCount("layout:refresh")).toBe(0);
    expect(bus.listenerCount("step:tick")).toBe(0);
  });
});
