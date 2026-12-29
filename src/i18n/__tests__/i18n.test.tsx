import { memo } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  getLocalePreference,
  getResolvedLocale,
  normalizeLocalePreference,
  onLocaleChange,
  resetI18nForTests,
  resolveLocale,
  setLocale,
  t,
  useI18n,
} from "../index";
import { enUS } from "../locales/en-US";
import { zhCN } from "../locales/zh-CN";
import { flushReactUpdate, mountReactIsland } from "@/ui/reactMount";

afterEach(() => {
  resetI18nForTests();
});

describe("i18n core", () => {
  it("normalizes locale preferences safely and falls back to zh-CN", () => {
    expect(normalizeLocalePreference("auto")).toBe("auto");
    expect(normalizeLocalePreference("zh-CN")).toBe("zh-CN");
    expect(normalizeLocalePreference("en-US")).toBe("en-US");
    expect(normalizeLocalePreference("fr-FR")).toBe("zh-CN");
    expect(normalizeLocalePreference(null)).toBe("zh-CN");
    expect(normalizeLocalePreference(undefined)).toBe("zh-CN");
    expect(normalizeLocalePreference(123)).toBe("zh-CN");
  });

  it("resolves explicit and auto locales", () => {
    expect(resolveLocale("zh-CN", "en-US")).toBe("zh-CN");
    expect(resolveLocale("en-US", "zh-CN")).toBe("en-US");
    expect(resolveLocale("auto", "en")).toBe("en-US");
    expect(resolveLocale("auto", "en-GB")).toBe("en-US");
    expect(resolveLocale("auto", "zh-CN")).toBe("zh-CN");
    expect(resolveLocale("auto", "ja-JP")).toBe("zh-CN");
    expect(resolveLocale("auto", "")).toBe("zh-CN");
  });

  it("keeps zh-CN and en-US dictionaries aligned with non-empty strings", () => {
    const zhKeys = Object.keys(zhCN).sort();
    const enKeys = Object.keys(enUS).sort();
    expect(enKeys).toEqual(zhKeys);

    for (const key of zhKeys as Array<keyof typeof zhCN>) {
      expect(zhCN[key].trim().length, `zhCN[${key}]`).toBeGreaterThan(0);
      expect(enUS[key].trim().length, `enUS[${key}]`).toBeGreaterThan(0);
    }
  });

  it("interpolates params and preserves missing placeholders", () => {
    expect(t("status.wordsCount", { count: 120 })).toBe("120 字");
    expect(t("status.diskSize", {})).toBe("磁盘大小 {mb} MB");
  });

  it("switches locale lazily, updates html lang, notifies listeners, and re-renders memo components", async () => {
    const listener = vi.fn();
    const off = onLocaleChange(listener);

    const Probe = memo(function Probe() {
      const { t: tt, locale, preference } = useI18n();
      return (
        <span data-locale={locale} data-pref={preference}>
          {tt("topbar.publish")}
        </span>
      );
    });

    const host = document.createElement("div");
    document.body.appendChild(host);
    const unmount = mountReactIsland(host, <Probe />);

    try {
      expect(host.textContent).toBe("发布 / 导出");
      expect(getResolvedLocale()).toBe("zh-CN");

      await setLocale("en-US");
      flushReactUpdate(() => {});

      expect(getLocalePreference()).toBe("en-US");
      expect(getResolvedLocale()).toBe("en-US");
      expect(document.documentElement.lang).toBe("en-US");
      expect(listener).toHaveBeenCalledWith("en-US");
      expect(host.textContent).toBe("Publish / Export");
      expect(host.firstElementChild?.getAttribute("data-locale")).toBe("en-US");
      expect(host.firstElementChild?.getAttribute("data-pref")).toBe("en-US");

      await setLocale("zh-CN");
      flushReactUpdate(() => {});

      expect(document.documentElement.lang).toBe("zh-CN");
      expect(listener).toHaveBeenCalledWith("zh-CN");
      expect(host.textContent).toBe("发布 / 导出");
    } finally {
      off();
      unmount();
      host.remove();
    }
  });
});
