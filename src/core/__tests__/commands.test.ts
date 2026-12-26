import { describe, expect, it, vi } from "vite-plus/test";
import { createCommandRegistry } from "../commands";

interface TestCommandMap {
  "math.add": (a: number, b: number) => number;
  "file.save": () => Promise<boolean>;
  "view.ping": (label?: string) => string;
}

describe("createCommandRegistry", () => {
  it("注册并执行命令时准确透传参数与返回值", async () => {
    const registry = createCommandRegistry<TestCommandMap>();
    const save = vi.fn(async () => true);

    registry.register("math.add", (a, b) => a + b);
    registry.register("file.save", save);

    expect(registry.execute("math.add", 2, 5)).toBe(7);
    await expect(registry.execute("file.save")).resolves.toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(registry.has("math.add")).toBe(true);
    expect(registry.has("view.ping")).toBe(false);
    expect(registry.list()).toEqual(["math.add", "file.save"]);
  });

  it("重复注册会覆盖旧 handler，且旧 dispose 不会误删新 handler", () => {
    const registry = createCommandRegistry<TestCommandMap>();
    const disposeFirst = registry.register("view.ping", () => "first");
    const disposeSecond = registry.register("view.ping", () => "second");

    expect(registry.execute("view.ping")).toBe("second");

    disposeFirst();
    expect(registry.has("view.ping")).toBe(true);
    expect(registry.execute("view.ping")).toBe("second");

    disposeSecond();
    expect(registry.has("view.ping")).toBe(false);
  });

  it("registerMany 支持批量注册并在调用返回函数时统一注销", () => {
    const registry = createCommandRegistry<TestCommandMap>();
    const dispose = registry.registerMany({
      "math.add": (a, b) => a + b,
      "view.ping": (label = "ok") => `pong:${label}`,
    });

    expect(registry.execute("math.add", 10, 3)).toBe(13);
    expect(registry.execute("view.ping", "hi")).toBe("pong:hi");

    dispose();
    expect(registry.list()).toEqual([]);
  });

  it("未注册命令时 execute 抛错，tryExecute 返回 undefined", () => {
    const registry = createCommandRegistry<TestCommandMap>();

    expect(() => registry.execute("view.ping")).toThrow("Command not registered: view.ping");
    expect(registry.tryExecute("view.ping")).toBeUndefined();

    registry.register("view.ping", () => "alive");
    expect(registry.tryExecute("view.ping")).toBe("alive");

    registry.clear();
    expect(registry.list()).toEqual([]);
  });
});
