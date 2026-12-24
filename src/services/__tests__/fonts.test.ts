import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  FOLLOW_THEME_FONT,
  applyUserFonts,
  buildFontStack,
  filterMonospaceFamilies,
  isMonospaceFamily,
  listLocalFontFamilies,
  normalizeFontChoice,
  primaryFontFamily,
  quoteFontFamily,
  resolveExportFonts,
} from "../fonts";

afterEach(() => {
  applyUserFonts({});
  document.documentElement.removeAttribute("style");
  document.getElementById("blue-user-font-style")?.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("font settings", () => {
  it("treats empty or invalid values as follow theme", () => {
    expect(normalizeFontChoice(undefined)).toBe(FOLLOW_THEME_FONT);
    expect(normalizeFontChoice("  ")).toBe(FOLLOW_THEME_FONT);
    expect(normalizeFontChoice(12)).toBe(FOLLOW_THEME_FONT);
    expect(normalizeFontChoice(" LXGW WenKai ")).toBe("LXGW WenKai");
  });

  it("quotes and escapes font family names for CSS", () => {
    expect(quoteFontFamily("Songti SC")).toBe('"Songti SC"');
    expect(quoteFontFamily('Foo "Bar"')).toBe('"Foo \\"Bar\\""');
  });

  it("builds stacks with role fallbacks", () => {
    expect(buildFontStack("LXGW WenKai", "editor")).toContain('"LXGW WenKai"');
    expect(buildFontStack("LXGW WenKai", "editor")).toContain("PingFang SC");
    expect(buildFontStack("JetBrains Mono", "code")).toContain("monospace");
  });

  it("reads the first family from a CSS stack", () => {
    expect(primaryFontFamily('"LXGW WenKai", "PingFang SC", sans-serif')).toBe("LXGW WenKai");
    expect(primaryFontFamily("Consolas, Menlo, monospace")).toBe("Consolas");
  });

  it("applies chosen fonts and restores theme fonts when following theme", () => {
    applyUserFonts({
      uiFont: "PingFang SC",
      editorFont: "LXGW WenKai",
      codeFont: "JetBrains Mono",
    });
    const style = document.getElementById("blue-user-font-style");
    expect(style?.textContent).toContain("--font-ui:");
    expect(style?.textContent).toContain('"PingFang SC"');
    expect(style?.textContent).toContain("--font-editor:");
    expect(style?.textContent).toContain('"LXGW WenKai"');
    expect(style?.textContent).toContain("--font-mono:");
    expect(style?.textContent).toContain('"JetBrains Mono"');

    applyUserFonts({});
    expect(document.getElementById("blue-user-font-style")?.textContent ?? "").not.toContain(
      "--font-ui:",
    );
  });

  it("does not rewrite editor font variables when only the UI font is chosen", () => {
    applyUserFonts({ uiFont: "PingFang SC" });
    const css = document.getElementById("blue-user-font-style")?.textContent ?? "";
    expect(css).toContain("--font-ui:");
    expect(css).toContain('"PingFang SC"');
    expect(css).not.toContain("--font-body:");
    expect(css).not.toContain("--font-editor:");
    expect(css).not.toContain("--font-title:");
  });

  it("lists unique local font families in sorted order", async () => {
    vi.stubGlobal(
      "queryLocalFonts",
      vi.fn(async () => [
        { family: "Songti SC" },
        { family: "PingFang SC" },
        { family: "Songti SC" },
        { family: "" },
      ]),
    );
    await expect(listLocalFontFamilies()).resolves.toEqual(["PingFang SC", "Songti SC"]);
  });

  it("detects monospace families by comparing narrow and wide glyphs", () => {
    const ctx = {
      font: "",
      measureText(text: string) {
        const mono = ctx.font.includes("Menlo") || ctx.font.includes("Mono");
        const width = text.length * (mono || text.includes("W") ? 10 : 4);
        return { width } as TextMetrics;
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );

    expect(isMonospaceFamily("Menlo")).toBe(true);
    expect(isMonospaceFamily("PingFang SC")).toBe(false);
    expect(filterMonospaceFamilies(["PingFang SC", "Menlo", "Sarasa Mono SC"])).toEqual([
      "Menlo",
      "Sarasa Mono SC",
    ]);
  });

  it("keeps theme editor fonts independent from the UI font stack", () => {
    const css = readFileSync("src/styles/themes.css", "utf8");
    expect(css).not.toMatch(/--font-body:\s*var\(--font-ui\)/);
    expect(css).not.toMatch(/--font-editor:\s*var\(--font-ui\)/);
    expect(css).toMatch(/html\[data-skin="editorial"\][\s\S]*--font-editor:/);
  });

  it("resolves export stacks from applied fonts", () => {
    applyUserFonts({ editorFont: "LXGW WenKai", codeFont: "Sarasa Mono SC" });
    const fonts = resolveExportFonts();
    expect(fonts.editor).toContain("LXGW WenKai");
    expect(fonts.code).toContain("Sarasa Mono SC");
    expect(fonts.editorWord).toBe("LXGW WenKai");
    expect(fonts.codeWord).toBe("Sarasa Mono SC");
  });
});
